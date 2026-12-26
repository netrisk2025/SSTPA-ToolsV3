package model

import (
	"fmt"
	"strings"
)

// ValidateM2G parses only the SSTPA interchange subset. No partial diff is
// returned after a diagnostic, and no IDs are allocated in the graph.
func ValidateM2G(g GraphSnapshot, req M2GRequest) (result ValidateResult) {
	defer func() {
		if v := recover(); v != nil {
			if d, ok := v.(Diagnostic); ok {
				result = ValidateResult{Diagnostics: []Diagnostic{d}}
				return
			}
			panic(v)
		}
	}()
	s := &parser{lexer: lexer{src: req.Text, lines: strings.Split(req.Text, "\n"), line: 1, col: 1}, byID: map[string]*declaration{}}
	start := token{line: 1, col: 1}
	if req.Language != SysML && req.Language != KerML {
		s.fail(start, "LANGUAGE", "Expected SYSML or KERML")
	}
	p, err := project(g, G2MOptions{Scope: SoI, SoIHID: req.SoIHID, IncludeTraceHistory: true}, req.Language)
	if err != nil {
		s.fail(start, "SNAPSHOT", err.Error())
	}
	s.p = p
	s.parse()
	v := validator{parser: s, req: req, names: map[string]string{}, inherited: map[string]bool{}}
	for _, r := range g.Relationships {
		if isTrace(r.Type) && !history(r) {
			v.inherited[r.SourceHID] = true
		}
	}
	for _, r := range g.Relationships {
		if r.Type == "PARTICIPATES_IN" && v.inherited[r.SourceHID] {
			v.inherited[r.TargetHID] = true
		}
	}
	v.resolve()
	v.diffEdges()
	v.diffNodes(g)
	c := v.changes
	if !c.Empty() {
		switch req.ToolID {
		case "", "sstpa.main", "sstpa.flow", "sstpa.context":
		case "sstpa.assets", "sstpa.attack", "sstpa.loss", "sstpa.controls":
			if req.Language != KerML {
				s.fail(start, "TOOL_AUTHORITY", "Tool requires KerML")
			}
		case "sstpa.requirements", "sstpa.usecase", "sstpa.state", "sstpa.connection":
			if req.Language != SysML {
				s.fail(start, "TOOL_AUTHORITY", "Tool requires SysML")
			}
		default:
			s.fail(start, "TOOL_AUTHORITY", "Tool has no model write authority")
		}
	}
	return ValidateResult{Valid: true, Diagnostics: []Diagnostic{}, ChangeSet: c, DiffSummary: map[string]int{
		"creates": len(c.Creates), "updates": len(c.Updates), "deletes": len(c.Deletes),
		"relCreates": len(c.RelCreates), "relUpdates": len(c.RelUpdates), "relDeletes": len(c.RelDeletes),
	}}
}

type validator struct {
	*parser
	req       M2GRequest
	changes   ChangeSet
	names     map[string]string
	inherited map[string]bool
}

func (v *validator) node(id string) Node {
	if d := v.byID[id]; d != nil {
		return d.Node
	}
	return v.p.nodes[id]
}
func (v *validator) lookup(id string, at token) string {
	if isReference(v.p.nodes[id]) {
		v.fail(at, "REFERENCE_READ_ONLY", "Reference Graph content is read-only")
	}
	if v.byID[id] != nil || v.p.nodes[id].HID != "" {
		return id
	}
	if found := v.names[id]; found != "" {
		return found
	}
	v.fail(at, "UNKNOWN_HID", "Unknown or ambiguous reference "+id)
	return ""
}

func (v *validator) resolve() {
	for _, d := range v.decls {
		if _, dup := v.names[d.Name]; dup {
			v.names[d.Name] = ""
		} else {
			v.names[d.Name] = d.id()
		}
	}
	for i := range v.links {
		l := &v.links[i]
		l.SourceHID = v.lookup(l.SourceHID, l.at)
		l.TargetHID = v.lookup(l.TargetHID, l.at)
		b := v.node(l.TargetHID).Label
		switch l.Type {
		case "AppliesTo":
			l.Type = applies[b]
		case "SolutionEvidence":
			l.Type = evidence[b]
		case "flow":
			l.Type = map[string]string{"Interface": "FLOWS_TO_INTERFACE", "SystemFunction": "FLOWS_TO_FUNCTION"}[b]
		}
		l.Properties = properties(l.Properties)
		if l.classifier != "" && assoc(l.Relationship, v.node(l.SourceHID).Label) != l.classifier {
			v.fail(l.at, "ENDPOINTS", "Connector classifier does not match its endpoints")
		}
		if l.Type == "AT_RELATES_TO" {
			if loss := str(l.Properties["LossHID"]); loss != "" {
				l.Properties["LossHID"] = v.lookup(loss, l.at)
			}
		}
		if isTrace(l.Type) {
			if state := str(l.Properties["TraceStateHID"]); state != "" && state != "N/A" && !history(l.Relationship) {
				id := v.lookup(state, l.at)
				if v.node(id).Label != "State" {
					v.fail(l.at, "TRACE_STATE", "Expected State reference")
				}
				l.Properties["TraceStateHID"] = id
			}
			if !history(l.Relationship) {
				v.inherited[l.SourceHID] = true
			}
		}

	}
	for _, l := range v.links {
		if l.Type == "PARTICIPATES_IN" && v.inherited[l.SourceHID] {
			v.inherited[l.TargetHID] = true
		}
	}
}

func delta(old, next map[string]any) map[string]any {
	out := map[string]any{}
	for k, a := range old {
		if _, ok := next[k]; !ok && a != nil {
			out[k] = defaults[k]
		}
	}
	for k, b := range next {
		if canonical(old[k]) != canonical(b) {
			out[k] = b
		}
	}
	return out
}

func (v *validator) diffNodes(g GraphSnapshot) {
	for _, d := range v.decls {
		old := v.p.nodes[d.HID]
		v.references(d)
		patch := delta(properties(old.Properties), properties(d.Properties))
		if old.Name != d.Name {
			patch["Name"] = d.Name
		}
		if v.inherited[d.id()] {
			for _, key := range keys(patch) {
				if loc, explicit := d.fields[key]; explicit && critical[key] {
					v.fail(loc, "INHERITED", "Cannot edit inherited "+key+" on a CURRENT trace")
				}
			}
		}
		for _, key := range keys(patch) {
			loc, ok := d.fields[key]
			if !ok {
				loc = d.at
			}
			if v.inherited[d.id()] && critical[key] {
				v.fail(loc, "INHERITED", "Cannot edit inherited "+key+" on a CURRENT trace")
			}
			if !allowedProperty(d.Label, key) && old.Properties[key] == nil {
				v.fail(loc, "UNMAPPED", "Unmapped property "+key+" on "+d.Label)
			}
			validateValue(v.parser, loc, key, patch[key])
		}
		if d.HID == "" {
			n := d.Node
			n.Properties = patch
			v.changes.Creates = append(v.changes.Creates, n)
		} else if len(patch) > 0 {
			n := Node{HID: d.HID, Label: d.Label, Properties: patch, Name: str(patch["Name"])}
			v.changes.Updates = append(v.changes.Updates, n)
		}
	}
	if v.req.AllowDelete {
		protected := map[string]bool{}
		if v.req.ToolID != "sstpa.loss" {
			for _, r := range g.Relationships {
				if r.Type == "AT_RELATES_TO" {
					protected[r.SourceHID] = true
					protected[r.TargetHID] = true
					protected[str(r.Properties["LossHID"])] = true
				}
			}
		}
		for _, id := range v.p.ids {
			if v.byID[id] != nil {
				continue
			}
			if protected[id] {
				v.fail(v.t, "TOOL_AUTHORITY", "Only sstpa.loss may delete attack tree members")
			}
			v.changes.Deletes = append(v.changes.Deletes, id)
			v.changes.RelDeletes = append(v.changes.RelDeletes, v.p.external[id]...)
		}
	}
}

func refKey(m map[string]any) string {
	return canonical([]any{m["FrameworkName"], m["ExternalID"], m["SourceURI"]})
}
func (v *validator) references(d *declaration) {
	if len(d.refs)+len(v.p.external[d.HID]) == 0 {
		return
	}
	old := map[string]Relationship{}
	for _, r := range v.p.external[d.id()] {
		old[refKey(r.Properties)] = r
	}
	seen := map[string]bool{}
	for _, a := range d.refs {
		key := canonical([]any{a.args["framework"], a.args["externalId"], a.args["sourceUri"]})
		if seen[key] {
			v.fail(a.token, "DUPLICATE", "Duplicate external reference")
		}
		seen[key] = true
		if _, ok := old[key]; ok {
			delete(old, key)
			continue
		}
		switch d.Label {
		case "Attack", "Countermeasure", "SecurityControl", "Component", "Hazard", "System":
		default:
			v.fail(a.token, "ENDPOINTS", "Element cannot reference external data")
		}
		var target string
		for id, n := range v.p.nodes {
			if isReference(n) && refKey(externalFields(n, Relationship{})) == key {
				if target != "" {
					v.fail(a.token, "REFERENCE_READ_ONLY", "Ambiguous external reference")
				}
				target = id
			}
		}
		if target == "" {
			v.fail(a.token, "REFERENCE_READ_ONLY", "External reference must match an existing item")
		}
		v.changes.RelCreates = append(v.changes.RelCreates, Relationship{Type: "REFERENCES", SourceHID: d.id(), TargetHID: target})
	}
	if v.req.AllowDelete {
		for _, key := range keys(old) {
			v.changes.RelDeletes = append(v.changes.RelDeletes, old[key])
		}
	}
}

func edgeKey(r Relationship) string {
	return r.SourceHID + "\x00" + r.Type + "\x00" + r.TargetHID + "\x00" + str(r.Properties["LossHID"]) + "\x00" + str(r.Properties["TraceStateHID"])
}

func (v *validator) authorize(at token, r Relationship) {
	if r.Type == "AT_RELATES_TO" && v.req.ToolID != "sstpa.loss" {
		v.fail(at, "TOOL_AUTHORITY", "Only sstpa.loss may modify AT_RELATES_TO")
	}
	if history(r) {
		v.fail(at, "TRACE_HISTORY", "Trace history is read-only")
	}
}

func (v *validator) diffEdges() {
	// Match exact parallel edges before considering updates. Order in the
	// submission must not turn an unchanged transition into a replacement.
	old := map[string][]Relationship{}
	for _, r := range v.p.edges {
		key := edgeKey(r)
		old[key] = append(old[key], r)
	}
	var pending []link
	var derived []link
	seen := map[string]bool{}
	for _, l := range v.links {
		if l.Type == "objective" || l.Type == "succession" {
			derived = append(derived, l)
			continue
		}
		key := edgeKey(l.Relationship)
		signature := key + "\x00" + canonical(l.Properties)
		if seen[signature] {
			v.fail(l.at, "DUPLICATE", "Duplicate relationship")
		}
		seen[signature] = true
		match := -1
		for i, r := range old[key] {
			if canonical(r.Properties) == canonical(l.Properties) {
				match = i
				break
			}
		}
		if match >= 0 {
			old[key] = append(old[key][:match], old[key][match+1:]...)
			continue
		}
		pending = append(pending, l)
	}
	for _, l := range pending {
		r := l.Relationship
		key := edgeKey(r)
		v.authorize(l.at, r)
		v.validateLink(l)
		if len(old[key]) > 0 && !history(old[key][0]) {
			prior := old[key][0]
			old[key] = old[key][1:]
			r.ID = prior.ID
			r.Properties = delta(prior.Properties, r.Properties)
			v.changes.RelUpdates = append(v.changes.RelUpdates, r)
		} else {
			v.changes.RelCreates = append(v.changes.RelCreates, r)
		}
	}
	if v.req.AllowDelete {
		for _, key := range keys(old) {
			for _, r := range old[key] {
				if history(r) {
					continue
				}
				v.authorize(v.t, r)
				v.changes.RelDeletes = append(v.changes.RelDeletes, r)
			}
		}
	}
	v.checkStructure(derived, old)
}

func (v *validator) validateLink(l link) {
	a, b := v.node(l.SourceHID), v.node(l.TargetHID)
	if !validEndpoints(l.Type, a.Label, b.Label) {
		v.fail(l.at, "ENDPOINTS", fmt.Sprintf("Invalid %s from %s to %s", l.Type, a.Label, b.Label))
	}
	if edgeLanguage(l.Relationship, a.Label, b.Label) != v.req.Language {
		v.fail(l.at, "UNMAPPED", "Relationship belongs to another model language")
	}
	if l.Type != "PARENTS" && l.Type != "PARTICIPATES_IN" {
		x, y := v.p.system(l.SourceHID), v.p.system(l.TargetHID)
		if x != "" && y != "" && x != y {
			v.fail(l.at, "SCOPE", "Relationship crosses SoI boundary")
		}
		if v.req.SoIHID != "" && ((a.HID != "" && !v.p.selected[a.HID]) || (b.HID != "" && !v.p.selected[b.HID])) {
			v.fail(l.at, "SCOPE", "Endpoint outside SoI")
		}
	}
	for _, key := range keys(l.Properties) {
		if !allowedProperty(l.Type, key) {
			v.fail(l.at, "UNMAPPED", "Unmapped relationship property "+key)
		}
		validateValue(v.parser, l.at, key, l.Properties[key])
	}
	if l.Type == "AT_RELATES_TO" {
		loss := str(l.Properties["LossHID"])
		if v.node(loss).Label != "Loss" || a.Label == "Loss" && loss != l.SourceHID || v.p.system(loss) != "" && v.p.system(l.SourceHID) != "" && v.p.system(loss) != v.p.system(l.SourceHID) {
			v.fail(l.at, "LOSS_SCOPE", "Invalid LossHID")
		}
		for _, key := range []string{"TailoredOut", "CompleteBlock", "AllowedRV"} {
			reason := key + "Reason"
			if key == "TailoredOut" {
				reason = "TailorReason"
			}
			if l.Properties[key] == true && strings.TrimSpace(str(l.Properties[reason])) == "" {
				v.fail(l.at, "GATE_REASON", "Missing "+reason)
			}
		}
		if l.Properties["CompleteBlock"] == true && (a.Label != "Attack" || b.Label != "Countermeasure") {
			v.fail(l.at, "GATE", "CompleteBlock requires Attack to Countermeasure")
		}
		if l.Properties["LogicOperator"] != "SAND" && l.Properties["SANDSequence"] != nil {
			v.fail(l.at, "GATE", "Only SAND supports SANDSequence")
		}
	}
}
