package api

import (
	"errors"
	"maps"
	"slices"
	"strings"

	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/engine"
	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/store"
)

func users(r *request) (any, error) {
	list := []*store.User{}
	for _, name := range slices.Sorted(maps.Keys(r.Users)) {
		u := r.Users[name]
		if u.Status == "DISENROLLED" && r.q("showDisenrolled") != "true" || r.q("role") != "" && r.q("role") != u.Role || r.q("status") != "" && r.q("status") != u.Status || !strings.Contains(strings.ToLower(u.DisplayName+" "+name+" "+u.Email), strings.ToLower(r.q("q"))) {
			continue
		}
		list = append(list, u)
	}
	size := max(1, r.num("pageSize", 50, 500))
	start := min(len(list), (max(1, r.num("page", 1, 1000000))-1)*size)
	return P{"items": list[start:min(len(list), start+size)], "total": len(list)}, nil
}

func addUser(r *request) (any, error) {
	var q credentials
	if e := r.body(&q); e != nil {
		return nil, e
	}
	if q.Role == "" {
		q.Role = store.UserRole
	}
	if q.IsAdmin != nil && *q.IsAdmin {
		q.Role = store.Admin
	}
	if q.Role == store.Root || q.Role == store.Admin && !r.Authenticate(r.user.UserName, q.AdminPassword) {
		return nil, engine.ErrForbidden
	}
	return r.Enroll(q.UserName, q.DisplayName, q.Email, q.Password, q.Role)
}

func target(r *request) (*store.User, error) {
	u := r.Users[r.param("userName")]
	if u == nil {
		return nil, engine.ErrNotFound
	}
	if u.Role == store.Root || u.Role == store.Admin && r.user.Role != store.Root || u.Status == "DISENROLLED" {
		return nil, engine.ErrForbidden
	}
	return u, nil
}

func patchUser(r *request) (any, error) {
	var q credentials
	if e := r.body(&q); e != nil {
		return nil, e
	}
	if q.NewPassword == "" {
		q.NewPassword = q.Password
	}
	if r.user.UserName == r.param("userName") && r.user.Role == store.Root && q.NewPassword != "" && r.Authenticate(r.user.UserName, q.AdminPassword) {
		r.Passwords[r.user.UserName] = store.Hash(q.NewPassword)
		return r.user, nil
	}
	u, e := target(r)
	if e != nil {
		return nil, e
	}
	if q.DisplayName != "" {
		u.DisplayName = q.DisplayName
	}
	if q.NewPassword != "" {
		r.Passwords[u.UserName] = store.Hash(q.NewPassword)
	}
	if q.Action == "suspend" {
		q.Status = "SUSPENDED"
	} else if q.Action == "reinstate" {
		q.Status = store.Active
	}
	if q.Status != "" {
		if q.Status != store.Active && q.Status != "SUSPENDED" {
			return nil, errors.New("invalid status")
		}
		u.Status = q.Status
	}
	if q.IsAdmin != nil {
		q.Role = store.UserRole
		if *q.IsAdmin {
			q.Role = store.Admin
		}
	}
	if q.Role != "" && q.Role != u.Role {
		if q.Role == store.Admin {
			if !r.Authenticate(r.user.UserName, q.AdminPassword) {
				return nil, engine.ErrForbidden
			}
			for _, n := range r.Nodes {
				if n.S("Owner") == u.UserName {
					return nil, errors.New("transfer owned data before promotion")
				}
			}
		} else if q.Role != store.UserRole {
			return nil, engine.ErrForbidden
		}
		u.Role = q.Role
		u.IsAdmin = u.Role == store.Admin
	}
	old := u.UserName
	if q.NewUserName == "" {
		q.NewUserName = q.UserName
	}
	if q.NewUserName != "" && q.NewUserName != old {
		if r.user.Role != store.Root || r.Users[q.NewUserName] != nil || q.NewUserName == store.Tools {
			return nil, engine.ErrForbidden
		}
		u.UserName = q.NewUserName
		r.Users[u.UserName] = u
		r.Mailboxes[u.UserName] = r.Mailboxes[old]
		r.Passwords[u.UserName] = r.Passwords[old]
		delete(r.Users, old)
		delete(r.Mailboxes, old)
		delete(r.Passwords, old)
	}
	if q.Email != "" {
		for _, other := range r.Users {
			if other != u && strings.EqualFold(other.Email, q.Email) {
				return nil, engine.ErrConflict
			}
		}
		u.Email = q.Email
	}
	u.LastTouch = store.Now()
	box := r.Mailboxes[u.UserName]
	box.Owner = u.UserName
	box.OwnerEmail = u.Email
	box.LastTouch = u.LastTouch
	for _, n := range r.Nodes {
		for _, field := range []string{"Owner", "Creator"} {
			if n.S(field) == old && (n.S(field+"Email") != u.Email || old != u.UserName) {
				n.Properties[field] = u.UserName
				n.Properties[field+"Email"] = u.Email
				n.Properties["LastTouch"] = u.LastTouch
			}
		}
	}
	for _, m := range r.Messages {
		if m.Sender == old {
			m.Sender = u.UserName
			m.SenderEmail = u.Email
		}
		if m.Recipient == old {
			m.Recipient = u.UserName
			m.RecipientEmail = u.Email
		}
	}
	return u, nil
}

func summary(r *request, name string) P {
	counts := map[string]int{}
	nodes, boxes, msgs := 0, 0, 0
	for _, n := range r.Nodes {
		if n.S("Owner") == name {
			if n.Label == "Sandbox" {
				boxes++
			} else {
				nodes++
				counts[n.Label]++
			}
		}
	}
	for _, m := range r.Messages {
		if !m.Deleted && (m.Recipient == name || m.Sender == name) {
			msgs++
		}
	}
	return P{"ownedNodes": nodes, "byType": counts, "sandboxes": boxes, "messages": msgs}
}

func owned(r *request) (any, error) {
	name := r.param("userName")
	if r.Users[name] == nil {
		return nil, engine.ErrNotFound
	}
	return summary(r, name), nil
}

type disposition struct {
	FromUserName, ToUserName, SourceUserName, DestinationUserName, TargetUserName, UserName, MessageDisposition, Type string
	NodeHIDs, NodeTypes, MessageIDs                                                                                   []string
	Confirm                                                                                                           bool
}

func (q disposition) destination(r *request) *store.User {
	for _, key := range []string{q.ToUserName, q.DestinationUserName, q.TargetUserName, q.UserName} {
		if key == "" {
			continue
		}
		if u := r.Users[key]; u != nil && u.Status == store.Active && u.Role == store.UserRole {
			return u
		}
		break
	}
	return nil
}

func transfer(r *request) (any, error) {
	var q disposition
	if e := r.body(&q); e != nil {
		return nil, e
	}
	if q.FromUserName == "" {
		q.FromUserName = q.SourceUserName
	}
	dest := q.destination(r)
	if dest == nil || dest.UserName == q.FromUserName || r.Users[q.FromUserName] == nil {
		return nil, engine.ErrForbidden
	}
	req := engine.CommitRequest{ToolID: "sstpa.admin"}
	for _, n := range r.Nodes {
		if n.Label == "Sandbox" || n.S("Owner") != q.FromUserName || q.Type != "" && n.Label != q.Type || len(q.NodeTypes) > 0 && !slices.Contains(q.NodeTypes, n.Label) || len(q.NodeHIDs) > 0 && !slices.Contains(q.NodeHIDs, n.ID) {
			continue
		}
		req.UpdateNodes = append(req.UpdateNodes, engine.Edit{ID: n.ID, NewOwner: dest.UserName})
	}
	if len(req.UpdateNodes) == 0 {
		return nil, engine.ErrNotFound
	}
	res, e := engine.Commit(r.State, r.user, req)
	if e != nil {
		return nil, e
	}
	return P{"transferred": len(req.UpdateNodes), "commit": res}, nil
}

func disenroll(r *request) (any, error) {
	u, e := target(r)
	if e != nil {
		return nil, e
	}
	var q disposition
	if e = r.body(&q); e != nil {
		return nil, e
	}
	if !q.Confirm {
		return nil, errors.New("confirmation required")
	}
	counts := summary(r, u.UserName)
	if counts["ownedNodes"] != 0 {
		return nil, errors.New("transfer all owned data first")
	}
	if counts["sandboxes"] != 0 {
		return nil, errors.New("transfer or remove all sandboxes first")
	}
	dest := q.destination(r)
	export := []*store.Message{}
	for _, m := range r.Messages {
		if m.Deleted || m.Recipient != u.UserName && m.Sender != u.UserName {
			continue
		}
		switch strings.ToUpper(q.MessageDisposition) {
		case "TRANSFER", "TRANSFER_ALL":
			if dest == nil || u == dest {
				return nil, engine.ErrForbidden
			}
			transferMessage(m, u.UserName, dest)
		case "EXPORT", "DELETE", "DELETE_ALL":
			if m.Type == "SYSTEM" && r.user.Role != store.Root {
				return nil, engine.ErrForbidden
			}
			if strings.EqualFold(q.MessageDisposition, "export") {
				export = append(export, m)
			}
			m.Deleted = true
			m.DeletedAt = store.Now()
		default:
			return nil, errors.New("message disposition required")
		}
	}
	r.Recount()
	u.Status = "DISENROLLED"
	u.DisenrolledAt = store.Now()
	u.DisenrolledBy = r.user.UserName
	u.LastTouch = u.DisenrolledAt
	delete(r.Passwords, u.UserName)
	return P{"user": u, "export": export}, nil
}

func sandboxes(r *request) (any, error) {
	items := r.List("Sandbox", "")
	items = slices.DeleteFunc(items, func(n *store.Node) bool { return r.q("userName") != "" && n.S("Owner") != r.q("userName") })
	return P{"items": page(r, items, 100), "total": len(items)}, nil
}

func sandboxAction(r *request) (any, error) {
	n := r.Nodes[r.param("hid")]
	if n == nil || n.Label != "Sandbox" {
		return nil, engine.ErrNotFound
	}
	ids := sandboxIDs(r.State, n.ID)
	if r.Method == "DELETE" {
		for id := range ids {
			delete(r.Nodes, id)
			delete(r.Protection, id)
		}
		for id, edge := range r.Relationships {
			if ids[edge.Source] || ids[edge.Target] {
				delete(r.Relationships, id)
			}
		}
		return P{"deleted": len(ids)}, nil
	}
	var q disposition
	if e := r.body(&q); e != nil {
		return nil, e
	}
	dest := q.destination(r)
	if dest == nil {
		return nil, engine.ErrForbidden
	}
	return engine.Commit(r.State, r.user, engine.CommitRequest{ToolID: "sstpa.admin", UpdateNodes: []engine.Edit{{ID: n.ID, NewOwner: dest.UserName}}})
}
