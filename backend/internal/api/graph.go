package api

import (
	"errors"
	"maps"
	"slices"
	"strings"

	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/engine"
	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/store"
)

func page[T any](r *request, items []T, def int) []T {
	off := r.num("offset", 0, len(items))
	return items[off:min(len(items), off+max(r.num("limit", def, 5000), 1))]
}

func edges(s *store.State, nodes []*store.Node) []*store.Relationship {
	included := map[string]bool{}
	for _, n := range nodes {
		included[n.ID] = true
	}
	out := []*store.Relationship{}
	for _, e := range s.Edges("", "", "") {
		if included[e.Source] && included[e.Target] {
			out = append(out, e)
		}
	}
	return out
}

func sandboxIDs(s *store.State, id string) map[string]bool {
	ids := map[string]bool{id: true}
	for _, r := range s.Edges(id, "HAS_SYSTEM", "") {
		if r.Source != id {
			continue
		}
		prefix := strings.TrimSuffix(r.Target, "_0")
		for _, n := range s.Nodes {
			if n.SoI == r.Target || strings.HasPrefix(n.SoI, prefix+".") {
				ids[n.ID] = true
			}
		}
	}
	return ids
}

func hierarchy(r *request) (any, error) {
	systems, boxes, nodes := []*store.Node{}, []*store.Node{}, []*store.Node{}
	var project *store.Node
	skip := map[string]bool{}
	if r.q("includeSandboxes") != "true" {
		for _, b := range r.List("Sandbox", "") {
			maps.Copy(skip, sandboxIDs(r.State, b.ID))
		}
	}
	scope := r.q("scope")
	for _, n := range r.List("", "") {
		if skip[n.ID] {
			continue
		}
		switch n.Label {
		case "Project":
			project = n
		case "System":
			systems = append(systems, n)
		case "Sandbox":
			boxes = append(boxes, n)
		case "Component":
			if scope != "full" && scope != "primary" && len(r.Edges(n.ID, "PARENTS", "")) == 0 {
				continue
			}
		default:
			if scope != "full" && !(scope == "primary" && len(r.Edges(n.SoI, "", n.ID)) > 0) {
				continue
			}
		}
		nodes = append(nodes, n)
	}
	return P{"project": project, "systems": systems, "sandboxes": boxes, "nodes": nodes, "relationships": edges(r.State, nodes), "revision": r.Revision}, nil
}

func graph(r *request) (any, error) {
	sys := r.Node(r.param("hid"))
	if sys == nil || sys.Label != "System" {
		return nil, engine.ErrNotFound
	}
	nodes := r.List("", sys.ID)
	if r.q("depth") != "" {
		depth := r.num("depth", 2, 32)
		seen := map[string]bool{sys.ID: true}
		queue := []string{sys.ID}
		for i := 0; i < depth && len(queue) > 0; i++ {
			next := []string{}
			for _, id := range queue {
				for _, edge := range append(r.Edges(id, "", ""), r.Edges("", "", id)...) {
					for _, x := range []string{edge.Source, edge.Target} {
						if !seen[x] && r.Nodes[x] != nil && r.Nodes[x].SoI == sys.ID {
							seen[x] = true
							next = append(next, x)
						}
					}
				}
			}
			queue = next
		}
		nodes = slices.DeleteFunc(nodes, func(n *store.Node) bool { return !seen[n.ID] })
	}
	part := page(r, nodes, 5000)
	return P{"soi": sys, "nodes": part, "relationships": edges(r.State, part), "totalNodes": len(nodes), "revision": r.Revision}, nil
}

func node(r *request) (any, error) {
	n := r.Node(r.param("id"))
	if n == nil {
		return nil, engine.ErrNotFound
	}
	in, out := r.Edges("", "", n.ID), r.Edges(n.ID, "", "")
	parents := []*store.Node{}
	for _, e := range in {
		if p := r.Nodes[e.Source]; p != nil {
			parents = append(parents, p)
		}
	}
	path := []*store.Node{n}
	seen := map[string]bool{n.ID: true}
	cursor := n
	if n.SoI != "" && n.SoI != n.ID {
		cursor = r.Nodes[n.SoI]
		if cursor != nil {
			path = append(path, cursor)
			seen[cursor.ID] = true
		}
	}
	for cursor != nil && len(path) < 64 {
		var parent *store.Node
		for _, e := range r.Edges("", "", cursor.ID) {
			if e.Type == "HAS_SYSTEM" || e.Type == "PARENTS" || e.Type == "HAS_ELEMENT" {
				parent = r.Nodes[e.Source]
				break
			}
		}
		if parent == nil || seen[parent.ID] {
			break
		}
		seen[parent.ID] = true
		path = append(path, parent)
		cursor = parent
	}
	return P{"node": n, "soiHID": n.SoI, "soi": r.Nodes[n.SoI], "incoming": in, "outgoing": out, "pathToRoot": path, "parents": parents}, nil
}

func matches(r *request, n *store.Node) bool {
	q := strings.ToLower(r.q("q"))
	if q == "" || q == strings.ToLower(n.ID) || q == strings.ToLower(n.UUID) {
		return true
	}
	for _, v := range []string{n.Name(), n.S("ShortDescription"), n.S("ExternalID")} {
		if strings.EqualFold(v, q) || r.q("exact") != "true" && strings.Contains(strings.ToLower(v), q) {
			return true
		}
	}
	return false
}

func search(r *request) (any, error) {
	items := []*store.Node{}
	for _, n := range r.List(r.q("type"), r.q("soi")) {
		if matches(r, n) {
			items = append(items, n)
		}
	}
	def := 200
	if r.URL.Path == "/api/search" {
		def = 100
	}
	return P{"items": page(r, items, def), "total": len(items)}, nil
}

func reset(r *request) (any, error) {
	if r.user.Role == store.Admin {
		return nil, engine.ErrForbidden
	}
	e := r.ResetExample()
	return P{"nodes": len(r.Example.Nodes), "relationships": len(r.Example.Relationships)}, e
}

func validateRel(r *request) (any, error) {
	var q struct {
		store.Relationship
		ToolID string
	}
	if e := r.body(&q); e != nil {
		return nil, e
	}
	reason, rule := "", ""
	e := engine.ValidateRel(r.State, r.user, q.ToolID, q.Relationship)
	if e != nil {
		reason = e.Error()
		rule = "3.3.4"
	}
	return P{"valid": e == nil, "reason": reason, "ruleId": rule}, nil
}

func commit(r *request) (any, error) {
	var q engine.CommitRequest
	if e := r.body(&q); e != nil {
		return nil, e
	}
	v, e := engine.Commit(r.State, r.user, q)
	if e == nil && q.DryRun {
		e = engine.ErrDryRun
	}
	return v, e
}

func matrix(r *request) (any, error)      { return engine.Matrix(r.State, r.q("soi"), r.q("asset")), nil }
func criticality(r *request) (any, error) { return engine.Criticality(r.State, r.q("soi")), nil }
func trace(r *request) (any, error) {
	var q engine.TraceRequest
	if e := r.body(&q); e != nil {
		return nil, e
	}
	v, e := engine.Trace(r.State, r.user, q)
	if e == nil && q.DryRun {
		e = engine.ErrDryRun
	}
	return v, e
}

func ack(r *request) (any, error) {
	if r.user.Role == store.Admin {
		return nil, engine.ErrForbidden
	}
	var q struct{ RelationshipID string }
	if e := r.body(&q); e != nil {
		return nil, e
	}
	v := r.Relationships[q.RelationshipID]
	if v == nil {
		return nil, engine.ErrNotFound
	}
	if v.Properties["TraceStatus"] != "INVALIDATED" {
		return nil, errors.New("trace is not invalidated")
	}
	v.Properties["AcknowledgedInvalidation"] = true
	return v, nil
}

func tree(r *request) (any, error) { return engine.Tree(r.State, r.param("lossId")) }
func paths(r *request) (any, error) {
	return engine.Paths(r.State, r.param("lossId"), r.num("page", 1, 10000), r.num("pageSize", 100, 100), r.q("sortBy"), r.q("order"), r.q("filter"))
}

func loss(r *request) (any, error) {
	id := r.param("lossId")
	if strings.HasSuffix(r.URL.Path, "/validate") {
		return engine.ValidateLoss(r.State, r.user, id)
	}
	var q engine.LossRequest
	if r.ContentLength != 0 {
		if e := r.body(&q); e != nil {
			return nil, e
		}
	}
	return engine.LossCommit(r.State, r.user, id, q, strings.HasSuffix(r.URL.Path, "/autobuild"))
}

func goals(r *request) (any, error) { return engine.Goals(r.State, r.q("soi")), nil }
func goal(r *request) (any, error) {
	g, e := engine.Goal(r.State, r.param("rootGoalId"))
	if r.Method == "POST" && e == nil {
		return g["validation"], nil
	}
	return g, e
}

func baseline(r *request) (any, error) { return engine.BaselineFor(r.State, r.q("soi")), nil }
func generate(r *request) (any, error) {
	var q engine.ControlsRequest
	if e := r.body(&q); e != nil {
		return nil, e
	}
	return engine.Generate(r.State, q)
}

func controls(r *request) (any, error) {
	var q engine.ControlsRequest
	if e := r.body(&q); e != nil {
		return nil, e
	}
	return engine.ControlsCommit(r.State, r.user, q)
}

func frameworks(r *request) (any, error) {
	counts := map[string]int{}
	for _, n := range r.Reference.Nodes {
		counts[n.S("FrameworkName")]++
	}
	items := []P{}
	for _, f := range slices.Sorted(maps.Keys(counts)) {
		items = append(items, P{"name": f, "count": counts[f], "license": store.Licenses[f]})
	}
	return items, nil
}

func reference(r *request) (any, error) {
	fw, id, parent := r.q("framework"), r.param("externalId"), r.q("parentId")
	items := []*store.Node{}
	for _, n := range r.Reference.List(r.q("type"), "") {
		if fw != "" && fw != n.S("FrameworkName") {
			continue
		}
		if id != "" && (id == n.ID || id == n.S("ExternalID")) {
			return P{"node": n, "incoming": r.Reference.Edges("", "", n.ID), "outgoing": r.Reference.Edges(n.ID, "", "")}, nil
		}
		if parent != "" && len(r.Reference.Edges(parent, "", n.ID))+len(r.Reference.Edges(fw+":"+parent, "", n.ID)) == 0 {
			continue
		}
		if matches(r, n) {
			items = append(items, n)
		}
	}
	if id != "" {
		return nil, engine.ErrNotFound
	}
	return P{"items": page(r, items, 100), "total": len(items)}, nil
}

func clone(r *request) (any, error) {
	var q engine.CloneRequest
	if e := r.body(&q); e != nil {
		return nil, e
	}
	return engine.Clone(r.State, r.user, q)
}

func reports(r *request) (any, error) {
	rows := []P{}
	for _, k := range slices.Sorted(maps.Keys(engine.Reports)) {
		rows = append(rows, P{"id": k, "name": engine.Reports[k]})
	}
	return rows, nil
}

func report(r *request) (any, error) {
	var q struct {
		SoIHID, ReportType, Format string
		IncludeModelAppendix       bool
	}
	if e := r.body(&q); e != nil {
		return nil, e
	}
	appendix := ""
	if q.IncludeModelAppendix {
		for _, lang := range []string{"SYSML", "KERML"} {
			txt, e := r.api.model.Export(r.Context(), r.Graph, r.Reference, ModelRequest{Language: lang, Scope: "SOI", SoIHID: q.SoIHID})
			if e != nil {
				return nil, e
			}
			appendix += "\n" + txt
		}
	}
	b, mime, e := engine.Report(r.State, q.SoIHID, q.ReportType, q.Format, appendix)
	return download{b, mime, "sstpa-report." + q.Format}, e
}
