package engine

import (
	"archive/zip"
	"bytes"
	"errors"
	"fmt"
	"html"
	"strings"

	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/schema"
)

var Reports = map[string]string{"system-description": "System Description", "system-specification": "System Specification", "gap-analysis": "Requirement-Traceability Gap Analysis", "controls-list": "Controls List", "srtm": "Security Requirements Traceability Matrix", "rmf": "RMF Data Package", "implementation": "Control Implementation Summary", "tailoring": "Tailoring Report", "overlay": "Overlay Report", "csa": "CSA Traceability Report", "resilience": "Cyber Resilience Traceability Report", "csa-controls": "CSA-to-Control Matrix", "csa-requirements": "CSA-to-Requirement Matrix", "survivability": "Cyber Survivability Design Report", "resilience-controls": "Resilience-to-Control Matrix"}

func Report(s *State, soi, kind, format, appendix string) ([]byte, string, error) {
	n := s.Nodes[soi]
	if n == nil || n.Label != "System" {
		return nil, "", ErrNotFound
	}
	for k, name := range Reports {
		if strings.EqualFold(kind, name) || strings.ReplaceAll(strings.ToLower(kind), "_", "-") == k {
			kind = k
			break
		}
	}
	if Reports[kind] == "" {
		return nil, "", errors.New("unknown report")
	}
	lines := []string{"# " + Reports[kind], n.Name() + " (" + n.ID + ")", n.S("LongDescription"), n.S("MissionAction")}
	add := func(line string) { lines = append(lines, line) }
	switch kind {
	case "system-description", "system-specification", "gap-analysis":
		for _, label := range schema.Order {
			heading := false
			for _, item := range s.List(label, soi) {
				rels := s.Edges(item.ID, "HAS_REQUIREMENT", "")
				if kind == "system-description" {
					rels = s.Edges(item.ID, "", "")
				} else if len(rels) == 0 {
					continue
				}
				if !heading {
					add("## " + label)
					heading = true
				}
				add("### " + item.ID + " " + item.Name())
				if kind == "system-description" {
					add(item.S("ShortDescription") + " " + item.S("LongDescription"))
				}
				for i, r := range rels {
					b := s.Nodes[r.Target]
					if kind == "system-description" {
						add("- " + r.Type + " " + r.Target + " " + b.Name())
						continue
					}
					txt := fmt.Sprintf("%d. %s %s", i+1, b.UUID, b.S("RStatement"))
					if kind == "gap-analysis" {
						txt += fmt.Sprintf(" [Baseline %s, Orphan %v, Barren %v]", b.S("Baseline"), b.Properties["Orphan"], b.Properties["Barren"])
					}
					add(txt)
				}
			}
		}
	default:
		baseline := BaselineFor(s, soi)["baseline"].(Baseline)
		if kind == "rmf" || kind == "overlay" || kind == "survivability" || kind == "resilience" {
			add("## Selection rationale")
			for _, p := range []P{baseline.Categorization, baseline.Overlays, baseline.Survivability, baseline.Resilience} {
				if len(p) > 0 {
					add(jsonText(p))
				}
			}
		}
		for _, x := range baseline.Controls {
			if x == nil {
				continue
			}
			if kind == "tailoring" && !x.TailoredOut {
				continue
			}
			if strings.HasPrefix(kind, "csa") && !hasSource(x, "CSA") || strings.HasPrefix(kind, "resilience") && !hasSource(x, "CyberResilience") || kind == "overlay" && !hasSource(x, "Overlay") {
				continue
			}
			add("## " + x.ControlID + " " + x.ControlName)
			add(x.Status + " " + strings.Join(x.Sources, ", "))
			for _, v := range x.SelectedBy {
				add(v.SourceID + " → " + x.ControlID + " " + v.Basis + " " + v.ImpactLevel)
			}
			if x.TailorReason != nil {
				add(*x.TailorReason)
			}
			if x.MappedControl != nil {
				addControl(s, *x.MappedControl, add)
			}
		}
		if len(baseline.Controls) == 0 || kind == "controls-list" {
			for _, ctrl := range s.List("SecurityControl", soi) {
				addControl(s, ctrl.ID, add)
			}
		}
	}
	if appendix != "" {
		add("## Model appendix (schema 7.0)")
		add(appendix)
	}
	var out strings.Builder
	switch format {
	case "md":
		return []byte(strings.Join(lines, "\n\n")), "text/markdown; charset=utf-8", nil
	case "txt":
		for _, line := range lines {
			out.WriteString(strings.TrimLeft(line, "# ") + "\n")
		}
		return []byte(out.String()), "text/plain; charset=utf-8", nil
	case "html":
		out.WriteString("<!doctype html><html><head><meta charset=\"utf-8\"><title>" + Reports[kind] + "</title></head><body>")
		for _, line := range lines {
			tag := "p"
			if strings.HasPrefix(line, "#") {
				tag = fmt.Sprintf("h%d", min(3, len(line)-len(strings.TrimLeft(line, "#"))))
			}
			fmt.Fprintf(&out, "<%s>%s</%s>", tag, html.EscapeString(strings.TrimLeft(line, "# ")), tag)
		}
		out.WriteString("</body></html>")
		return []byte(out.String()), "text/html; charset=utf-8", nil
	case "docx":
		data, e := docx(lines)
		return data, "application/vnd.openxmlformats-officedocument.wordprocessingml.document", e
	}
	return nil, "", errors.New("unsupported format")
}

func hasSource(x *Control, k string) bool {
	for _, v := range x.Sources {
		if v == k {
			return true
		}
	}
	return false
}

func addControl(s *State, id string, add func(string)) {
	ctrl := s.Nodes[id]
	if ctrl == nil {
		return
	}
	add("### " + ctrl.ID + " " + ctrl.Name())
	add(ctrl.S("ControlStatement") + " " + ctrl.S("EvidenceOfImplementation"))
	for _, r := range s.Edges(id, "HAS_REQUIREMENT", "") {
		add(r.Target + " " + s.Nodes[r.Target].S("RStatement"))
		for _, v := range s.Edges(r.Target, "VERIFIED_BY", "") {
			add(v.Target + " " + s.Nodes[v.Target].S("VStatus"))
		}
	}
}

func docx(lines []string) ([]byte, error) {
	var buf bytes.Buffer
	z := zip.NewWriter(&buf)
	var xml strings.Builder
	xml.WriteString(`<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>`)
	for _, line := range lines {
		xml.WriteString("<w:p><w:r><w:t>" + html.EscapeString(strings.TrimLeft(line, "# ")) + "</w:t></w:r></w:p>")
	}
	xml.WriteString("</w:body></w:document>")
	for _, f := range [][2]string{{"[Content_Types].xml", `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`}, {"_rels/.rels", `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`}, {"word/document.xml", xml.String()}} {
		w, e := z.Create(f[0])
		if e != nil {
			return nil, e
		}
		if _, e = w.Write([]byte(f[1])); e != nil {
			return nil, e
		}
	}
	if e := z.Close(); e != nil {
		return nil, e
	}
	return buf.Bytes(), nil
}
