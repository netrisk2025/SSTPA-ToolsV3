package engine

import (
	"fmt"
	"strings"

	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/schema"
)

func Goal(s *State, id string) (P, error) {
	root := s.Node(id)
	if root == nil || root.Label != "GsnGoal" {
		return nil, ErrNotFound
	}
	findings, nodes, edges, evidence := []P{}, []*Node{}, []*Rel{}, []*Node{}
	add := func(n *Node, msg string) {
		findings = append(findings, P{"hid": n.ID, "severity": "ERROR", "message": msg})
	}
	if len(s.Edges("", "SUPPORTED_BY", root.ID)) != 0 {
		add(root, "Root has incoming support")
	}
	queue := []*Node{root}
	seen, ids := map[string]bool{}, map[string]bool{}
	support := []*Rel{}
	for len(queue) > 0 {
		n := queue[0]
		queue = queue[1:]
		if seen[n.ID] {
			continue
		}
		seen[n.ID] = true
		nodes = append(nodes, n)
		key := strings.TrimPrefix(n.Label, "Gsn") + "ID"
		if val := n.Properties[key]; val != nil {
			id := fmt.Sprint(key, val)
			if ids[id] {
				add(n, "Duplicate GSN identifier")
			}
			ids[id] = true
		}
		developed, ev := false, false
		links := map[string]bool{}
		for _, r := range s.Edges(n.ID, "", "") {
			b := s.Nodes[r.Target]
			if b == nil {
				add(n, "Missing target")
				continue
			}
			if _, ok := schema.Match(n.Label, r.Type, b.Label); !ok || n.SoI != b.SoI {
				add(n, "Invalid "+r.Type+" endpoint")
				continue
			}
			if links[r.Type+b.ID] {
				add(n, "Duplicate link")
			}
			links[r.Type+b.ID] = true
			edges = append(edges, r)
			switch r.Type {
			case "SUPPORTED_BY":
				developed = true
				support = append(support, r)
				queue = append(queue, b)
			case "IN_CONTEXT_OF":
				queue = append(queue, b)
			case "HAS_LOSS", "HAS_VERIFICATION", "HAS_VALIDATION":
				evidence = append(evidence, b)
				ev = true
			}
		}
		if (n.Label == "GsnGoal" || n.Label == "GsnStrategy") && !developed {
			add(n, "Undeveloped claim")
		}
		if n.Label == "GsnSolution" && !ev {
			add(n, "Solution requires evidence")
		}
	}
	if _, e := topological(support); e != nil {
		add(root, "Support cycle")
	}
	return P{"rootGoal": root, "nodes": nodes, "edges": edges, "evidence": evidence, "goalStructure": root.Properties["GoalStructure"], "validation": P{"valid": len(findings) == 0, "findings": findings}}, nil
}

func Goals(s *State, soi string) []P {
	rows := []P{}
	for _, n := range s.List("GsnGoal", soi) {
		if len(s.Edges("", "SUPPORTED_BY", n.ID)) != 0 {
			continue
		}
		g, _ := Goal(s, n.ID)
		r := P{"rootGoal": n, "validation": g["validation"]}
		for _, edge := range s.Edges("", "HAS_GOAL", n.ID) {
			r["asset"] = s.Nodes[edge.Source]
			r["loss"] = s.First(edge.Source, "HAS_LOSS")
		}
		rows = append(rows, r)
	}
	return rows
}
