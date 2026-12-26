package engine

import (
	"encoding/json"
	"maps"
	"slices"

	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/store"
)

type recorded struct{ Kind, Name, State, Entity, Target, Relation, Value string }
type treeSnapshot struct {
	At              string              `json:"snapshotAt"`
	Environment     string              `json:"environmentHID"`
	EnvironmentName string              `json:"environmentName"`
	Metrics         string              `json:"metricDefinitionsJSON"`
	Entries         map[string]recorded `json:"entries"`
	States          []P                 `json:"states"`
	Attacks         []P                 `json:"attacks"`
	Countermeasures []P                 `json:"countermeasures"`
}

func snapshot(s *State, l *Node) treeSnapshot {
	d := treeSnapshot{At: store.Now(), Entries: map[string]recorded{}, Metrics: l.S("MetricDefinitionsJSON"), States: []P{}, Attacks: []P{}, Countermeasures: []P{}}
	env := s.First(l.ID, "HAS_ENVIRONMENT")
	if env != nil {
		d.Environment = env.ID
		d.EnvironmentName = env.Name()
	}
	a := lossAsset(s, l)
	if a == nil {
		return d
	}
	for _, st := range s.List("State", l.SoI) {
		valid := env != nil && len(s.Edges(st.ID, "VALID_IN", env.ID)) > 0
		if valid {
			d.Entries["state/"+st.ID] = recorded{Kind: "State", Entity: st.ID, Name: st.Name()}
		}
		traces := []P{}
		for _, r := range s.Edges("", "", a.ID) {
			if !current(r) || r.Properties["TraceStateHID"] != st.ID {
				continue
			}
			n := s.Nodes[r.Source]
			if n == nil || n.Label == "State" {
				continue
			}
			d.Entries["trace/"+st.ID+"/"+n.ID] = recorded{Kind: "Trace", Name: n.Name(), State: st.ID, Entity: n.ID, Relation: r.ID}
			traces = append(traces, P{"entityHID": n.ID, "entityName": n.Name(), "entityType": n.Label, "traceRelType": r.Type, "traceStatus": "CURRENT"})
		}
		d.States = append(d.States, P{"stateHID": st.ID, "stateName": st.Name(), "stateSequence": st.Properties["StateSequence"], "validInEnvironment": valid, "traceEntities": traces})
	}
	for _, n := range s.List("", l.SoI) {
		switch n.Label {
		case "Attack", "Countermeasure":
			typ := "EXPLOITS"
			if n.Label == "Countermeasure" {
				typ = "BLOCKS"
			}
			d.Entries[n.ID] = recorded{Kind: n.Label, Entity: n.ID, Name: n.Name()}
			targets := []string{}
			for _, r := range s.Edges(n.ID, typ, "") {
				targets = append(targets, r.Target)
				d.Entries[n.ID+"/"+r.Target] = recorded{Kind: typ, Entity: n.ID, Target: r.Target}
			}
			if n.Label == "Attack" {
				d.Attacks = append(d.Attacks, P{"attackHID": n.ID, "attackName": n.Name(), "exploitsHIDs": targets, "metricsSnapshot": n.Properties["MetricsJSON"]})
			} else {
				d.Countermeasures = append(d.Countermeasures, P{"countermeasureHID": n.ID, "countermeasureName": n.Name(), "blocksAttackHIDs": targets, "metricsSnapshot": n.Properties["MetricsJSON"]})
			}
		case "DerivedAsset":
			d.Entries[n.ID] = recorded{Kind: n.Label, Entity: n.ID, Name: n.Name()}
		}
	}
	return d
}

func (c *change) reconcile(l *Node) []P {
	data := treeData(l)
	var prev treeSnapshot
	if json.Unmarshal([]byte(jsonText(data["validationSnapshot"])), &prev) != nil || prev.Entries == nil {
		return []P{}
	}
	live := snapshot(c.State, l)
	findings := []P{}
	invalid := false
	add := func(t, sev, id string) {
		findings = append(findings, P{"findingType": t, "severity": sev, "affectedHID": id, "description": t + " " + id, "detectedAt": live.At})
		invalid = invalid || sev == "ERROR"
	}
	if live.Environment != prev.Environment || live.EnvironmentName != prev.EnvironmentName {
		add("ENVIRONMENT_CHANGED", "WARNING", live.Environment)
	}
	if live.Metrics != prev.Metrics {
		add("METRIC_DEFINITION_CHANGED", "WARNING", l.ID)
	}
	for _, key := range slices.Sorted(maps.Keys(prev.Entries)) {
		old := prev.Entries[key]
		n, ok := live.Entries[key]
		if ok {
			if n.Name != old.Name {
				add("ENTITY_RENAMED", "WARNING", n.Entity)
			}
			if n.Kind == "Trace" && n.Relation != old.Relation {
				add("TRACE_SUPERSEDED", "WARNING", n.Entity)
			}
			continue
		}
		switch old.Kind {
		case "State":
			add("STATE_VALID_IN_REMOVED", "WARNING", old.Entity)
		case "Trace":
			if c.Nodes[old.Entity] == nil {
				add("ENTITY_REMOVED", "ERROR", old.Entity)
			} else {
				add("TRACE_INVALIDATED", "ERROR", old.Entity)
			}
		case "Attack":
			add("ATTACK_REMOVED", "ERROR", old.Entity)
		case "Countermeasure":
			add("COUNTERMEASURE_REMOVED", "ERROR", old.Entity)
		case "DerivedAsset":
			add("DERIVED_ASSET_REMOVED", "ERROR", old.Entity)
		case "EXPLOITS":
			add("ATTACK_EXPLOITS_BROKEN", "ERROR", old.Entity)
		case "BLOCKS":
			add("COUNTERMEASURE_BLOCKS_BROKEN", "ERROR", old.Entity)
		}
	}
	for _, key := range slices.Sorted(maps.Keys(live.Entries)) {
		n := live.Entries[key]
		if _, ok := prev.Entries[key]; ok {
			continue
		}
		if n.Kind == "Attack" {
			add("NEW_ATTACK", "INFO", n.Entity)
		} else if n.Kind == "Trace" {
			add("NEW_TRACE_ENTITY", "INFO", n.Entity)
		}
	}
	if invalid {
		if l.S("AttackTreeStatus") != "INVALIDATED" {
			c.result.Derived["lossesInvalidated"] = append(c.result.Derived["lossesInvalidated"].([]string), l.ID)
		}
		l.Properties["AttackTreeStatus"] = "INVALIDATED"
		l.Properties["TreeIsValid"] = false
	}
	if len(findings) > 0 || jsonText(data["validationFindings"]) != "[]" {
		data["validationFindings"] = findings
		l.Properties["AttackTreeJSON"] = jsonText(data)
	}
	return findings
}

func ValidateLoss(s *State, u *User, id string) (P, error) {
	l := s.Node(id)
	if l == nil || l.Label != "Loss" {
		return nil, ErrNotFound
	}
	c, e := begin(s, u, "sstpa.loss", l.SoI)
	if e != nil || u.Role == store.Admin {
		return nil, ErrForbidden
	}
	findings := c.reconcile(l)
	if e = c.notify(); e != nil {
		return nil, e
	}
	return P{"findings": findings, "status": l.S("AttackTreeStatus"), "loss": l}, nil
}
