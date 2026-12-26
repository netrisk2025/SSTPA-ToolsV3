package engine

import (
	"errors"
	"slices"

	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/schema"
	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/store"
)

type CloneRequest struct {
	TargetNodeID, RefFramework, RefExternalID, CreateNewCoreLabel, ParentID, ParentRelType, SoIHID string
	OverwriteNonNull                                                                               bool
}

func Clone(s *State, u *User, q CloneRequest) (*Result, error) {
	c, e := begin(s, u, "sstpa.reference", q.SoIHID)
	if e != nil || u.Role == store.Admin {
		return nil, ErrForbidden
	}
	ref := s.Reference.Nodes[q.RefFramework+":"+q.RefExternalID]
	if ref == nil {
		return nil, ErrNotFound
	}
	n := s.Node(q.TargetNodeID)
	if q.CreateNewCoreLabel != "" {
		par := s.Node(q.ParentID)
		if par == nil {
			return nil, ErrNotFound
		}
		rel := q.ParentRelType
		if rel == "" {
			for _, t := range []string{"HAS_ELEMENT", "HAS_CONTROL", "HAS_COUNTERMEASURE", "HAS_HAZARD", "USES_ATTACK", "HAS_SYSTEM", "PARENTS"} {
				if _, ok := schema.Match(par.Label, t, q.CreateNewCoreLabel); ok {
					rel = t
					break
				}
			}
		}
		v := Create{Label: q.CreateNewCoreLabel, ParentID: par.ID, ParentRelType: rel}
		if v.Label == "Attack" && rel == "" {
			v.ParentID = ""
			c.soi = par.SoI
		}
		n, e = c.create(v)
		if e != nil {
			return nil, e
		}
		if v.Label == "Attack" && rel == "" {
			s.Link(n.ID, "EXPLOITS", par.ID, nil)
		}
	}
	if n == nil {
		return nil, ErrNotFound
	}
	if !slices.Contains(schema.CloneRules[n.Label], ref.Label) {
		return nil, errors.New("unauthorized reference clone")
	}
	for k, v := range map[string]string{"Name": "Name", "ShortDescription": "ShortDescription", "LongDescription": "LongDescription", "ReferenceID": "ExternalID", "ReferenceFramework": "FrameworkName", "ReferenceURL": "SourceURI"} {
		if n.Label == "SecurityControl" && (k == "ShortDescription" || k == "LongDescription") {
			continue
		}
		if ref.Properties[v] != nil && (q.OverwriteNonNull || n.Properties[k] == nil || k == "Name" && (n.Name() == "New" || n.Name() == "Null")) {
			n.Properties[k] = ref.Properties[v]
		}
	}
	if len(s.Edges(n.ID, "REFERENCES", ref.ID)) == 0 {
		s.Link(n.ID, "REFERENCES", ref.ID, nil)
	}
	return c.finish()
}
