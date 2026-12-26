package store

import (
	"errors"
	"os"
	"path/filepath"
	"sync"
	"testing"
)

func TestTransactions(t *testing.T) {
	ctx := t.Context()
	s := Empty()
	s.Reference.Nodes["f:x"] = &Node{ID: "f:x", Properties: Props{"_ReadOnly": true}}
	db := NewMemoryStore(s)
	var wg sync.WaitGroup
	for range 32 {
		wg.Go(func() {
			if e := db.RunTx(ctx, func(s *State) error { s.Counters["n"]++; return nil }); e != nil {
				t.Error(e)
			}
		})
	}
	wg.Wait()
	if e := db.RunTx(ctx, func(s *State) error { s.Counters["n"] = 100; return errors.New("abort") }); e == nil {
		t.Fatal("expected error")
	}
	if e := db.RunTx(ctx, func(s *State) error { delete(s.Reference.Nodes, "f:x"); return nil }); !errors.Is(e, ErrReadOnly) {
		t.Fatal(e)
	}
	snap, _ := db.Snapshot(ctx)
	if snap.Counters["n"] != 32 || snap.Revision != 32 || snap.Reference.Nodes["f:x"] == nil {
		t.Fatal(snap)
	}
	snap.Counters["n"]++
	snap2, _ := db.Snapshot(ctx)
	if snap2.Counters["n"] != 32 {
		t.Fatal("snapshot escaped")
	}
}

func TestSeedFiles(t *testing.T) {
	dir := t.TempDir()
	write := func(name, data string) string {
		p := filepath.Join(dir, name)
		if e := os.WriteFile(p, []byte(data), 0600); e != nil {
			t.Fatal(e)
		}
		return p
	}
	o := SeedOptions{ReferencePath: write("refs.json", `{"nodes":[{"id":"ATT&CK:T1","label":"AK_Technique","properties":{"Name":"Example"}}]}`), FireSatPath: write("core.json", `{"nodes":[{"id":"ATK_1_1","label":"Attack","properties":{"Name":"A"}}],"relationships":[{"sourceId":"ATK_1_1","targetId":"ATT&CK:T1","type":"REFERENCES"}]}`)}
	s, e := Seed(o)
	if e != nil {
		t.Fatal(e)
	}
	if s.Reference.Nodes["ATT&CK:T1"].Properties["_ReadOnly"] != true || len(s.Relationships) != 1 || len(s.Users) != 0 {
		t.Fatal("seed")
	}
	s.Nodes["ATK_1_1"].Properties["Name"] = "edited"
	s.Nodes["other"] = &Node{ID: "other"}
	if e = s.ResetExample(); e != nil || s.Nodes["ATK_1_1"].Name() != "A" || s.Nodes["other"] == nil {
		t.Fatal("reset", e)
	}
}

func TestSeedFallback(t *testing.T) {
	s, e := Seed(SeedOptions{DevUsers: true})
	if e != nil {
		t.Fatal(e)
	}
	if len(s.Nodes) < 200 || len(s.List("System", "")) < 5 || !s.Authenticate("engineer", "engineer") || s.Authenticate("engineer", "bad") {
		t.Fatal("fallback")
	}
	for fw := range Licenses {
		if s.Reference.Nodes[fw+":root"] == nil {
			t.Fatal(fw)
		}
	}
}

// SSTPA_TEST_NEO4J_URI must address a disposable, empty test database.
func TestNeo4jTransactions(t *testing.T) {
	uri := os.Getenv("SSTPA_TEST_NEO4J_URI")
	if uri == "" {
		t.Skip("set SSTPA_TEST_NEO4J_URI to run against disposable Neo4j")
	}
	ctx := t.Context()
	seed, e := Seed(SeedOptions{DevUsers: true})
	if e != nil {
		t.Fatal(e)
	}
	db, e := NewNeo4jStore(ctx, uri, "neo4j", os.Getenv("SSTPA_TEST_NEO4J_PASSWORD"), seed)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close(ctx)
	original, e := db.Snapshot(ctx)
	if e != nil {
		t.Fatal(e)
	}
	if len(original.Nodes) != len(seed.Nodes) || len(original.Relationships) != len(seed.Relationships) {
		t.Fatal("missing graph records")
	}
	nonce := ID()
	if e = db.RunTx(ctx, func(s *State) error {
		s.Nodes["EL_1_1"].Properties["Name"] = nonce
		return s.Send(&Message{Sender: Tools, Recipient: "engineer", Subject: nonce, Type: "SYSTEM"})
	}); e != nil {
		t.Fatal(e)
	}
	abort := errors.New("abort")
	if e = db.RunTx(ctx, func(s *State) error { s.Nodes["EL_1_1"].Properties["Name"] = "rollback"; return abort }); !errors.Is(e, abort) {
		t.Fatal(e)
	}
	snap, e := db.Snapshot(ctx)
	if e != nil {
		t.Fatal(e)
	}
	if snap.Nodes["EL_1_1"].Name() != nonce || len(snap.Messages) != len(original.Messages)+1 || snap.Revision != original.Revision+1 {
		t.Fatal("invalid ACID snapshot")
	}
}
