// Package engine implements the shared transaction pipeline for all editing tools.
package engine

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"reflect"
	"slices"
	"strings"

	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/schema"
	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/store"
)

type P = store.Props
type Node = store.Node
type Rel = store.Relationship
type State = store.State
type User = store.User

var ErrForbidden = errors.New("permission denied")
var ErrNotFound = errors.New("not found")
var ErrConflict = errors.New("version conflict")
var ErrDryRun = errors.New("dry run")

type Create struct {
	TempID        string `json:"tempId"`
	Label         string `json:"label"`
	ParentID      string `json:"parentId"`
	ParentRelType string `json:"parentRelType"`
	Properties    P      `json:"properties"`
}
type Edit struct {
	ID         string `json:"id"`
	Properties P      `json:"properties"`
	NewOwner   string `json:"newOwnerUserName"`
	Confirm    bool   `json:"confirmOrphans"`
}
type CommitRequest struct {
	ToolID              string   `json:"toolId"`
	SoI                 string   `json:"soiHID"`
	ExpectedVersion     *int64   `json:"expectedVersion"`
	DryRun              bool     `json:"dryRun"`
	CreateNodes         []Create `json:"createNodes"`
	UpdateNodes         []Edit   `json:"updateNodes"`
	DeleteNodes         []Edit   `json:"deleteNodes"`
	CreateRelationships []Rel    `json:"createRelationships"`
	UpdateRelationships []Edit   `json:"updateRelationships"`
	DeleteRelationships []Edit   `json:"deleteRelationships"`
}
type Result struct {
	CommitID      string   `json:"commitId"`
	Created       []P      `json:"createdNodes"`
	Updated       []*Node  `json:"updatedNodes"`
	Deleted       []string `json:"deletedNodeHIDs"`
	CreatedRels   []*Rel   `json:"createdRelationships"`
	UpdatedRels   []*Rel   `json:"updatedRelationships"`
	DeletedRels   []string `json:"deletedRelationshipIds"`
	Derived       P        `json:"derivedChanges"`
	Notifications P        `json:"notifications"`
	Warnings      []string `json:"warnings"`
}
type change struct {
	*State
	before    store.Graph
	u         *User
	tool, soi string
	temp      map[string]string
	result    *Result
	losses    map[string]bool
}

func begin(s *State, u *User, tool, soi string) (*change, error) {
	if u == nil || u.Status != store.Active {
		return nil, ErrForbidden
	}
	b, e := store.Copy(s.Graph)
	if e != nil {
		return nil, e
	}
	return &change{s, b, u, tool, soi, map[string]string{}, &Result{store.ID(), []P{}, []*Node{}, []string{}, []*Rel{}, []*Rel{}, []string{}, P{"requirementsCreated": 0, "requirementsOrphaned": 0, "entitiesRecomputed": 0, "lossesInvalidated": []string{}}, P{}, []string{}}, map[string]bool{}}, nil
}

func RunCommit(ctx context.Context, db store.GraphStore, name string, q CommitRequest) (out *Result, err error) {
	err = db.RunTx(ctx, func(s *State) error {
		var e error
		out, e = Commit(s, s.Users[name], q)
		if e == nil && q.DryRun {
			return ErrDryRun
		}
		return e
	})
	if errors.Is(err, ErrDryRun) {
		err = nil
	}
	return
}

// Commit operates inside the caller's RunTx. Return its error to roll back.
func Commit(s *State, u *User, q CommitRequest) (*Result, error) {
	if q.ToolID != "sstpa.loss" && q.ExpectedVersion != nil && *q.ExpectedVersion != s.Revision {
		return nil, ErrConflict
	}
	c, e := begin(s, u, q.ToolID, q.SoI)
	if e != nil {
		return nil, e
	}
	if e = c.apply(q); e != nil {
		return nil, e
	}
	for id := range c.losses {
		l := s.Nodes[id]
		if l == nil || q.ExpectedVersion == nil || *q.ExpectedVersion != int64(store.Int(l.Properties["AttackTreeVersion"])) {
			return nil, ErrConflict
		}
	}
	return c.finish()
}

func (c *change) node(id string) *Node {
	if h := c.temp[id]; h != "" {
		id = h
	}
	return c.Node(id)
}

func (c *change) add(label, idx string, p P) *Node {
	owner := c.u
	if label == "Project" {
		owner = &User{UserName: store.Tools, Email: "nihlo2025@proton.me"}
	}
	return c.Add(label, c.Next(label, idx), p, owner)
}

func (c *change) create(v Create) (*Node, error) {
	if _, ok := schema.Labels[v.Label]; !ok {
		return nil, fmt.Errorf("unknown label %q", v.Label)
	}
	if v.TempID != "" && (c.temp[v.TempID] != "" || c.Node(v.TempID) != nil) {
		return nil, errors.New("duplicate temporary ID")
	}
	if c.u.Role == store.Admin && v.Label != "Project" || v.Label == "Project" && c.u.Role == store.UserRole {
		return nil, ErrForbidden
	}
	if v.Label == "ControlsBaseline" {
		return nil, errors.New("use baseline commit")
	}
	if v.Label == "Connection" {
		for k := range v.Properties {
			if schema.Inherited[k] {
				return nil, fmt.Errorf("inherited property %s", k)
			}
		}
	}
	if e := schema.Validate(schema.Labels[v.Label].Properties, v.Properties, false); e != nil {
		return nil, e
	}
	par := c.node(v.ParentID)
	if v.ParentID != "" && par == nil {
		return nil, ErrNotFound
	}
	soi := c.soi
	if par != nil {
		soi = par.SoI
	}
	idx := schema.Index(soi)
	switch v.Label {
	case "Project", "Sandbox":
		idx = "null"
		if v.Label == "Project" && len(c.List("Project", "")) != 0 {
			return nil, errors.New("only one Project permitted")
		}
	case "System":
		if par == nil {
			return nil, errors.New("system needs a parent")
		}
		if par.Label == "Component" {
			idx = fmt.Sprintf("%s.%d", idx, schema.Sequence(par.HID))
		} else {
			idx = c.NextSystem()
		}
		if c.Nodes[schema.HID("System", idx, 0)] != nil {
			return nil, errors.New("child system already exists")
		}
	default:
		if par != nil && par.Label == "Project" && v.Label == "Requirement" {
			idx = "null"
		} else if root := c.Nodes[soi]; root == nil || root.Label != "System" {
			return nil, errors.New("missing containing System")
		}
	}
	n := c.add(v.Label, idx, v.Properties)
	if v.TempID != "" {
		c.temp[v.TempID] = n.ID
	}
	if par != nil {
		if e := c.connect(Rel{Source: par.ID, Target: n.ID, Type: v.ParentRelType}); e != nil {
			return nil, e
		}
	}
	if n.Label == "System" {
		c.defaults(n, par)
	}
	return n, nil
}

func (c *change) defaults(sys, par *Node) {
	idx := schema.Index(sys.ID)
	makeChild := func(a *Node, t, label string, p P) *Node {
		n := c.add(label, idx, p)
		c.Link(a.ID, t, n.ID, nil)
		return n
	}
	pur := makeChild(sys, "REALIZES", "Purpose", P{"Name": "Default Purpose"})
	env := makeChild(sys, "ACTS_IN", "Environment", P{"Name": "Default Environment"})
	state := makeChild(sys, "EXHIBITS", "State", P{"Name": "Default State"})
	c.Link(state.ID, "VALID_IN", env.ID, nil)
	makeChild(sys, "HAS_PERSPECTIVE", "Perspective", P{"Name": "Default Perspective"})
	if par.Label != "Component" {
		return
	}
	allocated := map[string]bool{par.ID: true}
	for _, r := range c.Edges("", "ALLOCATED_TO", par.ID) {
		allocated[r.Source] = true
	}
	seen := map[string]bool{}
	for _, r := range c.Edges("", "", "") {
		if !allocated[r.Source] || seen[r.Target] {
			continue
		}
		src := c.Nodes[r.Target]
		if src == nil {
			continue
		}
		if r.Type != "HAS_REQUIREMENT" && !current(r) {
			continue
		}
		seen[r.Target] = true
		p := P{}
		for k, v := range src.Properties {
			if d, ok := schema.Labels[src.Label].Properties[k]; ok && !d.Fixed {
				p[k] = v
			}
		}
		if src.Label == "Requirement" {
			makeChild(pur, "HAS_REQUIREMENT", "Requirement", p)
			continue
		}
		a := makeChild(sys, "HAS_ASSET", "Asset", p)
		losses := c.Edges(src.ID, "HAS_LOSS", "")
		if len(losses) == 0 {
			losses = []*Rel{{}}
		}
		for _, edge := range losses {
			lp := P{"Name": "Loss of " + a.Name()}
			for _, group := range [][]string{{"SafetyCritical", "MissionCritical", "FlightCritical", "SecurityCritical"}, schema.Assurances} {
				k := group[0]
				for _, f := range group {
					if a.Properties[f] == true {
						k = f
						break
					}
				}
				lp[k] = true
			}
			if old := c.Nodes[edge.Target]; old != nil {
				for k, v := range old.Properties {
					if d, ok := schema.Labels["Loss"].Properties[k]; ok && !d.Fixed {
						lp[k] = v
					}
				}
				lp["AttackTreeStatus"] = "NOT_BUILT"
			}
			loss := makeChild(a, "HAS_LOSS", "Loss", lp)
			c.Link(loss.ID, "HAS_ENVIRONMENT", env.ID, nil)
			makeChild(a, "HAS_GOAL", "GsnGoal", P{"Name": "Prevent " + loss.Name()})
		}
	}
}

func (c *change) edit(v Edit) error {
	n := c.node(v.ID)
	if n == nil {
		if c.Reference.Nodes[v.ID] != nil {
			return store.ErrReadOnly
		}
		return ErrNotFound
	}
	admin := c.u.Role != store.UserRole
	if n.Label == "ControlsBaseline" && len(v.Properties) > 0 {
		return errors.New("use controls baseline commit")
	}
	if n.Label == "Project" && !admin || n.Label == "Sandbox" && !admin && n.S("Owner") != c.u.UserName {
		return ErrForbidden
	}
	if v.NewOwner != "" {
		dest := c.Users[v.NewOwner]
		if dest == nil || dest.Status != store.Active || dest.Role == store.Admin || !admin && v.NewOwner != c.u.UserName || n.S("Creator") == store.Tools {
			return ErrForbidden
		}
		n.Properties["Owner"] = dest.UserName
		n.Properties["OwnerEmail"] = dest.Email
	}
	for k, x := range v.Properties {
		if k == "Creator" && admin && n.S("Creator") != store.Tools {
			u := c.Users[store.String(x)]
			if u == nil {
				return ErrNotFound
			}
			n.Properties[k] = u.UserName
			n.Properties["CreatorEmail"] = u.Email
			continue
		}
		if c.u.Role == store.Admin && n.Label != "Project" {
			return ErrForbidden
		}
		if schema.Inherited[k] && inherited(c.State, n) {
			return fmt.Errorf("inherited property %s", k)
		}
		if n.Label == "Loss" && (k == "MetricDefinitionsJSON" || k == "AnalysisProfileJSON" || k == "AttackTreeStatus") {
			if c.tool != "sstpa.loss" {
				return ErrForbidden
			}
			c.losses[n.ID] = true
		}
		layout := map[string]string{"GoalStructure": "sstpa.goalkeeper", "UseCaseDiagramJSON": "sstpa.usecase", "ControlStructureJSON": "sstpa.flow", "FunctionalFlowJSON": "sstpa.flow"}
		p := P{k: x}
		if e := schema.Validate(schema.Labels[n.Label].Properties, p, layout[k] != "" && layout[k] == c.tool); e != nil {
			return e
		}
		n.Properties[k] = p[k]
	}
	return nil
}

func (c *change) connect(v Rel) error {
	a := c.node(v.Source)
	b := c.node(v.Target)
	if v.Type == "REFERENCES" {
		b = c.Reference.Nodes[v.Target]
	}
	if a == nil || b == nil {
		return ErrNotFound
	}
	if c.u.Role == store.Admin || a.Label == "Project" && v.Type != "HAS_SYSTEM" && c.u.Role == store.UserRole {
		return ErrForbidden
	}
	if a.Label == "Sandbox" && c.u.Role == store.UserRole && a.S("Owner") != c.u.UserName {
		return ErrForbidden
	}
	if e := schema.Validate(schema.RelProperties[v.Type], v.Properties, false); e != nil {
		return e
	}
	if schema.Trace(v.Type) {
		return c.trace(a, b, v.Type, store.String(v.Properties["TraceStateHID"]), store.String(v.Properties["TraceNote"]))
	}
	if v.Type == "AT_RELATES_TO" {
		if c.tool != "sstpa.loss" {
			return ErrForbidden
		}
		l := c.node(store.String(v.Properties["LossHID"]))
		if l == nil || l.Label != "Loss" || l.SoI != a.SoI {
			return errors.New("invalid LossHID")
		}
		if id := v.Properties["Lossuuid"]; id != nil && id != l.UUID {
			return errors.New("invalid Lossuuid")
		}
		v.Properties["LossHID"] = l.ID
		v.Properties["Lossuuid"] = l.UUID
		c.losses[l.ID] = true
	}
	c.Link(a.ID, v.Type, b.ID, v.Properties)
	return nil
}

func (c *change) apply(q CommitRequest) error {
	for _, v := range q.CreateNodes {
		if _, e := c.create(v); e != nil {
			return e
		}
	}
	for _, v := range q.UpdateNodes {
		if e := c.edit(v); e != nil {
			return e
		}
	}
	for i, list := range [][]Edit{q.DeleteRelationships, q.UpdateRelationships} {
		for _, v := range list {
			r := c.Relationships[v.ID]
			if r == nil {
				return ErrNotFound
			}
			if a := c.Nodes[r.Source]; a != nil && a.Label == "Project" && c.u.Role == store.UserRole && r.Type != "HAS_SYSTEM" {
				return ErrForbidden
			}
			if c.u.Role == store.Admin || r.Type == "AT_RELATES_TO" && c.tool != "sstpa.loss" || schema.Trace(r.Type) {
				return ErrForbidden
			}
			if r.Type == "AT_RELATES_TO" {
				c.losses[store.String(r.Properties["LossHID"])] = true
				for _, k := range []string{"LossHID", "Lossuuid"} {
					if x, ok := v.Properties[k]; ok && x != r.Properties[k] {
						return errors.New("immutable loss identity")
					}
				}
			}
			if i == 0 {
				delete(c.Relationships, v.ID)
			} else {
				if e := schema.Validate(schema.RelProperties[r.Type], v.Properties, false); e != nil {
					return e
				}
				maps.Copy(r.Properties, v.Properties)
			}
		}
	}
	for _, v := range q.CreateRelationships {
		if e := c.connect(v); e != nil {
			return e
		}
	}
	for _, v := range q.DeleteNodes {
		if e := c.remove(v); e != nil {
			return e
		}
	}
	return nil
}

func (c *change) remove(v Edit) error {
	n := c.node(v.ID)
	if n == nil {
		if c.Reference.Nodes[v.ID] != nil {
			return store.ErrReadOnly
		}
		return ErrNotFound
	}
	if c.u.Role == store.Admin || n.Label == "Project" || n.Label == "Sandbox" && n.S("Owner") != c.u.UserName && c.u.Role != store.Root {
		return ErrForbidden
	}
	if !v.Confirm && (n.Label == "System" || n.Label == "GsnGoal" || len(c.Edges(n.ID, "", "")) > 0) {
		return errors.New("confirmOrphans required for dependent nodes")
	}
	gone := map[string]bool{n.ID: true}
	if n.Label == "System" || n.Label == "Sandbox" || n.Label == "Component" {
		for _, x := range c.Nodes {
			if x.SoI != "" && x.SoI == n.ID {
				gone[x.ID] = true
			}
		}
		for _, r := range c.Relationships {
			if gone[r.Source] && (r.Type == "PARENTS" || r.Type == "HAS_SYSTEM") && c.Nodes[r.Target] != nil && c.Nodes[r.Target].Label == "System" && !gone[r.Target] {
				return errors.New("remove child systems first")
			}
		}
	}
	for id, r := range c.Relationships {
		if schema.Trace(r.Type) && (gone[r.Source] || gone[r.Target] || gone[store.String(r.Properties["TraceStateHID"])]) {
			if current(r) {
				r.Properties["TraceStatus"] = "INVALIDATED"
			}
			continue
		}
		if gone[r.Source] || gone[r.Target] || gone[store.String(r.Properties["LossHID"])] {
			delete(c.Relationships, id)
		}
	}
	for id := range gone {
		delete(c.Nodes, id)
		delete(c.Protection, id)
	}
	return nil
}

func (c *change) finish() (*Result, error) {
	if e := c.checkOrphans(); e != nil {
		return nil, e
	}
	if e := c.validate(); e != nil {
		return nil, e
	}
	if e := c.derive(); e != nil {
		return nil, e
	}
	for _, l := range c.List("Loss", "") {
		if c.losses[l.ID] {
			if _, e := c.build(l, false, nil); e != nil {
				return nil, e
			}
		} else if l.S("AttackTreeJSON") != "" {
			c.reconcile(l)
		}
	}
	if e := c.notify(); e != nil {
		return nil, e
	}
	return c.result, nil
}

func (c *change) notify() error {
	out := c.result
	affected := map[string]bool{}
	types := map[string]bool{}
	for id, r := range c.Relationships {
		old := c.before.Relationships[id]
		if old == nil {
			out.CreatedRels = append(out.CreatedRels, r)
		} else if !reflect.DeepEqual(r, old) {
			out.UpdatedRels = append(out.UpdatedRels, r)
		} else {
			continue
		}
		affected[r.Source] = true
		affected[r.Target] = true
		types[r.Type] = true
	}
	for id, r := range c.before.Relationships {
		if c.Relationships[id] == nil {
			out.DeletedRels = append(out.DeletedRels, id)
			affected[r.Source] = true
			affected[r.Target] = true
			types[r.Type] = true
		}
	}
	temp := map[string]string{}
	for k, id := range c.temp {
		temp[id] = k
	}
	for _, n := range c.List("", "") {
		old := c.before.Nodes[n.ID]
		if old == nil {
			out.Created = append(out.Created, P{"tempId": temp[n.ID], "node": n, "hid": n.ID, "uuid": n.UUID})
			continue
		}
		if affected[n.ID] || !reflect.DeepEqual(n, old) {
			n.Properties["LastTouch"] = store.Now()
			out.Updated = append(out.Updated, n)
			affected[n.ID] = true
		}
	}
	for id := range c.before.Nodes {
		if c.Nodes[id] == nil {
			out.Deleted = append(out.Deleted, id)
			affected[id] = true
		}
	}
	recipients := map[string][]string{}
	details := map[string][]string{}
	for id := range affected {
		n := c.before.Nodes[id]
		if n == nil || n.S("Owner") == c.u.UserName {
			continue
		}
		owner := n.S("Owner")
		recipients[owner] = append(recipients[owner], id)
		action := "modified"
		if next := c.Nodes[id]; next == nil {
			action = "deleted"
		} else if next.S("Owner") != owner {
			action = "owner changed from " + owner + " to " + next.S("Owner")
		}
		details[owner] = append(details[owner], id+" "+action)
	}
	names := slices.Sorted(maps.Keys(recipients))
	for _, owner := range names {
		ids := recipients[owner]
		slices.Sort(ids)
		slices.Sort(details[owner])
		if e := c.Send(&store.Message{Sender: c.u.UserName, Recipient: owner, Subject: "Engineering data changed", Type: "CHANGE_NOTIFICATION", Body: strings.Join(details[owner], "\n"), HIDs: ids, Types: slices.Sorted(maps.Keys(types)), CommitID: out.CommitID}); e != nil {
			return e
		}
	}
	out.Notifications = P{"messagesGenerated": len(names), "recipients": names}
	return nil
}

// Check for lost containment separately from conformance. A node can have
// arbitrary analytical links and still lose its last structural parent.
func (c *change) checkOrphans() error {
	for id, r := range c.before.Relationships {
		if c.Relationships[id] != nil || c.Nodes[r.Target] == nil {
			continue
		}
		switch r.Type {
		case "HAS_ELEMENT", "HAS_FUNCTION", "HAS_INTERFACE", "HAS_CONNECTION", "HAS_ASSET", "EXHIBITS", "REALIZES", "ACTS_IN", "HAS_PERSPECTIVE", "HAS_SECURITY", "HAS_USECASE", "HAS_CONTROLS_BASELINE":
			if len(c.Edges("", r.Type, r.Target)) == 0 {
				return fmt.Errorf("orphan %s: remove or re-associate before commit", r.Target)
			}
		}
	}
	return nil
}
