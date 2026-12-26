package engine

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"strings"
	"testing"

	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/schema"
	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/store"
)

const sys = "SYS_1_0"

func fixture(t *testing.T) (*State, *User) {
	t.Helper()
	s, e := store.Seed(store.SeedOptions{DevUsers: true})
	if e != nil {
		t.Fatal(e)
	}
	return s, s.Users["engineer"]
}

func TestCommitAndRollback(t *testing.T) {
	s, _ := fixture(t)
	db := store.NewMemoryStore(s)
	ctx := t.Context()
	q := CommitRequest{ToolID: "sstpa.main", SoI: sys, CreateNodes: []Create{{TempID: "$1", Label: "Component", ParentID: sys, ParentRelType: "HAS_ELEMENT", Properties: P{"Name": "Telemetry"}}, {TempID: "$2", Label: "Requirement", ParentID: "$1", ParentRelType: "HAS_REQUIREMENT"}}}
	q.DryRun = true
	if _, e := RunCommit(ctx, db, "engineer", q); e != nil {
		t.Fatal(e)
	}
	snap, _ := db.Snapshot(ctx)
	if snap.Revision != 0 {
		t.Fatal("dry run committed")
	}
	q.DryRun = false
	res, e := RunCommit(ctx, db, "engineer", q)
	if e != nil {
		t.Fatal(e)
	}
	if len(res.Created) != 2 || res.Notifications["messagesGenerated"] != 1 {
		t.Fatal(res)
	}
	hid := res.Created[0]["hid"].(string)
	if e = db.RunTx(ctx, func(s *State) error { delete(s.Mailboxes, "engineer"); return nil }); e != nil {
		t.Fatal(e)
	}
	if _, e = RunCommit(ctx, db, "rootadmin", CommitRequest{UpdateNodes: []Edit{{ID: hid, Properties: P{"Name": "edited"}}}}); e == nil {
		t.Fatal("missing mailbox accepted")
	}
	snap, _ = db.Snapshot(ctx)
	if snap.Nodes[hid].Name() != "Telemetry" {
		t.Fatal("notification rollback failed")
	}
}

func TestRules(t *testing.T) {
	for _, tc := range []struct {
		name string
		r    Rel
	}{{"cross", Rel{Source: "ST_1_1", Target: "ST_1.1_1", Type: "TRANSITIONS_TO"}}, {"unauthorized", Rel{Source: "UC_1_1", Target: "REQ_1_1", Type: "HAS_REQUIREMENT"}}, {"DAG", Rel{Source: "REQ_1_1", Target: "REQ_1_1", Type: "PARENTS"}}, {"duplicate", Rel{Source: "INT_1_1", Target: "CNN_1_1", Type: "PARTICIPATES_IN"}}, {"tree", Rel{Source: "LOS_1_1", Target: "ST_1_1", Type: treeEdge, Properties: P{"LossHID": "LOS_1_1"}}}} {
		t.Run(tc.name, func(t *testing.T) {
			s, u := fixture(t)
			if _, e := Commit(s, u, CommitRequest{CreateRelationships: []Rel{tc.r}}); e == nil {
				t.Fatal("accepted")
			}
		})
	}
	s, u := fixture(t)
	if _, e := Commit(s, u, CommitRequest{CreateRelationships: []Rel{{Source: "INT_1.1_1", Target: "CNN_1_1", Type: "PARTICIPATES_IN"}}}); e != nil {
		t.Fatal(e)
	}
	if _, e := Commit(s, u, CommitRequest{UpdateNodes: []Edit{{ID: "INT_1_1", Properties: P{"Availability": false}}}}); e == nil {
		t.Fatal("inherited write allowed")
	}
}

func TestCascadeAndUseCase(t *testing.T) {
	s, u := fixture(t)
	par := s.Nodes["EL_1.1.1_2"]
	q := CommitRequest{CreateNodes: []Create{{Label: "System", ParentID: par.ID, ParentRelType: "PARENTS"}}}
	if _, e := Commit(s, u, q); e != nil {
		t.Fatal(e)
	}
	soi := "SYS_1.1.1.2_0"
	for _, label := range strings.Fields("System Requirement Purpose Asset Environment State Loss GsnGoal Perspective") {
		if len(s.List(label, soi)) == 0 {
			t.Fatal(label)
		}
	}
	if s.Nodes["UC_1_1"].Properties["IsComplete"] != true {
		t.Fatal("complete use case")
	}
	if _, e := Commit(s, u, CommitRequest{UpdateNodes: []Edit{{ID: "UC_1_1", Properties: P{"Precondition": nil}}}}); e != nil {
		t.Fatal(e)
	}
	if s.Nodes["UC_1_1"].Properties["IsComplete"] != false {
		t.Fatal("incomplete use case")
	}
}

func TestTrace(t *testing.T) {
	s, u := fixture(t)
	req := TraceRequest{SoIHID: sys, AssetHID: "AST_1_1", Cells: []Cell{{EntityHID: "INT_1_1", StateHID: "ST_1_1", Type: "HOLDS"}}}
	if _, e := Trace(s, u, req); e != nil {
		t.Fatal(e)
	}
	rels := s.Edges("INT_1_1", "", "AST_1_1")
	if len(rels) != 2 {
		t.Fatal(rels)
	}
	found := ""
	for _, n := range s.List("Requirement", sys) {
		if n.S("RStatement") == "Sensor uplink SHALL protect the Availability of Fire alert data." {
			found = n.ID
		}
	}
	if found == "" || s.Nodes[found].Properties["Orphan"] != false {
		t.Fatal("protection not created")
	}
	b := s.Add("Asset", "AST_1_2", P{"MissionLevel": 5, "Privacy": true}, u)
	s.Link(sys, "HAS_ASSET", b.ID, nil)
	req.AssetHID = b.ID
	if _, e := Trace(s, u, req); e != nil {
		t.Fatal(e)
	}
	conn := s.Nodes["CNN_1_1"]
	if conn.Properties["Privacy"] != true || store.Int(conn.Properties["MissionLevel"]) != 5 || conn.Properties["Availability"] != true {
		t.Fatal(conn)
	}
	req.AssetHID = "AST_1_1"
	req.Cells[0].Clear = true
	if _, e := Trace(s, u, req); e != nil {
		t.Fatal(e)
	}
	if s.Nodes[found].Properties["Orphan"] != true || conn.Properties["Availability"] != false {
		t.Fatal("stale derivation")
	}
}

func TestLoss(t *testing.T) {
	s, u := fixture(t)
	id := "LOS_1_1"
	out, e := LossCommit(s, u, id, LossRequest{}, true)
	if e != nil {
		t.Fatal(e)
	}
	if out["attackTreeVersion"] != 1 {
		t.Fatal(out)
	}
	p, e := Paths(s, id, 1, 100, "", "", "")
	if e != nil || p["totalExact"] != "3" {
		t.Fatal(p, e)
	}
	version := int64(0)
	if _, e = LossCommit(s, u, id, LossRequest{CommitRequest: CommitRequest{ExpectedVersion: &version}}, false); !errors.Is(e, ErrConflict) {
		t.Fatal(e)
	}
	version = 1
	if _, e = LossCommit(s, u, id, LossRequest{CommitRequest: CommitRequest{ExpectedVersion: &version}, Profile: P{"mode": "scenario"}}, false); e != nil {
		t.Fatal(e)
	}
	if _, e = Commit(s, u, CommitRequest{DeleteRelationships: []Edit{{ID: s.Edges("ATK_1_1", "EXPLOITS", "")[0].ID}}}); e != nil {
		t.Fatal(e)
	}
	if s.Nodes[id].S("AttackTreeStatus") != "INVALIDATED" {
		t.Fatal("reconciliation failed")
	}
}

func TestExactPathsAndCapacity(t *testing.T) {
	s, u := fixture(t)
	l := s.Nodes["LOS_1_1"]
	link := func(a, b string) {
		s.Link(a, treeEdge, b, P{"LossHID": l.ID, "Lossuuid": l.UUID, "LogicOperator": "OR"})
	}
	link(l.ID, "ST_1_1")
	link("ST_1_1", "EL_1_1")
	parents := []string{"EL_1_1"}
	for layer := range 17 {
		next := []string{}
		for i := range 16 {
			id := schema.HID("Attack", "1", 100+layer*16+i)
			s.Add("Attack", id, nil, u)
			for _, p := range parents {
				link(p, id)
			}
			next = append(next, id)
		}
		parents = next
	}
	paths, e := Paths(s, l.ID, 1, 100, "", "", "")
	if e != nil {
		t.Fatal(e)
	}
	if paths["totalExact"] != "295147905179352825856" || paths["saturated"] != true || paths["truncated"] != true || len(paths["paths"].([]P)) != 100 {
		t.Fatal(paths["totalExact"])
	}
	link(parents[0], "ATK_1_1")
	if _, e = analyze(s, l, false); e == nil {
		t.Fatal("depth accepted")
	}
}

func TestControlsGoalsReports(t *testing.T) {
	s, u := fixture(t)
	q := ControlsRequest{SoIHID: sys}
	b, e := Generate(s, q)
	if e != nil || len(b.Controls) != 0 {
		t.Fatal(b, e)
	}
	q.ConfidentialityImpact = "LOW"
	q.SelectedApproaches = []string{"A1"}
	q.SelectedCSA = []string{"CSA-1"}
	q.UserAdded = []string{"AC-01"}
	b, e = Generate(s, q)
	if e != nil || len(b.Controls) == 0 {
		t.Fatal(e)
	}
	q.Baseline = b
	b.Controls[0].TailoredOut = true
	if _, e = ControlsCommit(s, u, q); e == nil {
		t.Fatal("no reason")
	}
	reason := "Independent compensating control"
	b.Controls[0].TailorReason = &reason
	if _, e = ControlsCommit(s, u, q); e != nil {
		t.Fatal(e)
	}
	if len(s.List("ControlsBaseline", sys)) != 1 {
		t.Fatal("missing baseline")
	}
	g, e := Goal(s, "G_1_1")
	if e != nil || g["validation"].(P)["valid"] != true {
		t.Fatal(g, e)
	}
	for _, format := range []string{"md", "txt", "html", "docx"} {
		data, _, e := Report(s, sys, "srtm", format, "")
		if e != nil || len(data) == 0 {
			t.Fatal(e)
		}
		if format == "docx" {
			z, e := zip.NewReader(bytes.NewReader(data), int64(len(data)))
			if e != nil || len(z.File) != 3 {
				t.Fatal(e)
			}
			for _, f := range z.File {
				rd, _ := f.Open()
				d := xml.NewDecoder(rd)
				for {
					_, e = d.Token()
					if e == io.EOF {
						break
					}
					if e != nil {
						t.Fatal(fmt.Errorf("%s: %w", f.Name, e))
					}
				}
				rd.Close()
			}
		}
	}
}

func TestSANDGateAndTailoring(t *testing.T) {
	s, u := fixture(t)
	l := s.Nodes["LOS_1_1"]
	if _, e := LossCommit(s, u, l.ID, LossRequest{StateGate: "SAND"}, true); e != nil {
		t.Fatal(e)
	}
	edges := s.Edges(l.ID, treeEdge, "ST_1_1")
	if len(edges) != 1 || store.Int(edges[0].Properties["SANDSequence"]) != 0 {
		t.Fatal("state order")
	}
	for _, tc := range []struct {
		key   string
		value any
	}{{"SANDSequence", 1}, {"TailoredOut", true}, {"CompleteBlock", true}, {"AllowedRV", true}, {"Lossuuid", "wrong"}} {
		old := edges[0].Properties[tc.key]
		edges[0].Properties[tc.key] = tc.value
		if _, e := analyze(s, l, true); e == nil {
			t.Fatal("accepted", tc.key)
		}
		edges[0].Properties[tc.key] = old
	}
	r := s.Edges("ST_1_1", treeEdge, "")[0]
	r.Properties["LogicOperator"] = "AND"
	if _, e := analyze(s, l, true); e == nil {
		t.Fatal("inconsistent gate")
	}
}

func TestLossWidthBounds(t *testing.T) {
	s, u := fixture(t)
	l := s.Nodes["LOS_1_1"]
	for i := 1; i <= 50; i++ {
		state := s.Add("State", schema.HID("State", "1", i+2), nil, u)
		s.Link(l.ID, treeEdge, state.ID, P{"LossHID": l.ID, "Lossuuid": l.UUID, "LogicOperator": "OR"})
		if i == 39 || i == 40 || i == 50 {
			tree, e := analyze(s, l, false)
			if i == 50 {
				if e == nil {
					t.Fatal("width 50 must fail")
				}
			} else if e != nil || tree.capacity["warning"] != (i == 40) {
				t.Fatal(i, e)
			}
		}
	}
}

func TestLossScenarioAndDerivedTerminal(t *testing.T) {
	s, u := fixture(t)
	l := s.Nodes["LOS_1_1"]
	q := LossRequest{Profile: P{"mode": "scenario", "scenarioBudget": 1}}
	q.CreateNodes = []Create{{TempID: "$da", Label: "DerivedAsset", Properties: P{"Name": "Access key", "MetricsJSON": P{"AttackCost": 42}}}}
	q.CreateRelationships = []Rel{{Source: "$da", Target: "CM_1_1", Type: "DERIVED_FROM"}}
	out, e := LossCommit(s, u, l.ID, q, true)
	if e != nil {
		t.Fatal(e)
	}
	metrics := out["metrics"].(P)
	if metrics["incomplete"] != true || number(metrics["root"].(P)["AttackCost"]) != 42 || len(s.List("Loss", sys)) != 1 {
		t.Fatal(metrics)
	}
}

func TestValidationDoesNotStageAndOrphans(t *testing.T) {
	s, u := fixture(t)
	count := len(s.Relationships)
	if e := ValidateRel(s, u, "sstpa.main", Rel{Source: "ST_1_1", Target: "ST_1_1", Type: "TRANSITIONS_TO"}); e != nil {
		t.Fatal(e)
	}
	if len(s.Relationships) != count {
		t.Fatal("validation persisted")
	}
	if _, e := Commit(s, u, CommitRequest{DeleteRelationships: []Edit{{ID: s.Edges(sys, "HAS_ELEMENT", "EL_1_1")[0].ID}}}); e == nil {
		t.Fatal("detached component")
	}
}

func TestControlProvenance(t *testing.T) {
	s, _ := fixture(t)
	b, e := Generate(s, ControlsRequest{SoIHID: sys, IntegrityImpact: "LOW", SelectedCSA: []string{"CSA-1"}, SelectedApproaches: []string{"A1"}, UserAdded: []string{"AC-01"}})
	if e != nil {
		t.Fatal(e)
	}
	for _, ctrl := range b.Controls {
		if ctrl.ControlID == "AC-01" && len(ctrl.Sources) != 4 {
			t.Fatal(ctrl.Sources)
		}
		for _, basis := range ctrl.SelectedBy {
			if basis.SecurityObjective == "Confidentiality" || basis.SecurityObjective == "Availability" {
				t.Fatal("high water mark applied")
			}
		}
	}
}
