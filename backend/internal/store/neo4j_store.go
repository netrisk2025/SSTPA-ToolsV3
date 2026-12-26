package store

import (
	"context"
	"encoding/json"
	"fmt"
	"maps"
	"reflect"
	"strings"

	"github.com/neo4j/neo4j-go-driver/v5/neo4j"
)

// Neo4jStore locks the project revision before loading the graph. Only changed
// records are written. A transaction callback is never replayed on driver retry.
type Neo4jStore struct {
	driver  neo4j.DriverWithContext
	version string
}

func (n *Neo4jStore) Driver() string                  { return "neo4j" }
func (n *Neo4jStore) Version() string                 { return n.version }
func (n *Neo4jStore) Close(ctx context.Context) error { return n.driver.Close(ctx) }

type transaction = neo4j.ExplicitTransaction

func query(ctx context.Context, tx transaction, q string, p Props) ([]*neo4j.Record, error) {
	r, err := tx.Run(ctx, "CYPHER 25 "+q, p)
	if err != nil {
		return nil, err
	}
	return r.Collect(ctx)
}

func (n *Neo4jStore) do(ctx context.Context, fn func(transaction) error) error {
	s := n.driver.NewSession(ctx, neo4j.SessionConfig{})
	defer s.Close(ctx)
	tx, err := s.BeginTransaction(ctx)
	if err != nil {
		return err
	}
	defer tx.Close(ctx)
	if err = fn(tx); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func NewNeo4jStore(ctx context.Context, uri, user, password string, seed *State) (*Neo4jStore, error) {
	d, err := neo4j.NewDriverWithContext(uri, neo4j.BasicAuth(user, password, ""))
	if err != nil {
		return nil, err
	}
	n := &Neo4jStore{driver: d}
	err = n.do(ctx, func(tx transaction) error {
		for _, v := range []string{"HID", "uuid", "Name", "TypeName"} {
			if _, e := query(ctx, tx, fmt.Sprintf("CREATE INDEX node_%s_index IF NOT EXISTS FOR (n:Core) ON (n.%s)", strings.ToLower(strings.ReplaceAll(v, "TypeName", "Type")), v), nil); e != nil {
				return e
			}
		}
		_, e := query(ctx, tx, "CREATE CONSTRAINT sstpa_key IF NOT EXISTS FOR (n:SSTPARecord) REQUIRE n._key IS UNIQUE", nil)
		return e
	})
	if err == nil {
		err = n.do(ctx, func(tx transaction) error {
			rows, e := query(ctx, tx, "CALL dbms.components() YIELD versions RETURN versions[0] LIMIT 1", nil)
			if e != nil {
				return e
			}
			if len(rows) > 0 {
				n.version = String(rows[0].Values[0])
			}
			rows, e = query(ctx, tx, "MERGE (m:SSTPARecord:ProjectRevision {_key:'revision'}) SET m.locked = true RETURN m.data", nil)
			if e != nil {
				return e
			}
			if rows[0].Values[0] != nil {
				return nil
			}
			return persist(ctx, tx, Empty(), seed, true)
		})
	}
	if err != nil {
		d.Close(ctx)
		return nil, err
	}
	return n, nil
}

func (n *Neo4jStore) Snapshot(ctx context.Context) (s *State, err error) {
	err = n.do(ctx, func(tx transaction) error { var e error; s, e = load(ctx, tx); return e })
	return
}

func (n *Neo4jStore) RunTx(ctx context.Context, fn func(*State) error) error {
	return n.do(ctx, func(tx transaction) error {
		before, e := load(ctx, tx)
		if e != nil {
			return e
		}
		s, e := Copy(before)
		if e != nil {
			return e
		}
		if e = fn(s); e != nil {
			return e
		}
		if !reflect.DeepEqual(before.Reference, s.Reference) {
			return ErrReadOnly
		}
		s.Revision = before.Revision + 1
		return persist(ctx, tx, before, s, false)
	})
}

func load(ctx context.Context, tx transaction) (*State, error) {
	rows, e := query(ctx, tx, "MATCH (m:ProjectRevision {_key:'revision'}) SET m.locked=true RETURN m.data", nil)
	if e != nil {
		return nil, e
	}
	if len(rows) != 1 {
		return nil, fmt.Errorf("missing project metadata")
	}
	s := Empty()
	if e = json.Unmarshal([]byte(String(rows[0].Values[0])), s); e != nil {
		return nil, e
	}
	rows, e = query(ctx, tx, "MATCH (n:Core:SSTPARecord) RETURN n._record", nil)
	if e != nil {
		return nil, e
	}
	for _, row := range rows {
		var v Node
		if e = json.Unmarshal([]byte(String(row.Values[0])), &v); e != nil {
			return nil, e
		}
		s.Nodes[v.ID] = &v
	}
	rows, e = query(ctx, tx, "MATCH (:Core:SSTPARecord)-[r]->() WHERE r._record IS NOT NULL RETURN r._record", nil)
	if e != nil {
		return nil, e
	}
	for _, row := range rows {
		var v Relationship
		if e = json.Unmarshal([]byte(String(row.Values[0])), &v); e != nil {
			return nil, e
		}
		s.Relationships[v.ID] = &v
	}
	return s, nil
}

func persist(ctx context.Context, tx transaction, old, s *State, initial bool) error {
	exec := func(q string, p Props) error { _, e := query(ctx, tx, q, p); return e }
	meta := *s
	meta.Graph = NewGraph()
	var removed, unlinked []string
	for id := range old.Nodes {
		if s.Nodes[id] == nil {
			removed = append(removed, id)
		}
	}
	for id, r := range old.Relationships {
		if !reflect.DeepEqual(s.Relationships[id], r) {
			unlinked = append(unlinked, id)
		}
	}
	if len(unlinked) > 0 {
		if e := exec("MATCH (:Core:SSTPARecord)-[r]->() WHERE r._id IN $ids DELETE r", Props{"ids": unlinked}); e != nil {
			return e
		}
	}
	if len(removed) > 0 {
		if e := exec("UNWIND $ids AS id MATCH (n:Core:SSTPARecord {_key:id}) DETACH DELETE n", Props{"ids": removed}); e != nil {
			return e
		}
	}
	nodes, edges := []Props{}, []Props{}
	collect := func(g Graph, partition string) error {
		for id, v := range g.Nodes {
			if reflect.DeepEqual(old.Nodes[id], v) {
				continue
			}
			b, e := json.Marshal(v)
			if e != nil {
				return e
			}
			p := maps.Clone(v.Properties)
			for k, x := range p {
				switch x.(type) {
				case map[string]any, []any:
					raw, _ := json.Marshal(x)
					p[k] = string(raw)
				}
			}
			p["_record"] = string(b)
			p["_key"] = id
			nodes = append(nodes, Props{"id": id, "labels": []string{partition, v.Label}, "p": p})
		}
		for id, r := range g.Relationships {
			if g.Nodes[r.Source] == nil || g.Nodes[r.Target] == nil && s.Reference.Nodes[r.Target] == nil {
				meta.Relationships[id] = r
				continue
			}
			if reflect.DeepEqual(old.Relationships[id], r) {
				continue
			}
			b, e := json.Marshal(r)
			if e != nil {
				return e
			}
			p := maps.Clone(r.Properties)
			if p == nil {
				p = Props{}
			}
			p["_record"] = string(b)
			p["_id"] = id
			edges = append(edges, Props{"src": r.Source, "dst": r.Target, "type": r.Type, "p": p})
		}
		return nil
	}
	if initial {
		if e := collect(s.Reference, "Reference"); e != nil {
			return e
		}
	}
	if e := collect(s.Graph, "Core"); e != nil {
		return e
	}
	if e := exec("UNWIND $rows AS row MERGE (n:SSTPARecord {_key:row.id}) SET n = row.p, n:$(row.labels)", Props{"rows": nodes}); e != nil {
		return e
	}
	if e := exec("UNWIND $rows AS row MATCH (a:SSTPARecord {_key:row.src}), (b:SSTPARecord {_key:row.dst}) CREATE (a)-[r:$(row.type)]->(b) SET r = row.p", Props{"rows": edges}); e != nil {
		return e
	}
	if e := persistPartitions(ctx, tx, old, s, initial); e != nil {
		return e
	}
	b, e := json.Marshal(meta)
	if e != nil {
		return e
	}
	return exec("MATCH (m:ProjectRevision {_key:'revision'}) SET m.data=$data, m.revision=$rev", Props{"data": string(b), "rev": s.Revision})
}
