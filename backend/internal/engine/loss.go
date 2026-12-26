package engine

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"math/big"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/store"
)

const treeEdge = "AT_RELATES_TO"

type LossRequest struct {
	CommitRequest
	Edges             []Rel  `json:"edges"`
	LossToolView      P      `json:"lossToolView"`
	MetricDefinitions any    `json:"metricDefinitionsJSON"`
	Profile           any    `json:"analysisProfileJSON"`
	StateGate         string `json:"stateGate"`
}
type tree struct {
	root       *Node
	nodes      map[string]*Node
	edges      []*Rel
	children   map[string][]*Rel
	order      []string
	capacity   P
	counts, rv map[string]*big.Int
	metrics    P
}

func lossAsset(s *State, l *Node) *Node {
	for _, r := range s.Edges("", "HAS_LOSS", l.ID) {
		if n := s.Nodes[r.Source]; n != nil && n.Label == "Asset" {
			return n
		}
	}
	return nil
}

func treeData(l *Node) P {
	d := P{}
	_ = json.Unmarshal([]byte(l.S("AttackTreeJSON")), &d)
	if d == nil {
		d = P{}
	}
	return d
}

func LossCommit(s *State, u *User, id string, q LossRequest, auto bool) (P, error) {
	l := s.Node(id)
	if l == nil || l.Label != "Loss" {
		return nil, ErrNotFound
	}
	c, e := begin(s, u, "sstpa.loss", l.SoI)
	if e != nil || u.Role == store.Admin {
		return nil, ErrForbidden
	}
	if q.ExpectedVersion == nil && (!auto || store.Int(l.Properties["AttackTreeVersion"]) > 0) || q.ExpectedVersion != nil && *q.ExpectedVersion != int64(store.Int(l.Properties["AttackTreeVersion"])) {
		return nil, ErrConflict
	}
	if auto || q.Edges != nil {
		for key, r := range s.Relationships {
			if r.Type == treeEdge && r.Properties["LossHID"] == l.ID {
				delete(s.Relationships, key)
			}
		}
	}
	if e = c.apply(q.CommitRequest); e != nil {
		return nil, e
	}
	for key := range c.losses {
		if key != l.ID {
			return nil, errors.New("another Loss is outside this tree")
		}
	}
	if s.Nodes[l.ID] == nil {
		return nil, ErrNotFound
	}
	cfg := P{}
	if q.MetricDefinitions != nil {
		cfg["MetricDefinitionsJSON"] = q.MetricDefinitions
	}
	if q.Profile != nil {
		cfg["AnalysisProfileJSON"] = q.Profile
	}
	if e = c.edit(Edit{ID: l.ID, Properties: cfg}); e != nil {
		return nil, e
	}
	if auto {
		if e = c.auto(l, q.StateGate); e != nil {
			return nil, e
		}
	} else {
		for _, r := range q.Edges {
			r.Type = treeEdge
			if r.Properties == nil {
				r.Properties = P{}
			}
			if x := r.Properties["LossHID"]; x != nil && x != l.ID {
				return nil, errors.New("LossHID mismatch")
			}
			delete(r.Properties, "MetricCacheJSON")
			r.Properties["LossHID"] = l.ID
			if e = c.connect(r); e != nil {
				return nil, e
			}
		}
	}
	if e = c.checkOrphans(); e != nil {
		return nil, e
	}
	for _, n := range s.Nodes {
		if c.before.Nodes[n.ID] != nil {
			continue
		}
		switch n.Label {
		case "Attack":
			if len(s.Edges(n.ID, "EXPLOITS", "")) == 0 {
				return nil, errors.New("inline attack requires EXPLOITS")
			}
		case "Countermeasure":
			if len(s.Edges("", "HAS_COUNTERMEASURE", n.ID)) == 0 || len(s.Edges(n.ID, "BLOCKS", "")) == 0 {
				return nil, errors.New("inline countermeasure requires Security and BLOCKS")
			}
		case "DerivedAsset":
			if len(s.Edges(n.ID, "DERIVED_FROM", "")) == 0 {
				return nil, errors.New("inline derived asset requires DERIVED_FROM")
			}
		}
	}
	if e = c.validate(); e != nil {
		return nil, e
	}
	if e = c.derive(); e != nil {
		return nil, e
	}
	t, e := c.build(l, auto, q.LossToolView)
	if e != nil {
		return nil, e
	}
	if e = c.notify(); e != nil {
		return nil, e
	}
	out := t.response(s)
	out["commit"] = c.result
	out["attackTreeVersion"] = l.Properties["AttackTreeVersion"]
	return out, nil
}

func (c *change) auto(l *Node, gate string) error {
	a, env := lossAsset(c.State, l), c.First(l.ID, "HAS_ENVIRONMENT")
	if a == nil || env == nil {
		return errors.New("loss missing asset or environment")
	}
	seen := map[[2]string]bool{}
	link := func(src, dst, op string, seq any) {
		key := [2]string{src, dst}
		if seen[key] {
			return
		}
		seen[key] = true
		c.Link(src, treeEdge, dst, P{"LossHID": l.ID, "Lossuuid": l.UUID, "LogicOperator": op, "SANDSequence": seq})
	}
	link(l.ID, env.ID, "AND", nil)
	gate = first(gate, "OR")
	states := c.List("State", l.SoI)
	slices.SortStableFunc(states, func(x, y *Node) int {
		seq := func(n *Node) int {
			if n.Properties["StateSequence"] == nil {
				return math.MaxInt
			}
			return store.Int(n.Properties["StateSequence"])
		}
		if seq(x) < seq(y) {
			return -1
		}
		if seq(x) > seq(y) {
			return 1
		}
		return 0
	})
	var queue []string
	num := 0
	for _, st := range states {
		if len(c.Edges(st.ID, "VALID_IN", env.ID)) == 0 {
			continue
		}
		used := false
		for _, r := range c.Edges("", "", a.ID) {
			if !current(r) || r.Properties["TraceStateHID"] != st.ID || c.Nodes[r.Source].Label == "State" {
				continue
			}
			if !used {
				var seq any
				if gate == "SAND" {
					seq = num
				}
				num++
				link(l.ID, st.ID, gate, seq)
				used = true
			}
			link(st.ID, r.Source, "OR", nil)
			queue = append(queue, r.Source)
		}
	}
	done := map[string]bool{}
	for len(queue) > 0 {
		id := queue[0]
		queue = queue[1:]
		if done[id] {
			continue
		}
		done[id] = true
		n := c.Nodes[id]
		rels := []string{"EXPLOITS"}
		switch n.Label {
		case "Attack":
			rels = []string{"SUBORDINATE_TO", "BLOCKS"}
		case "Countermeasure":
			rels = []string{"DEFEATS"}
		}
		for _, typ := range rels {
			for _, r := range c.Edges("", typ, id) {
				target := c.Nodes[r.Source]
				if target == nil {
					continue
				}
				if target.Label == "Attack" && len(c.Edges(target.ID, "TARGETS_LOSS", "")) != 0 && len(c.Edges(target.ID, "TARGETS_LOSS", l.ID)) == 0 {
					continue
				}
				op := "OR"
				if n.Label == "Attack" {
					op = "AND"
				}
				link(id, r.Source, op, nil)
				queue = append(queue, r.Source)
			}
		}
	}
	return nil
}

func analyze(s *State, l *Node, strict bool) (*tree, error) {
	t := &tree{root: l, nodes: map[string]*Node{l.ID: l}, edges: []*Rel{}, children: map[string][]*Rel{}, counts: map[string]*big.Int{}, rv: map[string]*big.Int{}}
	gates := map[string]string{}
	seq := map[string][]int{}
	hasEnv := false
	for _, r := range s.Edges("", treeEdge, "") {
		p := r.Properties
		if p["LossHID"] != l.ID {
			continue
		}
		a, b := s.Nodes[r.Source], s.Nodes[r.Target]
		if a == nil || b == nil || a.SoI != l.SoI || b.SoI != l.SoI || p["Lossuuid"] != l.UUID || a.Label == "Loss" && a != l {
			return nil, errors.New("invalid tree identity")
		}
		if _, e := checkEdge(s, r); e != nil {
			return nil, e
		}
		t.edges = append(t.edges, r)
		t.nodes[a.ID] = a
		t.nodes[b.ID] = b
		for key, reason := range map[string]string{"TailoredOut": "TailorReason", "CompleteBlock": "CompleteBlockReason", "AllowedRV": "AllowedRVReason"} {
			if p[key] == true {
				v := strings.TrimSpace(store.String(p[reason]))
				if v == "" || key == "AllowedRV" && utf8.RuneCountInString(v) < 20 {
					return nil, fmt.Errorf("%s required", reason)
				}
			}
		}
		if p["CompleteBlock"] == true && (b.Label != "Countermeasure" || a.Label != "Attack") {
			return nil, errors.New("invalid CompleteBlock endpoint")
		}
		op := store.String(p["LogicOperator"])
		if op != "OR" && op != "AND" && op != "SAND" || op != "SAND" && p["SANDSequence"] != nil {
			return nil, errors.New("invalid gate or sequence")
		}
		if b.Label == "Environment" {
			if op != "AND" || p["TailoredOut"] == true || strict && s.First(l.ID, "HAS_ENVIRONMENT") != b {
				return nil, errors.New("invalid environment gate")
			}
			hasEnv = true
			continue
		}
		if a == l && op == "AND" {
			return nil, errors.New("state gate must be OR or SAND")
		}
		if p["TailoredOut"] == true {
			continue
		}
		if gates[a.ID] != "" && gates[a.ID] != op {
			return nil, errors.New("inconsistent sibling gates")
		}
		gates[a.ID] = op
		if op == "SAND" {
			if p["SANDSequence"] == nil {
				return nil, errors.New("missing SANDSequence")
			}
			seq[a.ID] = append(seq[a.ID], store.Int(p["SANDSequence"]))
		}
		t.children[a.ID] = append(t.children[a.ID], r)
	}
	// The amendment allows a dedicated DerivedAsset terminal without adding
	// a thirteenth AT_RELATES_TO pair. Project its canonical reverse link
	// locally for counting, capacity and metric rollup.
	for _, r := range s.Edges("", "DERIVED_FROM", "") {
		parent, leaf := t.nodes[r.Target], s.Nodes[r.Source]
		if parent == nil || parent.Label != "Countermeasure" || leaf == nil || leaf.Label != "DerivedAsset" {
			continue
		}
		if leaf.SoI != l.SoI {
			return nil, errors.New("cross-SoI derived asset")
		}
		if gates[parent.ID] == "SAND" {
			return nil, errors.New("derived asset cannot join a SAND group")
		}
		op := first(gates[parent.ID], "AND")
		edge := &Rel{ID: r.ID, Source: parent.ID, Target: leaf.ID, Type: r.Type, Properties: P{"LogicOperator": op}}
		t.nodes[leaf.ID] = leaf
		t.edges = append(t.edges, edge)
		t.children[parent.ID] = append(t.children[parent.ID], edge)
	}
	for id, values := range seq {
		slices.Sort(values)
		for i, v := range values {
			if v != i {
				return nil, errors.New("SANDSequence must be contiguous from zero")
			}
		}
		slices.SortFunc(t.children[id], func(a, b *Rel) int {
			return store.Int(a.Properties["SANDSequence"]) - store.Int(b.Properties["SANDSequence"])
		})
	}
	for _, r := range t.edges {
		if r.Properties["AllowedRV"] == true && (t.nodes[r.Target].Label != "Attack" || len(t.children[r.Target]) > 0) {
			return nil, errors.New("AllowedRV requires terminal Attack")
		}
	}
	order, e := topological(t.edges)
	if e != nil {
		return nil, e
	}
	if len(order) == 0 {
		order = []string{l.ID}
	}
	t.order = order
	if strict && !hasEnv {
		return nil, errors.New("environment precondition required")
	}
	depth := map[string]int{l.ID: 0}
	width := map[int]int{}
	maxD, maxW := 0, 0
	all := map[string][]string{}
	for _, r := range t.edges {
		all[r.Source] = append(all[r.Source], r.Target)
	}
	for _, id := range order {
		d, ok := depth[id]
		if !ok && strict {
			return nil, errors.New("disconnected attack tree")
		}
		width[d]++
		maxW = max(maxW, width[d])
		maxD = max(maxD, d)
		if strict && t.nodes[id].Label == "Attack" && len(s.Edges(id, "EXPLOITS", "")) == 0 {
			return nil, errors.New("attack must EXPLOIT an entity")
		}
		for _, child := range all[id] {
			depth[child] = max(depth[child], d+1)
		}
	}
	warning := len(order) >= 800 || maxD >= 16 || maxW >= 40
	t.capacity = P{"nodes": len(order), "depth": maxD, "width": maxW, "warning": warning}
	if len(order) >= 1000 || maxD >= 20 || maxW >= 50 {
		return nil, fmt.Errorf("capacity exceeded (%d nodes, depth %d, width %d). Decompose the system to create smaller trees", len(order), maxD, maxW)
	}
	for i := len(order) - 1; i >= 0; i-- {
		id := order[i]
		total, rv := new(big.Int), new(big.Int)
		t.counts[id] = total
		t.rv[id] = rv
		if len(t.children[id]) == 0 && id != l.ID && t.nodes[id].Label != "Environment" {
			total.SetInt64(1)
			if t.nodes[id].Label == "Attack" {
				rv.SetInt64(1)
			}
		}
		for _, r := range t.children[id] {
			if r.Properties["CompleteBlock"] == true {
				total.Add(total, big.NewInt(1))
				continue
			}
			total.Add(total, t.counts[r.Target])
			if r.Properties["AllowedRV"] != true {
				rv.Add(rv, t.rv[r.Target])
			}
		}
	}
	if e = t.rollup(); e != nil {
		return nil, e
	}
	return t, nil
}

func (c *change) build(l *Node, auto bool, view P) (*tree, error) {
	t, e := analyze(c.State, l, true)
	if e != nil {
		return nil, e
	}
	now := store.Now()
	p := l.Properties
	if p["AttackTreeCreated"] == nil {
		p["AttackTreeCreated"] = now
		p["AttackTreeCreatedBy"] = c.u.UserName
		p["AttackTreeCreatedByEmail"] = c.u.Email
	}
	p["AttackTreeLastModified"] = now
	p["LastTreeBuild"] = now
	p["AttackTreeVersion"] = store.Int(p["AttackTreeVersion"]) + 1
	p["AttackTreeStatus"] = "ANALYST_REFINED"
	if auto {
		p["AttackTreeStatus"] = "AUTO_GENERATED"
	}
	p["TreeIsValid"] = true
	p["TreeHasRVs"] = t.rv[l.ID].Sign() > 0
	total := t.counts[l.ID]
	if total.IsInt64() {
		p["PathCount"] = total.Int64()
	} else {
		p["PathCount"] = int64(math.MaxInt64)
	}
	data := treeData(l)
	data["schema"] = "SSTPA-ATF-2.0"
	data["schemaVersion"] = "1.0"
	data["lossHID"] = l.ID
	data["lossuuid"] = l.UUID
	data["assetHID"] = lossAsset(c.State, l).ID
	data["environmentHID"] = c.First(l.ID, "HAS_ENVIRONMENT").ID
	data["builtAt"] = now
	data["attackTreeVersion"] = p["AttackTreeVersion"]
	data["pathCountExact"] = total.String()
	data["pathCountSaturated"] = !total.IsInt64()
	if view != nil {
		if saved, ok := data["lossToolView"].(P); ok {
			for k, v := range saved {
				if _, changed := view[k]; !changed {
					view[k] = v
				}
			}
		}
		data["lossToolView"] = view
	}
	data["validationSnapshot"] = snapshot(c.State, l)
	data["validationFindings"] = []P{}
	p["AttackTreeJSON"] = jsonText(data)
	if t.capacity["warning"] == true {
		c.result.Warnings = append(c.result.Warnings, "Decompose the system to create smaller trees.")
	}
	return t, nil
}

func (t *tree) response(s *State) P {
	l := t.root
	data := treeData(l)
	a := lossAsset(s, l)
	var root *Node
	if a != nil {
		root = s.First(a.ID, "HAS_GOAL")
	}
	nodes := []*Node{}
	for _, id := range t.order {
		nodes = append(nodes, t.nodes[id])
	}
	return P{"loss": l, "asset": a, "environment": s.First(l.ID, "HAS_ENVIRONMENT"), "nodes": nodes, "edges": t.edges, "view": data["lossToolView"], "snapshot": data["validationSnapshot"], "findings": data["validationFindings"], "capacity": t.capacity, "metrics": t.metrics, "rootGoal": root}
}

func Tree(s *State, id string) (P, error) {
	l := s.Node(id)
	if l == nil || l.Label != "Loss" {
		return nil, ErrNotFound
	}
	if l.S("AttackTreeJSON") != "" {
		c := &change{State: s, result: &Result{Derived: P{"lossesInvalidated": []string{}}}}
		c.reconcile(l)
	}
	t, e := analyze(s, l, false)
	if e != nil {
		return nil, e
	}
	return t.response(s), nil
}

func Paths(s *State, id string, page, size int, sortBy, order, filter string) (P, error) {
	l := s.Node(id)
	if l == nil || l.Label != "Loss" {
		return nil, ErrNotFound
	}
	t, e := analyze(s, l, false)
	if e != nil {
		return nil, e
	}
	paths := []P{}
	var visit func(string, []string, bool, bool)
	visit = func(id string, path []string, blocked, allowed bool) {
		if len(paths) >= 10000 {
			return
		}
		path = append(path, id)
		if blocked || len(t.children[id]) == 0 {
			if id != l.ID {
				rv := !blocked && t.nodes[id].Label == "Attack"
				metrics := t.leaf(id)
				paths = append(paths, P{"nodes": slices.Clone(path), "leafHID": id, "isRV": rv, "allowedRV": allowed, "completeBlock": blocked, "metrics": metrics})
			}
			return
		}
		for _, r := range t.children[id] {
			visit(r.Target, path, r.Properties["CompleteBlock"] == true, r.Properties["AllowedRV"] == true)
			if len(paths) >= 10000 {
				return
			}
		}
	}
	visit(l.ID, nil, false, false)
	paths = slices.DeleteFunc(paths, func(p P) bool {
		return filter == "rv" && p["isRV"] != true || filter == "unaddressed" && (p["isRV"] != true || p["allowedRV"] == true)
	})
	if sortBy != "" {
		slices.SortStableFunc(paths, func(a, b P) int {
			x := number(a["metrics"].(P)[sortBy])
			y := number(b["metrics"].(P)[sortBy])
			if order == "desc" {
				x, y = y, x
			}
			if x < y {
				return -1
			}
			if x > y {
				return 1
			}
			return 0
		})
	}
	size = min(max(size, 1), 100)
	start := min(len(paths), (min(10001, max(page, 1))-1)*size)
	total := t.counts[l.ID]
	return P{"totalExact": total.String(), "rvCountExact": t.rv[l.ID].String(), "truncated": total.Cmp(big.NewInt(10000)) > 0, "saturated": !total.IsInt64(), "maxMaterialized": 10000, "paths": paths[start:min(len(paths), start+size)], "metricBasis": "leaf-input projections"}, nil
}
