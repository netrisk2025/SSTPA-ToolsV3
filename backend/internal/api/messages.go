package api

import (
	"errors"
	"slices"
	"strings"

	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/engine"
	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/store"
)

func adminPath(r *request) bool { return strings.HasPrefix(r.URL.Path, "/api/admin/") }
func accessible(r *request, m *store.Message) bool {
	return m != nil && (adminPath(r) || !m.Deleted && (m.Sender == r.user.UserName || m.Recipient == r.user.UserName))
}

func messages(r *request) (any, error) {
	items := []*store.Message{}
	for _, m := range r.Messages {
		if !accessible(r, m) || m.Deleted && r.q("showDeleted") != "true" || r.q("type") != "" && m.Type != r.q("type") || r.q("unreadOnly") == "true" && (m.Read || !adminPath(r) && m.Recipient != r.user.UserName) {
			continue
		}
		if who := r.q("userName"); who != "" && m.Sender != who && m.Recipient != who {
			continue
		}
		items = append(items, m)
	}
	key := func(m *store.Message) string {
		switch strings.ToLower(r.q("sortBy")) {
		case "subject":
			return strings.ToLower(m.Subject)
		case "sender":
			return m.Sender
		case "hid":
			return strings.Join(m.HIDs, ",")
		}
		return m.SentAt
	}
	slices.SortFunc(items, func(a, b *store.Message) int {
		v := strings.Compare(key(a), key(b))
		if v == 0 {
			v = strings.Compare(a.ID, b.ID)
		}
		if r.q("order") == "asc" {
			return v
		}
		return -v
	})
	return P{"items": page(r, items, 100), "total": len(items)}, nil
}

func unread(r *request) (any, error) {
	n := r.Mailboxes[r.user.UserName].UnreadCount
	return P{"count": n, "unreadCount": n}, nil
}

func message(r *request) (any, error) {
	m := r.Messages[r.param("messageId")]
	if !accessible(r, m) {
		return nil, engine.ErrNotFound
	}
	chain := []*store.Message{}
	for x := r.Messages[m.ReplyTo]; accessible(r, x) && len(chain) < 100; x = r.Messages[x.ReplyTo] {
		chain = append(chain, x)
	}
	return struct {
		*store.Message
		Chain []*store.Message `json:"replyChain"`
	}{m, chain}, nil
}

func sendMessage(r *request) (any, error) {
	var q store.Message
	if e := r.body(&q); e != nil {
		return nil, e
	}
	m := &store.Message{Sender: r.user.UserName, Recipient: q.Recipient, Subject: q.Subject, Body: q.Body, Type: "DIRECT", HIDs: q.HIDs}
	if id := r.param("messageId"); id != "" {
		parent := r.Messages[id]
		if !accessible(r, parent) {
			return nil, engine.ErrNotFound
		}
		m.ReplyTo = id
		m.Recipient = parent.Sender
		if m.Recipient == m.Sender {
			m.Recipient = parent.Recipient
		}
		if m.Subject == "" {
			m.Subject = "Re: " + parent.Subject
		}
		if len(m.HIDs) == 0 {
			m.HIDs = parent.HIDs
		}
	}
	if strings.TrimSpace(m.Subject) == "" || strings.TrimSpace(m.Body) == "" {
		return nil, errors.New("subject and body required")
	}
	if u := r.Users[m.Recipient]; u == nil || u.Status != store.Active {
		return nil, engine.ErrNotFound
	}
	for _, id := range m.HIDs {
		if r.Nodes[id] == nil {
			return nil, errors.New("unknown related node")
		}
	}
	return m, r.Send(m)
}

func transferMessage(m *store.Message, from string, dest *store.User) {
	if m.Recipient == from {
		m.Recipient = dest.UserName
		m.RecipientEmail = dest.Email
	}
	if m.Sender == from {
		m.Sender = dest.UserName
		m.SenderEmail = dest.Email
	}
}

func messageAction(r *request) (any, error) {
	m := r.Messages[r.param("messageId")]
	if !accessible(r, m) {
		return nil, engine.ErrNotFound
	}
	switch {
	case strings.HasSuffix(r.URL.Path, "/read"):
		if m.Recipient != r.user.UserName {
			return nil, engine.ErrForbidden
		}
		if !m.Read {
			m.Read = true
			m.ReadAt = store.Now()
		}
	case strings.HasSuffix(r.URL.Path, "/restore"):
		m.Deleted = false
		m.DeletedAt = ""
	case strings.HasSuffix(r.URL.Path, "/transfer"):
		var q disposition
		if e := r.body(&q); e != nil {
			return nil, e
		}
		u := q.destination(r)
		if u == nil {
			return nil, engine.ErrForbidden
		}
		if q.FromUserName == "" {
			q.FromUserName = m.Recipient
		}
		transferMessage(m, q.FromUserName, u)
	default:
		hard := r.q("hard") == "true"
		if (hard || m.Type == "SYSTEM") && r.user.Role != store.Root {
			return nil, engine.ErrForbidden
		}
		if hard && adminPath(r) {
			delete(r.Messages, m.ID)
		} else {
			m.Deleted = true
			m.DeletedAt = store.Now()
		}
	}
	r.Recount()
	return m, nil
}
