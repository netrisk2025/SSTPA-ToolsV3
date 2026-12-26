package model

import (
	"encoding/json"
	"fmt"
	"io"
	"sort"
	"strconv"
	"strings"
)

var reserved = words(`
about abstract accept action actor after alias all allocate allocation analysis and as assert
assign assoc association assume at attribute behavior bind binding bool by calc case chain chains
class classifier comment composite concern conjugate conjugated conjugates conjugation connect
connection connector const constraint crosses datatype decide def default defined dependency
derived differences disjoining disjoint do doc else end ends entry enum event exhibit exit
expansion expose expr false feature filter final first flow for fork frame from function hastype
if implies import imports in include individual initial inout interaction interface intersects inv
inverse inverting istype item join language library locale loop member merge message meta
metaclass metadata multiplicity namespace nonunique not null objective occurrence of or ordered
out package parallel part perform port portion predicate private protected public read readonly
redefines redefinition ref references render rendering rep require requirement result return
satisfy select self send snapshot specialization specializes standard state step struct subject
subset subsets subsetting succession terminate then timeslice to transition trigger true type
typed typing unions until use value variant variation verification verify via view viewpoint when
while with xor
`)

var nameEscapes = strings.NewReplacer("\\", "\\\\", "'", "\\'", "\n", "\\n", "\r", "\\r", "\t", "\\t")

func quoted(s string) string {
	return "'" + nameEscapes.Replace(s) + "'"
}
func name(s string) string {
	if s == "" || reserved[s] {
		return quoted(s)
	}
	for i, c := range s {
		if c != '_' && !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || i > 0 && c >= '0' && c <= '9') {
			return quoted(s)
		}
	}
	return s
}
func literal(v any) string {
	if s, ok := v.(string); ok {
		return strconv.Quote(s)
	}
	return canonical(v)
}

// TranslateSysML returns the canonical System Model projection.
func TranslateSysML(g GraphSnapshot, opts G2MOptions) (string, error) {
	return translate(g, opts, SysML)
}

// TranslateKerML returns the canonical Security Analysis projection.
func TranslateKerML(g GraphSnapshot, opts G2MOptions) (string, error) {
	return translate(g, opts, KerML)
}

type emitter struct {
	*projection
	out          io.Writer
	depth        int
	err          error
	seen         map[string]bool
	groups       map[string][]string
	local, links map[string][]Relationship
	checks       map[string][]string
}

func translate(g GraphSnapshot, opts G2MOptions, lang string) (string, error) {
	var b strings.Builder
	if err := WriteModel(&b, g, opts, lang); err != nil {
		return "", err
	}
	return b.String(), nil
}

// WriteModel streams one projection of the supplied snapshot to w. The caller
// may supply a bounded snapshot or select a panel using NodeSet.
func WriteModel(w io.Writer, g GraphSnapshot, opts G2MOptions, lang string) error {
	if lang != KerML && lang != SysML {
		return fmt.Errorf("unknown language %q", lang)
	}
	p, err := project(g, opts, lang)
	if err != nil {
		return err
	}
	e := &emitter{out: w, projection: p, seen: map[string]bool{}, groups: map[string][]string{}, local: map[string][]Relationship{}, links: map[string][]Relationship{}, checks: map[string][]string{}}
	var roots []string
	for _, id := range p.ids {
		label := p.nodes[id].Label
		if label == "Project" || label == "Sandbox" {
			roots = append(roots, id)
			continue
		}
		sys := p.system(id)
		if label == "System" || p.parent[id] == "" || lang == KerML && p.nodes[p.parent[id]].Label == "System" {
			e.groups[sys] = append(e.groups[sys], id)
		}
	}
	for _, r := range p.edges {
		if p.ownership(r) {
			if r.Type == "HAS_REQUIREMENT" {
				e.local[r.TargetHID] = append(e.local[r.TargetHID], r)
				e.checks[r.SourceHID] = append(e.checks[r.SourceHID], r.TargetHID)
			}
			continue
		}
		if lang == SysML {
			switch r.Type {
			case "PARTICIPATES_IN", "VERIFIED_BY":
				e.local[r.TargetHID] = append(e.local[r.TargetHID], r)
				continue
			case "INCLUDES", "INCLUDES_UC", "CONTAINS", "EXTENDS":
				e.local[r.SourceHID] = append(e.local[r.SourceHID], r)
				continue
			}
		}
		sys := p.system(r.SourceHID)
		e.links[sys] = append(e.links[sys], r)
		if _, ok := e.groups[sys]; !ok {
			e.groups[sys] = nil
		}
	}
	if opts.Scope == NodeSet {
		e.line("// elided context: " + strconv.Itoa(p.omitted) + " omitted nodes")
	}
	for _, id := range roots {
		e.node(id)
	}
	for _, sys := range keys(e.groups) {
		if lang == SysML && sys != "" && p.parent[sys] != "" {
			continue
		}
		e.group(sys)
	}
	if len(roots)+len(e.groups) == 0 {
		e.group("")
	}
	if e.err != nil {
		return e.err
	}
	if len(e.seen) != len(p.ids) {
		return fmt.Errorf("cyclic or unreachable model ownership")
	}
	return nil
}

func (e *emitter) line(s string) {
	if e.err == nil {
		_, e.err = io.WriteString(e.out, strings.Repeat("  ", e.depth)+s+"\n")
	}
}
func (e *emitter) open(s string) { e.line(s + " {"); e.depth++ }
func (e *emitter) close()        { e.depth--; e.line("}") }
func (e *emitter) version()      { e.line("#sstpa(schemaVersion = " + literal(e.schema) + ")") }
func (e *emitter) group(sys string) {
	if e.depth == 0 {
		e.version()
	}
	e.open("package " + quoted(e.packageName(sys, e.language)))
	e.line("private import 'SSTPA Profile'::'SSTPA Domain'::*;")
	e.line("private import 'SSTPA Profile'::'SSTPA Metadata'::*;")
	if e.language == KerML {
		e.line("private import 'SSTPA Profile'::'SSTPA Associations'::*;")
		e.line("private import " + quoted(e.packageName(sys, SysML)) + "::*;")
	}
	for _, id := range e.groups[sys] {
		e.node(id)
	}
	e.relationships(e.links[sys])
	e.close()
}

func (e *emitter) ref(id string) string {
	if id == "" {
		return "''"
	}
	domain := byLabel[e.nodes[id].Label].language()
	if domain != e.language || !e.selected[id] {
		prefix := quoted(e.packageName(id, domain)) + "::"
		var path []string
		for parent := e.qualifiedParent[id]; parent != ""; parent = e.qualifiedParent[parent] {
			if len(path) >= 128 {
				e.err = fmt.Errorf("ownership cycle or depth limit at %s", id)
				return ""
			}
			path = append(path, quoted(parent))
		}
		for i := len(path) - 1; i >= 0; i-- {
			prefix += path[i] + "::"
		}
		return prefix + quoted(id)
	}
	return quoted(id)
}
func docText(s string) string {
	return strings.NewReplacer("\\", "\\\\", "*/", "*\\/").Replace(s)
}

var statements = map[string]string{"Requirement": "RStatement", "Constraint": "CStatement", "Verification": "Procedure", "UseCase": "UCStatement"}

func (e *emitter) node(id string) {
	if e.depth >= 128 || e.seen[id] {
		e.err = fmt.Errorf("ownership cycle or depth limit at %s", id)
		return
	}
	e.seen[id] = true
	n := e.nodes[id]
	k := byLabel[n.Label]
	props := properties(n.Properties)
	if e.depth == 0 {
		e.version()
	}
	for _, edge := range e.external[id] {
		ref := edge.Properties
		e.line("#externalref(framework = " + literal(ref["FrameworkName"]) + ", externalId = " + literal(ref["ExternalID"]) + ", sourceUri = " + literal(ref["SourceURI"]) + ")")
	}
	head := ""
	if k.keyword != "" {
		head = "#" + k.keyword
		if n.Label == "Project" {
			var mission []string
			for _, key := range []string{"MissionAction", "MissionMeans", "MissionContribution"} {
				if v, ok := props[key]; ok {
					mission = append(mission, key+" = "+literal(v))
					delete(props, key)
				}
			}
			if len(mission) > 0 {
				head += "(" + strings.Join(mission, ", ") + ")"
			}
		}
		head += " "
	}
	declared := name(n.Name)
	if n.Label == "Security" {
		declared = quoted(n.Name)
	}
	head += k.syntax + " <" + quoted(id) + "> " + declared
	if e.language == KerML && k.syntax != "package" {
		head += " : " + k.label
	}
	var ends []string
	for _, r := range e.local[id] {
		switch r.Type {
		case "PARTICIPATES_IN":
			end := e.ref(r.SourceHID)
			if len(r.Properties) > 0 {
				end += " { " + e.inline(r.Properties) + " }"
			}
			ends = append(ends, end)
		case "EXTENDS":
			tag := "#extend"
			if v := r.Properties["ExtensionPoint"]; v != nil {
				tag += "(extensionPoint = " + literal(v) + ")"
			}
			head = tag + " " + head + " :> " + e.ref(r.TargetHID)
		}
	}
	if len(ends) > 0 {
		head += " connect (" + strings.Join(ends, ", ") + ")"
	}
	e.open(head)
	for _, key := range []string{"ShortDescription", "LongDescription", statements[n.Label]} {
		if v, ok := props[key]; ok && key != "" {
			doc := "doc"
			if key == "ShortDescription" {
				doc += " Short"
			} else if key == "LongDescription" {
				doc += " Full"
			}
			e.line(doc + " /* " + docText(str(v)) + " */")
			delete(props, key)
		}
	}
	if n.Label == "UseCase" && props["ActorList"] != nil {
		e.actors(str(props["ActorList"]))
		delete(props, "ActorList")
	}
	e.attrs(props)
	var verify []string
	for _, r := range e.local[id] {
		switch r.Type {
		case "HAS_REQUIREMENT":
			e.line("subject = " + e.ref(r.SourceHID) + ";")
		case "VERIFIED_BY":
			verify = append(verify, r.SourceHID)
		case "INCLUDES":
			e.line("perform " + e.ref(r.TargetHID) + ";")
		case "INCLUDES_UC":
			e.line("include use case " + e.ref(r.TargetHID) + ";")
		case "CONTAINS":
			e.line("expose " + e.ref(r.TargetHID) + ";")
		}
	}
	if n.Label == "Validation" {
		verify = e.checks[e.parent[id]]
	}
	if len(verify) > 0 {
		e.open("objective")
		for _, req := range verify {
			e.line("verify " + e.ref(req) + ";")
		}
		e.close()
	}
	for _, child := range e.children[id] {
		if e.nodes[child].Label == "System" {
			e.group(child)
		} else {
			e.node(child)
		}
	}
	e.close()
}
func (e *emitter) actors(raw string) {
	var list []map[string]any
	if err := json.Unmarshal([]byte(raw), &list); err != nil {
		e.err = fmt.Errorf("invalid ActorList: %w", err)
		return
	}
	for _, a := range list {
		head := "actor "
		if id := str(a["ActorID"]); id != "" {
			head += "<" + quoted(id) + "> "
		}
		head += name(str(a["ActorName"]))
		delete(a, "ActorName")
		delete(a, "ActorID")
		for key := range a {
			if excluded(key) {
				delete(a, key)
			}
		}
		e.open(head)
		e.attrs(a)
		e.close()
	}
}
func (e *emitter) attr(key string, v any) string {
	kw := "attribute "
	if e.language == KerML {
		kw = "feature :>> "
	}
	s := literal(v)
	if enums[key] != nil {
		s = key + "Kind::" + name(str(v))
	}
	if key == "TraceStateHID" && e.nodes[str(v)].Label == "State" {
		s = e.ref(str(v))
	}
	if key == "InterfaceHIDs" {
		var refs []string
		if ids, ok := v.([]any); ok {
			for _, id := range ids {
				refs = append(refs, e.ref(str(id)))
			}
		}
		s = "(" + strings.Join(refs, ", ") + ")"
	}
	return kw + name(key) + " = " + s + ";"
}
func (e *emitter) attrs(props map[string]any) {
	for _, key := range keys(props) {
		e.line(e.attr(key, props[key]))
	}
}
func (e *emitter) inline(props map[string]any) string {
	var parts []string
	for _, key := range keys(props) {
		parts = append(parts, e.attr(key, props[key]))
	}
	return strings.Join(parts, " ")
}
func (e *emitter) relationships(edges []Relationship) {
	sand := map[string][]Relationship{}
	for _, r := range edges {
		a, b := e.ref(r.SourceHID), e.ref(r.TargetHID)
		var head string
		if e.language == KerML {
			typ := assoc(r, e.nodes[r.SourceHID].Label)
			head = "connector : " + typ + " from " + a + " to " + b
			if r.Type == "AT_RELATES_TO" {
				if typ == "AtSand" && r.Properties["TailoredOut"] != true {
					key := str(r.Properties["LossHID"]) + "\x00" + r.SourceHID
					sand[key] = append(sand[key], r)
				}
				delete(r.Properties, "LogicOperator")
			}
		} else {
			switch r.Type {
			case "ALLOCATED_TO":
				head = "allocate " + a + " to " + b
			case "FLOWS_TO_FUNCTION", "FLOWS_TO_INTERFACE":
				head = "succession flow from " + a + " to " + b
			case "TRANSITIONS_TO":
				head = "transition first " + a + " then " + b
			case "CONNECTS":
				head = "bind " + a + " = " + b
			case "INVOLVES":
				head = "#involves dependency from " + a + " to " + b
			case "PARENTS":
				head = "#parents dependency from " + a + " to " + b
			}
		}
		if len(r.Properties) == 0 {
			e.line(head + ";")
		} else {
			e.open(head)
			e.attrs(r.Properties)
			e.close()
		}
	}
	for _, key := range keys(sand) {
		group := sand[key]
		sort.SliceStable(group, func(i, j int) bool {
			return integer(group[i].Properties["SANDSequence"]) < integer(group[j].Properties["SANDSequence"])
		})
		for i := 1; i < len(group); i++ {
			e.line("succession first " + e.ref(group[i-1].TargetHID) + " then " + e.ref(group[i].TargetHID) + ";")
		}
	}
}
