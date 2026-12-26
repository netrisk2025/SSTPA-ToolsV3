package api

import (
	"context"
	"maps"
	"strings"

	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/engine"
	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/model"
	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/store"
)

// Translation stages a normal commit. Translators never receive credentials,
// mailboxes or a writable store.
type ModelTranslator interface {
	Export(context.Context, store.Graph, store.Graph, ModelRequest) (string, error)
	Profile(context.Context) (string, error)
	Validate(context.Context, store.Graph, store.Graph, ModelRequest) (ModelValidation, error)
}

type ModelRequest struct {
	Language, Text, SoIHID, ToolID, Scope string
	Nodes                                 []string
	AllowDelete, IncludeTraceHistory      bool
}

type ModelValidation struct {
	Valid       bool                 `json:"valid"`
	Diagnostics []P                  `json:"diagnostics"`
	DiffSummary P                    `json:"diffSummary"`
	Changes     engine.CommitRequest `json:"-"`
}

type StubTranslator struct{}

func (StubTranslator) Export(context.Context, store.Graph, store.Graph, ModelRequest) (string, error) {
	return "", unavailable
}
func (StubTranslator) Profile(context.Context) (string, error) { return "", unavailable }
func (StubTranslator) Validate(context.Context, store.Graph, store.Graph, ModelRequest) (ModelValidation, error) {
	return ModelValidation{}, unavailable
}

// RealTranslator bridges store.Graph snapshots with the SysML 2.0 / KerML 1.0 engine.
type RealTranslator struct{}

func toModelSnapshot(core, ref store.Graph) model.GraphSnapshot {
	snap := model.GraphSnapshot{
		SchemaVersion: model.DefaultSchemaVersion,
		Nodes:         make([]model.Node, 0, len(core.Nodes)+len(ref.Nodes)),
		Relationships: make([]model.Relationship, 0, len(core.Relationships)),
	}
	idToHID := make(map[string]string, len(core.Nodes)+len(ref.Nodes))

	for _, n := range core.Nodes {
		hid := n.HID
		if hid == "" {
			hid = n.ID
		}
		idToHID[n.ID] = hid
		if n.UUID != "" {
			idToHID[n.UUID] = hid
		}
		idToHID[hid] = hid
		props := maps.Clone(n.Properties)
		if props == nil {
			props = map[string]any{}
		}
		name, _ := props["Name"].(string)
		snap.Nodes = append(snap.Nodes, model.Node{
			HID:        hid,
			UUID:       n.UUID,
			Label:      n.Label,
			Name:       name,
			SoIHID:     n.SoI,
			Properties: props,
		})
	}

	refByID := make(map[string]*store.Node, len(ref.Nodes))
	for _, n := range ref.Nodes {
		key := n.ID
		if key == "" {
			key = n.HID
		}
		refByID[key] = n
		idToHID[key] = key
		if n.UUID != "" {
			refByID[n.UUID] = n
			idToHID[n.UUID] = key
		}
		props := maps.Clone(n.Properties)
		if props == nil {
			props = map[string]any{}
		}
		props["_ReadOnly"] = true
		name, _ := props["Name"].(string)
		snap.Nodes = append(snap.Nodes, model.Node{
			HID:        key,
			UUID:       n.UUID,
			Label:      n.Label,
			Name:       name,
			Properties: props,
		})
	}

	for _, r := range core.Relationships {
		src := idToHID[r.Source]
		if src == "" {
			src = r.Source
		}
		dst := idToHID[r.Target]
		if dst == "" {
			dst = r.Target
		}
		props := maps.Clone(r.Properties)
		if props == nil {
			props = map[string]any{}
		}
		if r.Type == "REFERENCES" {
			if rn := refByID[r.Target]; rn != nil && rn.Properties != nil {
				if _, ok := props["FrameworkName"]; !ok {
					props["FrameworkName"] = rn.Properties["FrameworkName"]
				}
				if _, ok := props["ExternalID"]; !ok {
					props["ExternalID"] = rn.Properties["ExternalID"]
				}
				if _, ok := props["SourceURI"]; !ok {
					props["SourceURI"] = rn.Properties["SourceURI"]
				}
			}
		}
		snap.Relationships = append(snap.Relationships, model.Relationship{
			ID:         r.ID,
			SourceHID:  src,
			TargetHID:  dst,
			Type:       r.Type,
			Properties: props,
		})
	}
	return snap
}

func (RealTranslator) Profile(context.Context) (string, error) {
	return model.ProfileLibrary(model.DefaultSchemaVersion), nil
}

func (RealTranslator) Export(_ context.Context, core, ref store.Graph, q ModelRequest) (string, error) {
	snap := toModelSnapshot(core, ref)
	scope := strings.ToUpper(strings.TrimSpace(q.Scope))
	if scope == "" {
		if q.SoIHID != "" {
			scope = model.SoI
		} else {
			scope = model.Capability
		}
	}
	opts := model.G2MOptions{
		Scope:               scope,
		SoIHID:              q.SoIHID,
		NodeHIDs:            q.Nodes,
		IncludeTraceHistory: q.IncludeTraceHistory,
	}
	if strings.EqualFold(q.Language, model.KerML) {
		return model.TranslateKerML(snap, opts)
	}
	return model.TranslateSysML(snap, opts)
}

func (RealTranslator) Validate(_ context.Context, core, ref store.Graph, q ModelRequest) (ModelValidation, error) {
	snap := toModelSnapshot(core, ref)
	lang := strings.ToUpper(strings.TrimSpace(q.Language))
	res := model.ValidateM2G(snap, model.M2GRequest{
		Language:    lang,
		Text:        q.Text,
		SoIHID:      q.SoIHID,
		ToolID:      q.ToolID,
		AllowDelete: q.AllowDelete,
	})
	diags := make([]P, 0, len(res.Diagnostics))
	for _, d := range res.Diagnostics {
		sev := d.Severity
		if sev == "" {
			sev = "ERROR"
		}
		diags = append(diags, P{
			"line":     d.Line,
			"col":      d.Col,
			"ruleId":   d.RuleID,
			"severity": sev,
			"message":  d.Message,
			"excerpt":  d.Excerpt,
		})
	}

	commitReq := engine.CommitRequest{
		ToolID: q.ToolID,
		SoI:    q.SoIHID,
	}
	items := make([]string, 0)
	for _, c := range res.ChangeSet.Creates {
		props := maps.Clone(c.Properties)
		if props == nil {
			props = map[string]any{}
		}
		if c.Name != "" {
			props["Name"] = c.Name
		}
		commitReq.CreateNodes = append(commitReq.CreateNodes, engine.Create{
			TempID:     c.TempID,
			Label:      c.Label,
			Properties: props,
		})
		items = append(items, "+ "+c.Label+" "+c.Name)
	}
	for _, u := range res.ChangeSet.Updates {
		props := maps.Clone(u.Properties)
		if props == nil {
			props = map[string]any{}
		}
		commitReq.UpdateNodes = append(commitReq.UpdateNodes, engine.Edit{
			ID:         u.HID,
			Properties: props,
		})
		items = append(items, "~ "+u.HID)
	}
	for _, d := range res.ChangeSet.Deletes {
		commitReq.DeleteNodes = append(commitReq.DeleteNodes, engine.Edit{ID: d, Confirm: true})
		items = append(items, "- "+d)
	}
	for _, rc := range res.ChangeSet.RelCreates {
		commitReq.CreateRelationships = append(commitReq.CreateRelationships, store.Relationship{
			Source:     rc.SourceHID,
			Target:     rc.TargetHID,
			Type:       rc.Type,
			Properties: rc.Properties,
		})
		items = append(items, "+ ["+rc.Type+"] "+rc.SourceHID+" -> "+rc.TargetHID)
	}
	for _, ru := range res.ChangeSet.RelUpdates {
		commitReq.UpdateRelationships = append(commitReq.UpdateRelationships, engine.Edit{
			ID:         ru.ID,
			Properties: ru.Properties,
		})
		items = append(items, "~ ["+ru.Type+"] "+ru.SourceHID+" -> "+ru.TargetHID)
	}
	for _, rd := range res.ChangeSet.RelDeletes {
		commitReq.DeleteRelationships = append(commitReq.DeleteRelationships, engine.Edit{ID: rd.ID})
		items = append(items, "- ["+rd.Type+"] "+rd.SourceHID+" -> "+rd.TargetHID)
	}

	diffSummary := P{
		"creates":    len(res.ChangeSet.Creates),
		"updates":    len(res.ChangeSet.Updates),
		"deletes":    len(res.ChangeSet.Deletes),
		"relCreates": len(res.ChangeSet.RelCreates),
		"relUpdates": len(res.ChangeSet.RelUpdates),
		"relDeletes": len(res.ChangeSet.RelDeletes),
		"items":      items,
	}

	return ModelValidation{
		Valid:       res.Valid,
		Diagnostics: diags,
		DiffSummary: diffSummary,
		Changes:     commitReq,
	}, nil
}

func modelRead(r *request) (any, error) {
	var text string
	var err error
	if strings.HasSuffix(r.URL.Path, "/profile") {
		text, err = r.api.model.Profile(r.Context())
	} else {
		lang := "SYSML"
		if strings.HasSuffix(r.URL.Path, "/kerml") {
			lang = "KERML"
		}
		q := ModelRequest{Language: lang, SoIHID: r.q("soi"), Scope: r.q("scope"), IncludeTraceHistory: r.q("includeTraceHistory") == "true"}
		if v := r.q("nodes"); v != "" {
			q.Nodes = strings.Split(v, ",")
		}
		text, err = r.api.model.Export(r.Context(), r.Graph, r.Reference, q)
	}
	return download{[]byte(text), "text/plain; charset=utf-8", ""}, err
}

func modelWrite(r *request) (any, error) {
	var q ModelRequest
	if e := r.body(&q); e != nil {
		return nil, e
	}
	g, e := store.Copy(r.Graph)
	if e != nil {
		return nil, e
	}
	refCopy, e := store.Copy(r.Reference)
	if e != nil {
		return nil, e
	}
	v, e := r.api.model.Validate(r.Context(), g, refCopy, q)
	if e != nil {
		return nil, e
	}
	if strings.HasSuffix(r.URL.Path, "/validate") {
		return v, nil
	}
	if !v.Valid || !q.AllowDelete && len(v.Changes.DeleteNodes)+len(v.Changes.DeleteRelationships) > 0 {
		return nil, engine.ErrForbidden
	}
	v.Changes.ToolID = q.ToolID
	v.Changes.SoI = q.SoIHID
	return engine.Commit(r.State, r.user, v.Changes)
}
