package model

import (
	"fmt"
	"sort"
	"strings"
)

type projection struct {
	language, schema string
	opts             G2MOptions
	nodes            map[string]Node // includes cross-domain endpoints
	ids              []string        // declarations visible in this projection
	selected         map[string]bool
	systems          map[string]string
	edges            []Relationship
	parent           map[string]string
	children         map[string][]string
	external         map[string][]Relationship
	qualifiedParent  map[string]string
	omitted          int
}

func isReference(n Node) bool {
	if n.Properties["_ReadOnly"] == true || n.Properties["FrameworkName"] != nil && n.Properties["ExternalID"] != nil {
		return true
	}
	for _, prefix := range []string{"AK_", "AT_", "NIST_", "EMB3D_", "ATTACK_", "ATLAS_", "Reference"} {
		if strings.HasPrefix(n.Label, prefix) {
			return true
		}
	}
	return false
}

func project(g GraphSnapshot, opts G2MOptions, lang string) (*projection, error) {
	p := &projection{language: lang, schema: version(g), opts: opts, nodes: map[string]Node{}, selected: map[string]bool{}, systems: map[string]string{}, parent: map[string]string{}, children: map[string][]string{}, external: map[string][]Relationship{}, qualifiedParent: map[string]string{}}
	switch opts.Scope {
	case "", SoI, Capability, NodeSet:
	default:
		return nil, fmt.Errorf("invalid model scope %q", opts.Scope)
	}
	wanted := map[string]bool{}
	for _, id := range opts.NodeHIDs {
		wanted[id] = true
	}
	_, scope, _ := splitHID(opts.SoIHID)
	for _, n := range g.Nodes {
		if n.HID == "" {
			n.HID = str(n.Properties["HID"])
		}
		if n.HID == "" && isReference(n) {
			n.HID = n.UUID
		}
		if n.HID == "" && byLabel[n.Label].syntax != "" {
			return nil, fmt.Errorf("%s has no HID", n.Label)
		}
		if n.HID == "" {
			continue
		}
		if _, dup := p.nodes[n.HID]; dup {
			return nil, fmt.Errorf("duplicate HID %q", n.HID)
		}
		if n.Name == "" {
			n.Name = str(n.Properties["Name"])
		}
		if n.Name == "" {
			n.Name = "New"
			if n.Label == "Security" {
				n.Name = "Security"
			}
		}
		p.nodes[n.HID] = n
		if n.Label == "System" {
			_, idx, _ := splitHID(n.HID)
			p.systems[idx] = n.HID
		}
	}
	for id, n := range p.nodes {
		domain := byLabel[n.Label].language()
		if domain == "" || isReference(n) {
			continue
		}
		_, idx, _ := splitHID(id)
		if n.SoIHID != "" {
			_, idx, _ = splitHID(n.SoIHID)
		}
		switch opts.Scope {
		case NodeSet:
			if !wanted[id] {
				if domain == lang {
					p.omitted++
				}
				continue
			}
		case Capability:
		default:
			if opts.SoIHID != "" && idx != scope && n.SoIHID != opts.SoIHID && id != opts.SoIHID {
				continue
			}
		}
		p.selected[id] = true
		if domain == lang {
			p.ids = append(p.ids, id)
		}
	}
	sort.Slice(p.ids, func(i, j int) bool { return lessHID(p.ids[i], p.ids[j]) })
	for _, r := range g.Relationships {
		a, b := p.nodes[r.SourceHID], p.nodes[r.TargetHID]
		if r.Type == "REFERENCES" && p.selected[a.HID] && byLabel[a.Label].language() == lang {
			r.Properties = externalFields(b, r)
			p.external[a.HID] = append(p.external[a.HID], r)
			continue
		}
		if byLabel[a.Label].language() == SysML && byLabel[b.Label].language() == SysML && p.ownership(r) && b.Label != "System" && !isReference(a) {
			if par := p.qualifiedParent[b.HID]; par == "" || lessHID(a.HID, par) {
				p.qualifiedParent[b.HID] = a.HID
			}
		}
		if !p.selected[a.HID] || !p.selected[b.HID] {
			// Preserve cross-SoI references in the package that declares the usage.
			if opts.Scope == NodeSet || !(r.Type == "PARTICIPATES_IN" && p.selected[b.HID] && a.Label == "Interface" || r.Type == "PARENTS" && p.selected[a.HID] && a.Label == "Requirement" && b.Label == "Requirement") {
				continue
			}
		}
		if history(r) && !opts.IncludeTraceHistory {
			continue
		}
		if edgeLanguage(r, a.Label, b.Label) != lang {
			continue
		}
		r.Properties = properties(r.Properties)
		p.edges = append(p.edges, r)
	}
	for _, refs := range p.external {
		sort.Slice(refs, func(i, j int) bool { return canonical(refs[i].Properties) < canonical(refs[j].Properties) })
	}
	sort.Slice(p.edges, func(i, j int) bool {
		a, b := p.edges[i], p.edges[j]
		if a.SourceHID != b.SourceHID {
			return lessHID(a.SourceHID, b.SourceHID)
		}
		if a.Type != b.Type {
			return a.Type < b.Type
		}
		if a.TargetHID != b.TargetHID {
			return lessHID(a.TargetHID, b.TargetHID)
		}
		return canonical(a.Properties) < canonical(b.Properties)
	})
	for _, r := range p.edges {
		if p.ownership(r) && p.parent[r.TargetHID] == "" {
			p.parent[r.TargetHID] = r.SourceHID
		}
	}
	for _, id := range p.ids {
		if par := p.parent[id]; par != "" {
			p.children[par] = append(p.children[par], id)
		}
	}
	return p, nil
}

func (p *projection) ownership(r Relationship) bool {
	return owners[r.Type] != "" && assoc(r, p.nodes[r.SourceHID].Label) == "" || r.Type == "PARENTS" && p.nodes[r.SourceHID].Label == "Component"
}

func edgeLanguage(r Relationship, a, b string) string {
	if assoc(r, a) != "" || r.Type == "HAS_ASSET" {
		return KerML
	}
	if owners[r.Type] == b && byLabel[a].language() == byLabel[b].language() {
		return byLabel[b].language()
	}
	switch r.Type {
	case "PARENTS", "ALLOCATED_TO", "PARTICIPATES_IN", "FLOWS_TO_FUNCTION", "FLOWS_TO_INTERFACE", "TRANSITIONS_TO", "CONNECTS", "VERIFIED_BY", "INCLUDES", "INCLUDES_UC", "INVOLVES", "EXTENDS", "CONTAINS":
		return SysML
	}
	return ""
}

func (p *projection) system(id string) string {
	n := p.nodes[id]
	if n.Label == "System" {
		return id
	}
	if n.SoIHID != "" {
		return n.SoIHID
	}
	_, idx, _ := splitHID(id)
	return p.systems[idx]
}
func (p *projection) packageName(id, lang string) string {
	base := p.nodes[p.system(id)].Name
	if base == "" {
		base = "SSTPA"
	}
	if lang == KerML {
		return base + " Security Analysis"
	}
	return base + " System Model"
}

func externalFields(n Node, r Relationship) map[string]any {
	out := map[string]any{}
	for _, k := range []string{"FrameworkName", "ExternalID", "SourceURI"} {
		val := str(n.Properties[k])
		if val == "" {
			val = str(r.Properties[k])
		}
		out[k] = val
	}
	return out
}
