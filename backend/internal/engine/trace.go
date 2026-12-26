package engine

import (
	"errors"
	"fmt"
	"reflect"

	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/schema"
	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/store"
)

type Cell struct {
	EntityHID, EntityID, StateHID, TraceStateHID, AssetHID, Type, TraceType, TraceNote, Note string
	Clear                                                                                    bool
}
type TraceRequest struct {
	SoIHID, AssetHID string
	Cells, Changes   []Cell
	DryRun           bool
}

func current(r *Rel) bool { return schema.Trace(r.Type) && r.Properties["TraceStatus"] == "CURRENT" }
func inherited(s *State, n *Node) bool {
	if n.Label == "Connection" {
		return true
	}
	for _, r := range s.Relationships {
		if r.Source == n.ID && current(r) {
			return true
		}
	}
	return false
}

func (c *change) trace(a, b *Node, t, state, note string) error {
	st := c.node(state)
	if st == nil || st.Label != "State" || a == nil || b == nil || st.SoI != a.SoI || b.SoI != a.SoI || a.Label == "State" && a != st {
		return errors.New("invalid trace scope")
	}
	if _, ok := schema.Match(a.Label, "HOLDS", b.Label); !ok {
		return errors.New("invalid trace endpoints")
	}
	if t != "" && !schema.Trace(t) {
		return errors.New("invalid trace type")
	}
	version := 0
	for _, r := range c.Edges(a.ID, "", b.ID) {
		if !schema.Trace(r.Type) {
			continue
		}
		version = max(version, store.Int(r.Properties["TraceVersion"]))
		if current(r) && r.Properties["TraceStateHID"] == st.ID {
			r.Properties["TraceStatus"] = "SUPERSEDED"
		}
	}
	if t != "" {
		c.Link(a.ID, t, b.ID, P{"TraceStatus": "CURRENT", "TraceDate": store.Now(), "TraceVersion": version + 1, "TraceSessionID": c.result.CommitID, "TraceNote": note, "TraceStateHID": st.ID})
	}
	return nil
}

func Trace(s *State, u *User, q TraceRequest) (*Result, error) {
	c, e := begin(s, u, "sstpa.trace", q.SoIHID)
	if e != nil || u.Role == store.Admin {
		return nil, ErrForbidden
	}
	seen := map[[3]string]bool{}
	for _, cell := range append(q.Cells, q.Changes...) {
		a := s.Node(first(cell.EntityHID, cell.EntityID))
		b := s.Node(first(cell.AssetHID, q.AssetHID))
		t := first(cell.Type, cell.TraceType)
		state := first(cell.StateHID, cell.TraceStateHID)
		if a == nil || b == nil || q.SoIHID != "" && a.SoI != q.SoIHID {
			return nil, errors.New("invalid entity or asset")
		}
		k := [3]string{a.ID, b.ID, state}
		if seen[k] {
			return nil, errors.New("duplicate trace cell")
		}
		seen[k] = true
		if cell.Clear || t == "NONE" {
			t = ""
		}
		if e = c.trace(a, b, t, state, first(cell.TraceNote, cell.Note)); e != nil {
			return nil, e
		}
	}
	return c.finish()
}

func first(a, b string) string {
	if a != "" {
		return a
	}
	return b
}

func union(n *Node, contributors map[string]*Node) {
	for _, k := range schema.Criticalities {
		var level any
		flag := false
		for _, a := range contributors {
			flag = flag || a.Properties[k+"Critical"] == true
			if x := a.Properties[k+"Level"]; x != nil && (level == nil || store.Int(x) > store.Int(level)) {
				level = x
			}
		}
		n.Properties[k+"Level"] = level
		n.Properties[k+"Critical"] = flag
	}
	for _, k := range schema.Assurances {
		b := false
		for _, a := range contributors {
			b = b || a.Properties[k] == true
		}
		n.Properties[k] = b
	}
}

func provenance(g store.Graph) map[string]map[string]*Node {
	byEntity := map[string]map[string]*Node{}
	for _, r := range g.Relationships {
		if current(r) && g.Nodes[r.Target] != nil && g.Nodes[r.Source] != nil && g.Nodes[r.Source].Label != "State" {
			if byEntity[r.Source] == nil {
				byEntity[r.Source] = map[string]*Node{}
			}
			byEntity[r.Source][r.Target] = g.Nodes[r.Target]
		}
	}
	return byEntity
}

func (c *change) derive() error {
	old, active := provenance(c.before), provenance(c.Graph)
	count := 0
	created := 0
	orphaned := 0
	for _, n := range c.List("", "") {
		if len(active[n.ID])+len(old[n.ID]) == 0 {
			continue
		}
		union(n, active[n.ID])
		count++
		for id, a := range active[n.ID] {
			if reflect.DeepEqual(old[n.ID][id], a) && c.before.Nodes[n.ID].Name() == n.Name() && !c.touchedTrace(n.ID, id) {
				continue
			}
			for _, key := range schema.Assurances {
				if a.Properties[key] != true {
					continue
				}
				statement := fmt.Sprintf("%s SHALL protect the %s of %s.", n.Name(), first(schema.AssuranceLabels[key], key), a.Name())
				found := false
				for _, r := range c.Edges(n.ID, "HAS_REQUIREMENT", "") {
					if c.Nodes[r.Target].S("RStatement") == statement {
						found = true
						c.Protection[r.Target] = [3]string{n.ID, id, key}
						break
					}
				}
				if found {
					continue
				}
				purpose := c.First(n.SoI, "REALIZES")
				if purpose == nil {
					return errors.New("missing active purpose")
				}
				req := c.add("Requirement", schema.Index(n.ID), P{"Name": "Protect " + a.Name() + " " + key, "VMethod": "Inspection", "RStatement": statement})
				c.Link(n.ID, "HAS_REQUIREMENT", req.ID, nil)
				c.Link(purpose.ID, "HAS_REQUIREMENT", req.ID, nil)
				c.Protection[req.ID] = [3]string{n.ID, id, key}
				created++
			}
		}
	}
	for _, n := range c.List("Connection", "") {
		sources := map[string]*Node{}
		for _, r := range c.Edges("", "PARTICIPATES_IN", n.ID) {
			if len(active[r.Source]) > 0 {
				sources[r.Source] = c.Nodes[r.Source]
			}
		}
		union(n, sources)
	}
	for _, n := range c.List("Requirement", "") {
		allocated := false
		for _, r := range c.Edges("", "HAS_REQUIREMENT", n.ID) {
			if c.Nodes[r.Source].Label != "Purpose" {
				allocated = true
			}
		}
		orphan := len(c.Edges("", "PARENTS", n.ID)) == 0 || !allocated
		if k, ok := c.Protection[n.ID]; ok {
			a := active[k[0]][k[1]]
			orphan = a == nil || a.Properties[k[2]] != true || len(c.Edges(k[0], "HAS_REQUIREMENT", n.ID)) == 0
			if orphan && n.Properties["Orphan"] == false {
				orphaned++
			}
		}
		n.Properties["Orphan"] = orphan
		n.Properties["Barren"] = !allocated || len(c.Edges(n.ID, "PARENTS", "")) == 0
	}
	for _, n := range c.List("UseCase", "") {
		if e := c.usecase(n); e != nil {
			return e
		}
	}
	c.result.Derived["requirementsCreated"] = created
	c.result.Derived["requirementsOrphaned"] = orphaned
	c.result.Derived["entitiesRecomputed"] = count
	return nil
}

func Matrix(s *State, soi, asset string) P {
	states, entities, cells := s.List("State", soi), []*Node{}, []*Rel{}
	for _, label := range []string{"SystemFunction", "Component", "Interface"} {
		entities = append(entities, s.List(label, soi)...)
	}
	status := "EMPTY"
	for _, r := range s.Edges("", "", asset) {
		if schema.Trace(r.Type) {
			cells = append(cells, r)
			if current(r) {
				status = "CURRENT"
			}
		}
	}
	return P{"asset": s.Node(asset), "states": states, "entities": entities, "cells": cells, "status": status, "readiness": len(states) > 0 && len(entities) > 0 && s.Node(asset) != nil}
}

func Criticality(s *State, soi string) []P {
	m := provenance(s.Graph)
	out := []P{}
	for _, n := range s.List("", soi) {
		if n.Label == "Component" || n.Label == "Interface" || n.Label == "SystemFunction" || n.Label == "Connection" {
			sources := m[n.ID]
			if n.Label == "Connection" {
				sources = map[string]*Node{}
				for _, r := range s.Edges("", "PARTICIPATES_IN", n.ID) {
					for k, v := range m[r.Source] {
						sources[k] = v
					}
				}
			}
			out = append(out, P{"entity": n, "assets": sources})
		}
	}
	return out
}

func (c *change) touchedTrace(entity, asset string) bool {
	for _, r := range c.Edges(entity, "", asset) {
		if current(r) && r.Properties["TraceSessionID"] == c.result.CommitID {
			return true
		}
	}
	return false
}
