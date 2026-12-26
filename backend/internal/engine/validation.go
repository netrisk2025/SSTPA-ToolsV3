package engine

import (
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/schema"
	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/store"
)

func jsonText(v any) string { b, _ := json.Marshal(v); return string(b) }
func checkEdge(s *State, r *Rel) (schema.Rule, error) {
	a, b := s.Nodes[r.Source], s.Nodes[r.Target]
	if r.Type == "REFERENCES" {
		b = s.Reference.Nodes[r.Target]
	}
	if a == nil || b == nil {
		return schema.Rule{}, ErrNotFound
	}
	rule, ok := schema.Match(a.Label, r.Type, b.Label)
	if !ok {
		return rule, fmt.Errorf("invalid endpoints %s -%s-> %s", a.Label, r.Type, b.Label)
	}
	if !rule.Cross && a.SoI != b.SoI {
		return rule, errors.New("cross-SoI relationship prohibited")
	}
	switch r.Type {
	case "TRANSITIONS_TO":
		if k := r.Properties["TransitionKind"]; k != nil && k != "FUNCTIONAL" {
			cm := s.Nodes[store.String(r.Properties["RequiredByCountermeasureHID"])]
			if cm == nil || cm.Label != "Countermeasure" || cm.SoI != a.SoI || cm.UUID != r.Properties["RequiredByCountermeasureUUID"] {
				return rule, errors.New("missing countermeasure traceability")
			}
		}
	case "PARENTS":
		if a.Label == "Component" && schema.Index(b.ID) != fmt.Sprintf("%s.%d", schema.Index(a.ID), schema.Sequence(a.ID)) {
			return rule, errors.New("invalid system parent")
		}
	case "SUBORDINATE_TO":
		if !(a.S("AttackLevel") == "PROCEDURE" && b.S("AttackLevel") == "TACTIC" || a.S("AttackLevel") == "TACTIC" && b.S("AttackLevel") == "STRATEGY") {
			return rule, errors.New("invalid attack hierarchy")
		}
	}
	return rule, nil
}

func ValidateRel(s *State, u *User, tool string, r Rel) error {
	snapshot, e := store.Copy(s)
	if e != nil {
		return e
	}
	c, e := begin(snapshot, u, tool, "")
	if e != nil {
		return e
	}
	if e = c.connect(r); e != nil {
		return e
	}
	if e = c.validate(); e != nil {
		return e
	}
	for id := range c.losses {
		if _, e = analyze(snapshot, snapshot.Nodes[id], false); e != nil {
			return e
		}
	}
	return nil
}

func (c *change) validate() error {
	incoming, outgoing := map[string]int{}, map[string]int{}
	seen := map[string]bool{}
	graphs := map[string][]*Rel{}
	for _, r := range c.Relationships {
		if current(r) {
			st := c.Nodes[store.String(r.Properties["TraceStateHID"])]
			a := c.Nodes[r.Source]
			if st == nil || st.Label != "State" || a == nil || st.SoI != a.SoI || a.Label == "State" && a != st {
				return errors.New("invalid trace state")
			}
		}
		if schema.Trace(r.Type) && !current(r) {
			continue
		}
		rule, e := checkEdge(c.State, r)
		if e != nil {
			return fmt.Errorf("%s: %w", r.Type, e)
		}
		key := r.Source + " " + r.Type + " " + r.Target
		switch r.Type {
		case "AT_RELATES_TO":
			key += store.String(r.Properties["LossHID"])
		case "HOLDS", "TRANSPORTS", "USES":
			key = r.Source + " trace " + r.Target + " " + store.String(r.Properties["TraceStateHID"])
		case "TRANSITIONS_TO", "FLOWS_TO_FUNCTION", "FLOWS_TO_INTERFACE", "CONNECTS", "EXTENDS":
			key += jsonText(r.Properties)
		}
		if seen[key] {
			return fmt.Errorf("duplicate %s", key)
		}
		seen[key] = true
		out := r.Source + r.Type
		in := r.Target + r.Type
		if r.Type == "HAS_LOSS" && rule.Source == "GsnSolution" {
			in += "Evidence"
		}
		outgoing[out]++
		incoming[in]++
		if rule.MaxOut > 0 && outgoing[out] > rule.MaxOut || rule.MaxIn > 0 && incoming[in] > rule.MaxIn {
			return fmt.Errorf("cardinality exceeded for %s", r.Type)
		}
		if rule.DAG {
			typ := r.Type
			if typ == "AT_RELATES_TO" {
				typ += store.String(r.Properties["LossHID"])
			}
			graphs[typ] = append(graphs[typ], r)
		}
	}
	for typ, edges := range graphs {
		if _, e := topological(edges); e != nil {
			return fmt.Errorf("%s: %w", typ, e)
		}
	}
	for _, n := range c.Nodes {
		if strings.TrimSpace(n.Name()) == "" {
			return fmt.Errorf("%s requires a name", n.ID)
		}
		if n.SoI != "" && c.Nodes[n.SoI] == nil {
			return fmt.Errorf("missing SoI %s", n.SoI)
		}
		if n.Label == "GsnGoal" && incoming[n.ID+"HAS_GOAL"] > 0 && incoming[n.ID+"SUPPORTED_BY"] > 0 {
			return errors.New("root goal cannot have incoming support")
		}
		if n.Label == "System" && incoming[n.ID+"PARENTS"]+incoming[n.ID+"HAS_SYSTEM"] != 1 {
			return errors.New("system must have one parent")
		}
		for _, rules := range schema.Rules {
			for _, rule := range rules {
				if rule.Source == n.Label && outgoing[n.ID+rule.Type] < rule.MinOut || rule.Target == n.Label && incoming[n.ID+rule.Type] < rule.MinIn {
					return fmt.Errorf("%s requires %s", n.ID, rule.Type)
				}
			}
		}
		if n.Label == "State" && store.Int(n.Properties["StateSequence"]) < 0 {
			return errors.New("negative StateSequence")
		}
		if n.Label == "Asset" {
			if n.S("AssetType") == "Derived" {
				p := c.Node(n.S("AssetParent"))
				if p == nil || p == n || p.Label != "Asset" || p.SoI != n.SoI {
					return errors.New("invalid AssetParent")
				}
			} else if n.S("AssetParent") != "" {
				return errors.New("only derived assets have parents")
			}
		}
		if n.Label == "Loss" {
			for _, group := range [][]string{{"MissionCritical", "SafetyCritical", "FlightCritical", "SecurityCritical"}, schema.Assurances} {
				count := 0
				for _, k := range group {
					if n.Properties[k] == true {
						count++
					}
				}
				if count != 1 {
					return errors.New("loss needs exactly one criticality and one assurance")
				}
			}
		}
		if n.S("MetricsJSON") != "" {
			var metrics map[string]float64
			if json.Unmarshal([]byte(n.S("MetricsJSON")), &metrics) != nil {
				return errors.New("metrics must be numeric")
			}
			old := c.before.Nodes[n.ID]
			if old.S("MetricsJSON") != n.S("MetricsJSON") && (n.Label == "Countermeasure" || outgoing[n.ID+"AT_RELATES_TO"] > 0) {
				return errors.New("only terminal attacks and assets accept metric values")
			}
		}
	}
	return nil
}

// Kahn's algorithm visits each edge once, including shared descendants.
func topological(edges []*Rel) ([]string, error) {
	degree := map[string]int{}
	adj := map[string][]string{}
	for _, r := range edges {
		degree[r.Source] += 0
		degree[r.Target]++
		adj[r.Source] = append(adj[r.Source], r.Target)
	}
	order := []string{}
	for id, d := range degree {
		if d == 0 {
			order = append(order, id)
		}
	}
	slices.Sort(order)
	for i := 0; i < len(order); i++ {
		for _, v := range adj[order[i]] {
			degree[v]--
			if degree[v] == 0 {
				order = append(order, v)
			}
		}
	}
	if len(order) != len(degree) {
		return nil, errors.New("cycle detected")
	}
	return order, nil
}

type actor struct {
	ActorID, ActorName, ActorType string
	InterfaceHIDs                 []string
}

func (c *change) usecase(n *Node) error {
	var actors []actor
	if e := json.Unmarshal([]byte(n.S("ActorList")), &actors); e != nil {
		return e
	}
	ok := len(actors) > 0
	for _, k := range strings.Fields("Name UCStatement Precondition Postcondition NormalFlow") {
		ok = ok && strings.TrimSpace(n.S(k)) != ""
	}
	involved := map[string]bool{}
	for _, typ := range []string{"INCLUDES", "INVOLVES"} {
		edges := c.Edges(n.ID, typ, "")
		ok = ok && len(edges) > 0
		for _, r := range edges {
			ok = ok && len(c.Edges(r.Target, "HAS_REQUIREMENT", "")) > 0
			if typ == "INVOLVES" {
				involved[r.Target] = true
			}
		}
	}
	ids := map[string]bool{}
	for _, a := range actors {
		if a.ActorID == "" || a.ActorName == "" || ids[a.ActorID] || !slices.Contains(strings.Fields("Human System ExternalSystem Device Organization"), a.ActorType) {
			return errors.New("invalid or duplicate actor")
		}
		ids[a.ActorID] = true
		ok = ok && len(a.InterfaceHIDs) > 0
		for _, id := range a.InterfaceHIDs {
			if !involved[id] {
				return fmt.Errorf("actor interface %s not involved", id)
			}
		}
	}
	n.Properties["IsComplete"] = ok
	return nil
}
