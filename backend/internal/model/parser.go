package model

import (
	"fmt"
	"slices"
	"strconv"
	"strings"
)

type annotation struct {
	token
	args map[string]any
}
type declaration struct {
	Node
	at     token
	fields map[string]token
	refs   []annotation
	actors []map[string]any
	owner  string
}
type link struct {
	Relationship
	at         token
	classifier string
}
type parser struct {
	packageOwner *declaration
	lexer
	p            *projection
	t            token
	depth, temps int
	versioned    bool
	decls        []*declaration
	byID         map[string]*declaration
	links        []link
}

func (s *parser) advance() {
	s.t = s.next()
	for s.t.kind == 'b' {
		s.t = s.next()
	}
}
func (s *parser) is(w string) bool { return (s.t.kind == 'p' || s.t.kind == 'w') && s.t.text == w }
func (s *parser) accept(w string) bool {
	if s.is(w) {
		s.advance()
		return true
	}
	return false
}
func (s *parser) expect(w string) {
	if !s.accept(w) {
		s.fail(s.t, "SYNTAX", "Expected "+w)
	}
}
func (s *parser) ident() token {
	t := s.t
	if (t.kind != 'w' && t.kind != 'q') || t.text == "" {
		s.fail(t, "SYNTAX", "Expected a name")
	}
	s.advance()
	return t
}
func (s *parser) short() string {
	if !s.accept("<") {
		return ""
	}
	if s.t.kind != 'q' {
		s.fail(s.t, "SYNTAX", "HID short names must be single-quoted")
	}
	id := s.ident().text
	s.expect(">")
	return id
}
func (s *parser) ref() string {
	t := s.ident()
	for s.accept("::") {
		t = s.ident()
	}
	return t.text
}
func (s *parser) value(key string) any {
	t := s.t
	switch {
	case s.accept("true"):
		return true
	case s.accept("false"):
		return false
	case s.accept("null"):
		return nil
	case t.kind == 's':
		s.advance()
		return t.text
	case t.kind == 'n':
		s.advance()
		if i, err := strconv.ParseInt(t.text, 10, 64); err == nil {
			return i
		}
		if f, err := strconv.ParseFloat(t.text, 64); err == nil {
			return f
		}
	case key == "InterfaceHIDs" && s.accept("("):
		ids := []string{}
		if !s.accept(")") {
			for {
				ids = append(ids, s.ref())
				if s.accept(")") {
					break
				}
				s.expect(",")
			}
		}
		return ids
	case key == "TraceStateHID" || key == "LossHID":
		return s.ref()
	case enums[key] != nil:
		if s.accept(key + "Kind") {
			s.expect("::")
		}
		return s.ident().text
	}
	s.fail(t, "SYNTAX", "Expected a literal value for "+key)
	return nil
}
func (s *parser) annotations() []annotation {
	var tags []annotation
	for s.accept("#") {
		tag := annotation{s.ident(), map[string]any{}}
		params, ok := metadataArgs[tag.text]
		if !ok {
			s.fail(tag.token, "UNMAPPED", "Unknown profile keyword #"+tag.text)
		}
		if s.accept("(") {
			for {
				t := s.ident()
				if !params[t.text] || tag.args[t.text] != nil {
					s.fail(t, "UNMAPPED", "Invalid or duplicate metadata argument")
				}
				s.expect("=")
				if s.t.kind != 's' {
					s.fail(s.t, "SYNTAX", "Expected a metadata string")
				}
				tag.args[t.text] = s.t.text
				s.advance()
				if s.accept(")") {
					break
				}
				s.expect(",")
			}
		}
		if tag.text == "externalref" && len(tag.args) != 3 {
			s.fail(tag.token, "REFERENCE_READ_ONLY", "Expected framework, externalId and sourceUri")
		}
		if tag.text == "sstpa" {
			if tag.args["schemaVersion"] != s.p.schema {
				s.fail(tag.token, "PROFILE_VERSION", "Expected SSTPA schema "+s.p.schema)
			}
			s.versioned = true
		}
		tags = append(tags, tag)
	}
	return tags
}

var metadataArgs = map[string]map[string]bool{
	"sstpa": words("schemaVersion"), "externalref": words("framework externalId sourceUri"),
	"capability": words("MissionAction MissionMeans MissionContribution"), "extend": words("extensionPoint"),
	"sandbox": nil, "system": nil, "element": nil, "environment": nil, "purpose": nil, "validation": nil, "parents": nil, "involves": nil,
}

func (s *parser) parse() {
	s.advance()
	for s.t.kind != 0 {
		s.item(nil, "")
	}
	if !s.versioned {
		s.fail(s.t, "PROFILE_VERSION", "Missing #sstpa(schemaVersion) on the root package")
	}
}

func (s *parser) block(d *declaration, sys string) {
	if s.accept(";") {
		return
	}
	s.expect("{")
	s.depth++
	if s.depth > 128 {
		s.fail(s.t, "DEPTH", "Model nesting exceeds 128 levels")
	}
	for !s.accept("}") {
		if s.t.kind == 0 {
			s.fail(s.t, "SYNTAX", "Expected }")
		}
		s.item(d, sys)
	}
	s.depth--
}
func (s *parser) item(parent *declaration, sys string) {
	at := s.t
	if s.is("private") || s.is("import") {
		s.accept("private")
		s.expect("import")
		pkg := s.ident()
		if pkg.text != "SSTPA Profile" && !strings.HasSuffix(pkg.text, " System Model") {
			s.fail(pkg, "UNMAPPED", "Import outside SSTPA projection")
		}
		s.expect("::")
		for !s.accept("*") {
			s.ident()
			s.expect("::")
		}
		s.expect(";")
		return
	}
	if parent != nil && s.member(parent) {
		return
	}
	tags := s.annotations()
	keyword := ""
	var ext, refs []annotation
	props := map[string]any{}
	hasVersion := false
	for _, tag := range tags {
		switch tag.text {
		case "sstpa":
			if hasVersion {
				s.fail(tag.token, "PROFILE_VERSION", "Duplicate profile version")
			}
			hasVersion = true
		case "externalref":
			refs = append(refs, tag)
		case "extend":
			ext = append(ext, tag)
		default:
			if keyword != "" {
				s.fail(tag.token, "UNMAPPED", "Conflicting profile keywords")
			}
			keyword = tag.text
			for k, v := range tag.args {
				props[k] = v
			}
		}
	}
	if s.depth == 0 && s.is("package") && !hasVersion {
		s.fail(at, "PROFILE_VERSION", "Root package requires #sstpa(schemaVersion)")
	}
	if hasVersion && !s.is("package") {
		s.fail(at, "UNMAPPED", "#sstpa must annotate a package")
	}
	if s.is("connector") || s.is("transition") || s.is("allocate") || s.is("bind") || s.is("succession") || s.is("dependency") {
		if len(ext)+len(refs) > 0 {
			s.fail(at, "UNMAPPED", "Invalid relationship annotation")
		}
		s.relationship(keyword)
		return
	}
	if s.t.kind != 'w' {
		s.fail(s.t, "SYNTAX", "Expected a model declaration")
	}
	syntax := s.t.text
	s.advance()
	switch syntax {
	case "use":
		s.expect("case")
		syntax += " case"
	case "composite":
		s.expect("feature")
		syntax += " feature"
	case "package", "part", "port", "connection", "action", "state", "concern", "constraint", "requirement", "verification", "view", "feature", "step", "flow":
	default:
		s.fail(at, "UNMAPPED", "Unmapped construct "+syntax)
	}
	hid := s.short()
	old := s.p.nodes[hid]
	if isReference(old) {
		s.fail(at, "REFERENCE_READ_ONLY", "Reference Graph items are read-only")
	}
	nt := s.ident()
	if nt.kind == 'w' && reserved[nt.text] {
		s.fail(nt, "SYNTAX", "Quote reserved names")
	}
	label := ""
	if syntax == "package" && keyword == "" && hid == "" && (hasVersion || strings.HasSuffix(nt.text, " System Model") || strings.HasSuffix(nt.text, " Security Analysis")) {
		if len(refs)+len(ext) > 0 {
			s.fail(at, "UNMAPPED", "Invalid package annotation")
		}
		// Package wrappers identify the SoI, but do not create graph nodes.
		sys = s.p.opts.SoIHID
		if sys == "" {
			for _, id := range s.p.systems {
				if s.p.packageName(id, s.p.language) == nt.text {
					if sys != "" {
						sys = ""
						break
					}
					sys = id
				}
			}
		}
		previous := s.packageOwner
		s.packageOwner = parent
		s.block(nil, sys)
		s.packageOwner = previous
		return
	}
	if syntax == "package" && keyword == "" && s.p.language == KerML {
		label = "ControlStructure"
		if nt.text == "Security" || old.Label == "Security" {
			label = "Security"
		}
	} else if syntax == "feature" || syntax == "composite feature" || syntax == "step" || syntax == "flow" {
		s.expect(":")
		label = s.ref()
		if isReference(Node{Label: label}) {
			s.fail(at, "REFERENCE_READ_ONLY", "Reference Graph classifiers are read-only")
		}
		if byLabel[label].syntax != syntax || keyword != "" {
			s.fail(at, "UNMAPPED", "Unknown or invalid classifier "+label)
		}
	} else {
		for _, k := range kinds {
			if k.syntax == syntax && k.keyword == keyword && k.language() == s.p.language {
				label = k.label
				break
			}
		}
		if keyword == "" && old.HID != "" && byLabel[old.Label].syntax == syntax {
			label = old.Label
		}
	}
	if byLabel[label].language() != s.p.language {
		s.fail(at, "UNMAPPED", "Unmapped "+syntax+" or missing profile keyword")
	}
	d := &declaration{Node: Node{HID: hid, Name: nt.text, Label: label, Properties: props, SoIHID: sys}, at: at, fields: map[string]token{}, refs: refs}
	id := hid
	if id == "" {
		s.temps++
		id = fmt.Sprintf("$%d", s.temps)
		d.TempID = id
	} else {
		if old.HID == "" {
			s.fail(at, "UNKNOWN_HID", "Unknown HID "+hid)
		}
		if !s.p.selected[id] {
			s.fail(at, "SCOPE", "Element outside submitted SoI")
		}
		if old.Label != label {
			s.fail(at, "IDENTITY", "Cannot change the type of "+id)
		}
		if s.byID[id] != nil {
			s.fail(at, "IDENTITY", "Duplicate HID "+id)
		}
		d.SoIHID = s.p.system(id)
	}
	s.byID[id] = d
	s.decls = append(s.decls, d)
	if label == "System" && parent == nil {
		parent = s.packageOwner
	}
	if parent != nil {
		typ := reverse(owners, label)
		if label == "System" && parent.Label == "Component" {
			typ = "PARENTS"
		}
		if typ == "" {
			s.fail(at, "UNMAPPED", "Unsupported owning membership")
		}
		d.owner = parent.id()
		s.add(at, typ, parent.id(), id, nil)
	} else if label == "Asset" && d.SoIHID != "" {
		if hid == "" || s.p.parent[hid] != "" {
			s.add(at, "HAS_ASSET", d.SoIHID, id, nil)
		}
	}
	if label == "System" {
		sys = id
	}
	if label == "Connection" && s.accept("connect") {
		s.expect("(")
		for {
			loc := s.t
			port := s.ref()
			var props map[string]any
			if s.is("{") {
				props = s.linkBody()
			}
			s.add(loc, "PARTICIPATES_IN", port, id, props)
			if s.accept(")") {
				break
			}
			s.expect(",")
		}
	}
	for i := len(ext) - 1; i >= 0; i-- {
		if label != "UseCase" {
			s.fail(at, "UNMAPPED", "#extend requires a use case")
		}
		s.expect(":>")
		s.add(ext[i].token, "EXTENDS", id, s.ref(), map[string]any{"ExtensionPoint": ext[i].args["extensionPoint"]})
	}
	s.block(d, sys)
	if len(d.actors) > 0 {
		d.Properties["ActorList"] = canonical(d.actors)
	}
}

func (d *declaration) id() string {
	if d.HID != "" {
		return d.HID
	}
	return d.TempID
}

func (s *parser) field(props map[string]any) token {
	if !s.accept("attribute") {
		s.expect("feature")
		s.accept(":>>")
	}
	t := s.ident()
	if excluded(t.text) || t.text == "Name" {
		s.fail(t, "READ_ONLY", "Cannot set "+t.text)
	}
	if _, exists := props[t.text]; exists {
		s.fail(t, "DUPLICATE", "Duplicate property "+t.text)
	}
	s.expect("=")
	loc := s.t
	v := s.value(t.text)
	s.expect(";")
	if options := enums[t.text]; options != nil && v != nil && !slices.Contains(options, str(v)) {
		s.fail(loc, "ENUM", "Invalid "+t.text)
	}
	if _, ok := defaults[t.text].(bool); ok && v != nil {
		if _, ok := v.(bool); !ok {
			s.fail(loc, "TYPE", "Expected Boolean")
		}
	}
	props[t.text] = v
	return t
}
func (s *parser) propertyStart(d *declaration) bool {
	if s.is("attribute") {
		return true
	}
	if s.p.language != KerML || !s.is("feature") {
		return false
	}
	if d.Label != "ControlStructure" && d.Label != "Security" {
		return true
	}
	// A package can contain both role features and property redefinitions.
	lookahead := s.lexer
	return lookahead.next().text == ":>>"
}

func (s *parser) member(d *declaration) bool {
	at := s.t
	switch {
	case s.propertyStart(d):
		t := s.field(d.Properties)
		d.fields[t.text] = t
	case s.is("doc"):
		t := s.next()
		key := statements[d.Label]
		if t.kind == 'w' {
			key = map[string]string{"Short": "ShortDescription", "Full": "LongDescription"}[t.text]
			t = s.next()
		}
		if key == "" {
			s.fail(at, "UNMAPPED", "Unsupported documentation kind")
		}
		if t.kind != 'b' {
			s.fail(t, "SYNTAX", "Expected documentation block")
		}
		if _, exists := d.Properties[key]; exists {
			s.fail(at, "DUPLICATE", "Duplicate documentation")
		}
		content := strings.TrimSuffix(strings.TrimPrefix(t.text, " "), " ")
		d.Properties[key] = strings.NewReplacer("\\\\", "\\", "*\\/", "*/").Replace(content)
		d.fields[key] = at
		s.advance()
	case d.Label == "Requirement" && s.accept("subject"):
		s.expect("=")
		source := s.ref()
		s.expect(";")
		// A subject can also be the owning membership. Coalesce only that pair.
		if source != d.owner {
			s.add(at, "HAS_REQUIREMENT", source, d.id(), nil)
		}
	case d.Label == "UseCase" && s.accept("actor"):
		a := map[string]any{}
		if id := s.short(); id != "" {
			a["ActorID"] = id
		}
		a["ActorName"] = s.ident().text
		if !s.accept(";") {
			s.expect("{")
			for !s.accept("}") {
				f := s.field(a)
				if f.text != "ActorType" && f.text != "ActorDescription" && f.text != "InterfaceHIDs" {
					s.fail(f, "UNMAPPED", "Unknown actor property")
				}
			}
		}
		d.actors = append(d.actors, a)
	case d.Label == "UseCase" && s.accept("perform"):
		s.add(at, "INCLUDES", d.id(), s.ref(), nil)
		s.expect(";")
	case d.Label == "UseCase" && s.accept("include"):
		s.expect("use")
		s.expect("case")
		s.add(at, "INCLUDES_UC", d.id(), s.ref(), nil)
		s.expect(";")
	case d.Label == "FunctionalFlow" && s.accept("expose"):
		s.add(at, "CONTAINS", d.id(), s.ref(), nil)
		s.expect(";")
	case (d.Label == "Verification" || d.Label == "Validation") && s.accept("objective"):
		s.expect("{")
		for !s.accept("}") {
			loc := s.t
			s.expect("verify")
			req := s.ref()
			s.expect(";")
			if d.Label == "Verification" {
				s.add(loc, "VERIFIED_BY", req, d.id(), nil)
			} else {
				s.add(loc, "objective", req, d.id(), nil)
			}
		}
	default:
		return false
	}
	return true
}
func (s *parser) add(at token, typ, a, b string, props map[string]any) {
	s.links = append(s.links, link{Relationship: Relationship{SourceHID: a, TargetHID: b, Type: typ, Properties: props}, at: at})
}
func (s *parser) linkBody() map[string]any {
	props := map[string]any{}
	if !s.accept(";") {
		s.expect("{")
		for !s.accept("}") {
			s.field(props)
		}
	}
	return props
}
func (s *parser) relationship(keyword string) {
	at := s.t
	var typ, a, b, gate, classifier string
	if keyword != "" && !s.is("dependency") {
		s.fail(at, "UNMAPPED", "Unexpected keyword")
	}
	switch {
	case s.p.language == KerML && s.accept("connector"):
		s.expect(":")
		classifier = s.ref()
		typ = reverse(association, classifier)
		switch classifier {
		case "AppliesTo", "SolutionEvidence":
			typ = classifier
		case "HasRequirement":
			typ = "HAS_REQUIREMENT"
		case "AtAnd", "AtOr", "AtSand":
			typ = "AT_RELATES_TO"
			gate = reverse(gates, classifier)
		}
		if typ == "" {
			s.fail(at, "UNMAPPED", "Unknown connector "+classifier)
		}
		s.expect("from")
		a = s.ref()
		s.expect("to")
		b = s.ref()
	case s.p.language == KerML && s.accept("succession"):
		typ = "succession"
		s.expect("first")
		a = s.ref()
		s.expect("then")
		b = s.ref()
	case s.p.language == SysML && s.accept("transition"):
		typ = "TRANSITIONS_TO"
		s.expect("first")
		a = s.ref()
		s.expect("then")
		b = s.ref()
	case s.p.language == SysML && s.accept("allocate"):
		typ = "ALLOCATED_TO"
		a = s.ref()
		s.expect("to")
		b = s.ref()
	case s.p.language == SysML && s.accept("bind"):
		typ = "CONNECTS"
		a = s.ref()
		s.expect("=")
		b = s.ref()
	case s.p.language == SysML && s.accept("succession"):
		typ = "flow"
		s.expect("flow")
		s.expect("from")
		a = s.ref()
		s.expect("to")
		b = s.ref()
	case s.p.language == SysML && s.accept("dependency"):
		typ = map[string]string{"parents": "PARENTS", "involves": "INVOLVES"}[keyword]
		if typ == "" {
			s.fail(at, "UNMAPPED", "Missing dependency keyword")
		}
		s.expect("from")
		a = s.ref()
		s.expect("to")
		b = s.ref()
	default:
		s.fail(at, "UNMAPPED", "Unexpected relationship")
	}
	props := s.linkBody()
	if gate != "" {
		if v, ok := props["LogicOperator"]; ok && v != gate {
			s.fail(at, "GATE", "Conflicting gate operator")
		}
		props["LogicOperator"] = gate
	}
	s.add(at, typ, a, b, props)
	s.links[len(s.links)-1].classifier = classifier
}
