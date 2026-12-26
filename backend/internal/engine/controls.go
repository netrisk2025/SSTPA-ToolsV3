package engine

import (
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"slices"
	"strings"

	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/schema"
	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/store"
)

type Selection struct {
	Basis, SecurityObjective, ImpactLevel, AllocationSymbol string
	SourceID                                                string `json:"SourceID,omitempty"`
}
type Control struct {
	ControlID, ControlName, Family string
	SelectedBy                     []Selection
	Sources                        []string `json:"sources"`
	Selected, TailoredOut          bool
	TailorReason                   *string
	MappedControl                  *string
	RequirementCount               int
	Status                         string
}

// FireSat stores the mapping as mappedControlHID. Existing committed baselines
// and API clients use MappedControl.
func (x *Control) UnmarshalJSON(data []byte) error {
	type control Control
	var row struct {
		control
		MappedControlHID *string `json:"mappedControlHID"`
	}
	if err := json.Unmarshal(data, &row); err != nil {
		return err
	}
	*x = Control(row.control)
	if x.MappedControl == nil {
		x.MappedControl = row.MappedControlHID
	}
	return nil
}

type Baseline struct {
	Schema         string     `json:"schema"`
	Categorization P          `json:"categorization"`
	Overlays       P          `json:"overlays"`
	Survivability  P          `json:"survivability"`
	Resilience     P          `json:"resilience"`
	Controls       []*Control `json:"controls"`
}
type ControlsRequest struct {
	ExpectedVersion                                                                                *int64 `json:"expectedVersion"`
	SoIHID, ConfidentialityImpact, IntegrityImpact, AvailabilityImpact, CategorizationRationale    string
	OverlayIDs, SelectedCSA, SelectedPrinciples, SelectedTechniques, SelectedApproaches, UserAdded []string
	OverlayRationale, SurvivabilityRationale, ResilienceRationale                                  string
	Controls                                                                                       []*Control
	Baseline                                                                                       *Baseline
	ControlsBaselineJSON                                                                           json.RawMessage
	Status                                                                                         string
}

func BaselineFor(s *State, soi string) P {
	n := s.First(soi, "HAS_CONTROLS_BASELINE")
	var b Baseline
	mapped := []*Node{}
	if n != nil {
		_ = json.Unmarshal([]byte(n.S("ControlsBaselineJSON")), &b)
		for _, r := range s.Edges(n.ID, "IMPLEMENTS_BY", "") {
			mapped = append(mapped, s.Nodes[r.Target])
		}
	}
	return P{"revision": s.Revision, "node": n, "baseline": b, "controls": b.Controls, "mappedControls": mapped}
}

func findControl(s *State, id string) *Node {
	if n := s.Reference.Nodes["NIST_800_53_R5:"+id]; n != nil && (n.Label == "NIST_Control" || n.Label == "NIST_Enhancement") {
		return n
	}
	for _, n := range s.Reference.Nodes {
		if (n.Label == "NIST_Control" || n.Label == "NIST_Enhancement" || n.Label == "ReferenceControl") && n.S("ControlID") == id {
			return n
		}
	}
	return nil
}

// The published seed encodes membership, without distinguishing X from +.
// PrivacyConsiderations is guidance, independent of the Privacy allocation.
func allocationSymbol(n *Node, axis, impact string) string {
	if n.Label == "CNSSI_Allocation" {
		switch v := n.Properties[axis].(type) {
		case bool:
			if axis == "Privacy" && v {
				return "X"
			}
		case []any:
			if slices.Contains(v, any(impact)) {
				return "X"
			}
		case []string:
			if slices.Contains(v, impact) {
				return "X"
			}
		}
		return ""
	}

	column := strings.ReplaceAll(impact, "MODERATE", "MOD")
	for k, val := range n.Properties {
		key := strings.ReplaceAll(strings.ToUpper(strings.ReplaceAll(k, "_", "")), "MODERATE", "MOD")
		if key == strings.ToUpper(axis+column) || key == strings.ToUpper(axis[:1]+column) || axis == "Privacy" && key == "PRIVACYBASELINE" {
			if symbol := store.String(val); symbol == "+" || symbol == "X" {
				return symbol
			}
		}
	}
	return ""
}

func Generate(s *State, q ControlsRequest) (*Baseline, error) {
	if n := s.Nodes[q.SoIHID]; n == nil || n.Label != "System" {
		return nil, ErrNotFound
	}
	levels := []string{first(q.ConfidentialityImpact, "NONE"), first(q.IntegrityImpact, "NONE"), first(q.AvailabilityImpact, "NONE")}
	for _, level := range levels {
		if !slices.Contains([]string{"NONE", "LOW", "MODERATE", "HIGH"}, level) {
			return nil, errors.New("invalid impact")
		}
	}
	b := &Baseline{"SSTPA-CB-1.0", P{"confidentialityImpact": levels[0], "integrityImpact": levels[1], "availabilityImpact": levels[2], "categorizationRationale": q.CategorizationRationale}, P{"overlayIds": q.OverlayIDs, "overlayRationale": q.OverlayRationale}, P{"selectedCSA": q.SelectedCSA, "survivabilityRationale": q.SurvivabilityRationale}, P{"selectedPrinciples": q.SelectedPrinciples, "selectedTechniques": q.SelectedTechniques, "selectedApproaches": q.SelectedApproaches, "resilienceRationale": q.ResilienceRationale}, []*Control{}}
	items := map[string]*Control{}
	add := func(id, source string, reason Selection) error {
		ref := findControl(s, id)
		if ref == nil {
			return fmt.Errorf("missing reference control %s", id)
		}
		x := items[id]
		if x == nil {
			x = &Control{ControlID: id, ControlName: ref.Name(), Family: ref.S("FamilyID"), Selected: true, Status: "Incomplete"}
			items[id] = x
		}
		if !slices.Contains(x.Sources, source) {
			x.Sources = append(x.Sources, source)
		}
		if !slices.Contains(x.SelectedBy, reason) {
			x.SelectedBy = append(x.SelectedBy, reason)
		}
		return nil
	}
	if !slices.Equal(levels, []string{"NONE", "NONE", "NONE"}) {
		allocations := slices.Concat(s.Reference.List("CNSSI1253Allocation", ""), s.Reference.List("CNSSI_Allocation", ""))
		for _, n := range allocations {
			if n.Properties["WithdrawnFlag"] == true {
				continue
			}
			id := n.S("ControlID")
			rel := "ALLOCATES"
			if n.Label == "CNSSI_Allocation" {
				rel = "CNSSI_ALLOCATES"
			}
			if target := s.Reference.First(n.ID, rel); target != nil {
				id = first(target.S("ControlID"), target.S("ExternalID"))
			}
			for i, axis := range []string{"Privacy", "Confidentiality", "Integrity", "Availability"} {
				impact := ""
				basis := axis
				if i > 0 {
					impact = levels[i-1]
					if impact == "NONE" {
						continue
					}
				} else {
					basis = "PrivacyBaseline"
				}
				if symbol := allocationSymbol(n, axis, impact); symbol != "" {
					if e := add(id, "CNSSI1253", Selection{basis, axis, impact, symbol, n.ID}); e != nil {
						return nil, e
					}
				}
			}
		}
	}
	for _, group := range []struct {
		source string
		ids    []string
	}{{"Overlay", q.OverlayIDs}, {"CSA", q.SelectedCSA}, {"CyberResilience", slices.Concat(q.SelectedPrinciples, q.SelectedTechniques, q.SelectedApproaches)}, {"UserAdded", q.UserAdded}} {
		for _, id := range group.ids {
			queue := []string{}
			for _, n := range s.Reference.List("", "") {
				if group.source == "CSA" && n.S("FrameworkName") != "CSA" || group.source == "CyberResilience" && n.S("FrameworkName") != "CREF" || group.source == "UserAdded" && n.Label != "NIST_Control" && n.Label != "NIST_Enhancement" {
					continue
				}
				if n.ID == id || n.S("ExternalID") == id {
					queue = append(queue, n.ID)
				}
			}
			if len(queue) == 0 {
				return nil, fmt.Errorf("unknown selection %s", id)
			}
			seen := map[string]bool{}
			for len(queue) > 0 {
				key := queue[0]
				queue = queue[1:]
				if seen[key] {
					continue
				}
				seen[key] = true
				n := s.Reference.Nodes[key]
				if n == nil {
					continue
				}
				if n.Label == "NIST_Control" || n.Label == "NIST_Enhancement" || n.Label == "ReferenceControl" {
					if e := add(first(n.S("ControlID"), n.S("ExternalID")), group.source, Selection{Basis: group.source, SourceID: id}); e != nil {
						return nil, e
					}
					continue
				}
				for _, r := range s.Reference.Edges(key, "", "") {
					queue = append(queue, r.Target)
				}
			}
		}
	}
	for _, id := range slices.Sorted(maps.Keys(items)) {
		b.Controls = append(b.Controls, items[id])
	}
	return b, nil
}

func ControlsCommit(s *State, u *User, q ControlsRequest) (P, error) {
	c, e := begin(s, u, "sstpa.controls", q.SoIHID)
	if e != nil || u.Role == store.Admin {
		return nil, ErrForbidden
	}
	if q.ExpectedVersion != nil && *q.ExpectedVersion != s.Revision {
		return nil, ErrConflict
	}
	sys := s.Nodes[q.SoIHID]
	if sys == nil || sys.Label != "System" {
		return nil, ErrNotFound
	}
	b := q.Baseline
	if len(q.ControlsBaselineJSON) > 0 {
		raw := q.ControlsBaselineJSON
		var str string
		if json.Unmarshal(raw, &str) == nil {
			raw = []byte(str)
		}
		if e = json.Unmarshal(raw, &b); e != nil {
			return nil, e
		}
	}
	if b == nil {
		b, e = Generate(s, q)
		if e != nil {
			return nil, e
		}
	}
	if q.Controls != nil {
		b.Controls = q.Controls
	}
	if b.Schema != "SSTPA-CB-1.0" {
		return nil, errors.New("invalid baseline schema")
	}
	idx := schema.Index(sys.ID)
	pur := s.First(sys.ID, "REALIZES")
	prs := s.First(sys.ID, "HAS_PERSPECTIVE")
	if pur == nil || prs == nil {
		return nil, errors.New("system missing purpose or perspective")
	}
	sec := s.First(prs.ID, "HAS_SECURITY")
	if sec == nil {
		sec = c.add("Security", idx, P{"Name": "Security"})
		s.Link(prs.ID, "HAS_SECURITY", sec.ID, nil)
	}
	n := s.First(sys.ID, "HAS_CONTROLS_BASELINE")
	if n == nil {
		n = c.add("ControlsBaseline", idx, P{"Name": "Security controls baseline"})
		s.Link(sys.ID, "HAS_CONTROLS_BASELINE", n.ID, nil)
	}
	for _, r := range s.Edges(n.ID, "IMPLEMENTS_BY", "") {
		delete(s.Relationships, r.ID)
	}
	seen := map[string]bool{}
	for _, x := range b.Controls {
		if x == nil || seen[x.ControlID] {
			return nil, errors.New("duplicate or missing control")
		}
		seen[x.ControlID] = true
		for _, source := range x.Sources {
			if !slices.Contains([]string{"CNSSI1253", "CSA", "CyberResilience", "Overlay", "UserAdded"}, source) {
				return nil, errors.New("invalid control source")
			}
		}
		ref := findControl(s, x.ControlID)
		if ref == nil {
			return nil, fmt.Errorf("invalid control %s", x.ControlID)
		}
		if x.TailoredOut {
			if x.TailorReason == nil || strings.TrimSpace(*x.TailorReason) == "" {
				return nil, errors.New("TailorReason required")
			}
			x.Status = "Tailored"
			continue
		}
		if !x.Selected {
			if len(x.SelectedBy) > 0 {
				return nil, errors.New("a generated control must be selected or explicitly tailored out")
			}
			continue
		}
		var ctrl *Node
		if x.MappedControl != nil && *x.MappedControl != "" {
			ctrl = s.Node(*x.MappedControl)
			if ctrl == nil || ctrl.SoI != sys.ID || ctrl.Label != "SecurityControl" {
				return nil, errors.New("invalid mapped control")
			}
		} else {
			for _, candidate := range s.List("SecurityControl", sys.ID) {
				if candidate.S("ControlID") == x.ControlID || candidate.S("ReferenceID") == x.ControlID {
					ctrl = candidate
					break
				}
			}
			if ctrl == nil {
				ctrl = c.add("SecurityControl", idx, P{"Name": ref.Name(), "ControlID": x.ControlID, "ControlName": ref.Name(), "ReferenceID": x.ControlID, "ReferenceFramework": ref.S("FrameworkName"), "ReferenceURL": ref.S("SourceURI"), "ControlStatement": ref.Properties["ControlStatement"], "SatisfactionStatement": ref.Properties["SatisfactionStatement"]})
				s.Link(sec.ID, "HAS_CONTROL", ctrl.ID, nil)
				if ref.Label != "ReferenceControl" {
					s.Link(ctrl.ID, "REFERENCES", ref.ID, nil)
				}
			}
		}
		if len(s.Edges(n.ID, "IMPLEMENTS_BY", ctrl.ID)) == 0 {
			s.Link(n.ID, "IMPLEMENTS_BY", ctrl.ID, nil)
		}
		if len(s.Edges(ctrl.ID, "HAS_REQUIREMENT", "")) == 0 {
			req := c.add("Requirement", idx, P{"Name": x.ControlID + " " + ref.Name(), "RStatement": sys.Name() + " SHALL implement " + x.ControlID + " (" + ref.Name() + ").", "VMethod": "Inspection"})
			s.Link(ctrl.ID, "HAS_REQUIREMENT", req.ID, nil)
			s.Link(pur.ID, "HAS_REQUIREMENT", req.ID, nil)
		}
		x.MappedControl = &ctrl.ID
		x.RequirementCount = len(s.Edges(ctrl.ID, "HAS_REQUIREMENT", ""))
		x.Status = "Implemented"
	}
	stages := []string{"DRAFT", "REVIEWED", "BASELINED", "APPROVED"}
	if q.Status != "" && slices.Index(stages, q.Status) > slices.Index(stages, n.S("Status"))+1 {
		return nil, errors.New("cannot skip baseline review stages")
	}
	props := P{"Status": first(q.Status, n.S("Status"))}
	for key, pair := range map[string]P{"overlayIds": b.Overlays, "overlayRationale": b.Overlays, "selectedCSA": b.Survivability, "survivabilityRationale": b.Survivability, "selectedPrinciples": b.Resilience, "selectedTechniques": b.Resilience, "selectedApproaches": b.Resilience, "resilienceRationale": b.Resilience} {
		name := strings.ToUpper(key[:1]) + key[1:]
		if key == "overlayIds" {
			name = "OverlayIDs"
		}
		if v := pair[key]; v != nil && jsonText(v) != "null" {
			props[name] = v
		}
	}
	for _, k := range []string{"confidentialityImpact", "integrityImpact", "availabilityImpact", "categorizationRationale"} {
		if v := b.Categorization[k]; v != nil {
			props[strings.ToUpper(k[:1])+k[1:]] = v
		}
	}
	if e = schema.Validate(schema.Labels[n.Label].Properties, props, false); e != nil {
		return nil, e
	}
	maps.Copy(n.Properties, props)
	n.Properties["ControlsBaselineJSON"] = jsonText(b)
	res, e := c.finish()
	if e != nil {
		return nil, e
	}
	out := BaselineFor(s, sys.ID)
	out["revision"] = s.Revision + 1 // RunTx advances the project revision on success.
	out["commit"] = res
	return out, nil
}
