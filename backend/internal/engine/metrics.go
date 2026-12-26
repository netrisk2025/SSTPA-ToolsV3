package engine

import (
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"math"
	"slices"
	"strings"

	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/store"
)

type definition struct {
	MetricName, MetricDirection, ANDFormula, ORFormula, SANDFormula, ThresholdDirection string
	LeafDefault                                                                         float64
	AcceptanceThreshold                                                                 *float64
}

func number(x any) float64 {
	v, ok := x.(float64)
	if !ok {
		return float64(store.Int(x))
	}
	return v
}

func (t *tree) leaf(id string) P {
	m := P{}
	n := t.nodes[id]
	if n.Label != "Attack" && n.Label != "Asset" && n.Label != "DerivedAsset" {
		return m
	}
	var defs []definition
	_ = json.Unmarshal([]byte(t.root.S("MetricDefinitionsJSON")), &defs)
	_ = json.Unmarshal([]byte(n.S("MetricsJSON")), &m)
	if m == nil {
		m = P{}
	}
	for i, d := range defs {
		if m[d.MetricName] == nil {
			m[d.MetricName] = d.LeafDefault
		}
		m[fmt.Sprintf("metric%d", i)] = m[d.MetricName]
	}
	return m
}

func reduce(d definition, gate string, x, y float64) float64 {
	f := d.ANDFormula
	if gate == "OR" {
		f = d.ORFormula
	} else if gate == "SAND" {
		f = d.SANDFormula
	}
	switch f {
	case "MIN":
		return min(x, y)
	case "MAX":
		return max(x, y)
	case "PRODUCT":
		return x * y
	}
	return x + y
}

type scenario struct {
	Values        P        `json:"values"`
	Leaves        []string `json:"leaves"`
	ActorUtility  float64  `json:"actorUtility"`
	VictimUtility float64  `json:"victimUtility"`
}

func (t *tree) rollup() error {
	var defs []definition
	profile := P{}
	if raw := t.root.S("MetricDefinitionsJSON"); raw != "" {
		if e := json.Unmarshal([]byte(raw), &defs); e != nil {
			return e
		}
	}
	if raw := t.root.S("AnalysisProfileJSON"); raw != "" {
		if e := json.Unmarshal([]byte(raw), &profile); e != nil {
			return e
		}
	}
	seen := map[string]bool{}
	for _, d := range defs {
		if d.MetricName == "" || seen[d.MetricName] || d.MetricDirection != "MINIMIZE" && d.MetricDirection != "MAXIMIZE" {
			return errors.New("invalid metric definition")
		}
		seen[d.MetricName] = true
		for _, f := range []string{d.ANDFormula, d.ORFormula, d.SANDFormula} {
			if !slices.Contains([]string{"MIN", "MAX", "PRODUCT", "SUM"}, f) {
				return errors.New("invalid metric formula")
			}
		}
		if d.AcceptanceThreshold != nil && d.ThresholdDirection != "ABOVE" && d.ThresholdDirection != "BELOW" {
			return errors.New("invalid threshold direction")
		}
	}
	mode := strings.ToLower(first(store.String(profile["mode"]), "scalar"))
	if mode != "scalar" && mode != "scenario" {
		return errors.New("invalid profile mode")
	}
	budget := store.Int(profile["scenarioBudget"])
	if budget == 0 {
		budget = 1000
	}
	if budget < 1 || budget > 10000 {
		return errors.New("invalid scenario budget")
	}
	truncated := false
	values := map[string]P{}
	vectors := map[string][]scenario{}
	warnings := []string{}
	for i := len(t.order) - 1; i >= 0; i-- {
		id := t.order[i]
		n := t.nodes[id]
		edges := t.children[id]
		if n.S("MetricsJSON") != "" && (len(edges) > 0 || n.Label == "Countermeasure") {
			warnings = append(warnings, id+" legacy non-leaf metric inputs ignored")
		}
		if len(edges) == 0 {
			values[id] = t.leaf(id)
			if mode == "scenario" && len(values[id]) > 0 {
				vectors[id] = []scenario{{Values: values[id], Leaves: []string{id}}}
			}
			continue
		}
		v := P{}
		values[id] = v
		for _, r := range edges {
			if r.Properties["CompleteBlock"] == true {
				continue
			}
			op := store.String(r.Properties["LogicOperator"])
			child := values[r.Target]
			if len(child) == 0 {
				continue
			}
			for _, d := range defs {
				k := d.MetricName
				y := number(child[k])
				if v[k] != nil {
					y = reduce(d, op, number(v[k]), y)
				}
				if math.IsInf(y, 0) || math.IsNaN(y) {
					return errors.New("metric overflow")
				}
				v[k] = y
			}
			if mode != "scenario" {
				continue
			}
			existing, next := vectors[id], vectors[r.Target]
			if op == "OR" || len(existing) == 0 {
				combined := append(existing, next...)
				if len(combined) > budget {
					truncated = true
					combined = combined[:budget]
				}
				vectors[id] = combined
				continue
			}
			combined := []scenario{}
		outer:
			for _, a := range existing {
				for _, b := range next {
					if len(combined) >= budget {
						truncated = true
						break outer
					}
					merged := scenario{Values: maps.Clone(a.Values), Leaves: slices.Clone(a.Leaves)}
					for _, leaf := range b.Leaves {
						if slices.Contains(merged.Leaves, leaf) {
							continue
						}
						merged.Leaves = append(merged.Leaves, leaf)
						for _, d := range defs {
							k := d.MetricName
							merged.Values[k] = reduce(d, op, number(merged.Values[k]), number(values[leaf][k]))
						}
					}
					combined = append(combined, merged)
				}
			}
			vectors[id] = combined
		}
	}
	for _, r := range t.edges {
		r.Properties["MetricCacheJSON"] = jsonText(values[r.Target])
	}
	root := values[t.root.ID]
	pass := P{}
	for _, d := range defs {
		if d.AcceptanceThreshold != nil && root[d.MetricName] != nil {
			x := number(root[d.MetricName])
			pass[d.MetricName] = d.ThresholdDirection == "ABOVE" && x >= *d.AcceptanceThreshold || d.ThresholdDirection == "BELOW" && x <= *d.AcceptanceThreshold
		}
	}
	results := vectors[t.root.ID]
	for i, v := range results {
		for _, k := range []string{"actorWeights", "victimWeights"} {
			weights, _ := profile[k].(P)
			score := 0.0
			for metric, w := range weights {
				score += number(v.Values[metric]) * number(w)
			}
			if k == "actorWeights" {
				results[i].ActorUtility = score
			} else {
				results[i].VictimUtility = score
			}
		}
	}
	t.metrics = P{"mode": mode, "root": root, "projections": values, "passFail": pass, "scenarios": results, "incomplete": truncated, "warnings": warnings, "assumptions": "Scalar bounds are independent. Scenarios count a shared leaf once and assume independent distinct stochastic events."}
	if _, e := json.Marshal(t.metrics); e != nil {
		return e
	}
	return nil
}
