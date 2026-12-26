// Package store supplies isolated transaction snapshots to the domain engine.
package store

import (
	"context"
	"crypto/sha512"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/schema"
)

type Props = map[string]any

const (
	Root     = "ROOT_ADMIN"
	Admin    = "ADMIN"
	UserRole = "USER"
	Tools    = "SSTPA Tools"
	Active   = "ACTIVE"
)

var ErrMailbox = errors.New("mailbox unavailable")
var ErrReadOnly = errors.New("reference graph is read-only")

type GraphStore interface {
	RunTx(context.Context, func(*State) error) error
	Snapshot(context.Context) (*State, error)
	Driver() string
	Version() string
	Close(context.Context) error
}
type Node struct {
	ID         string `json:"id"`
	HID        string `json:"hid"`
	UUID       string `json:"uuid"`
	Label      string `json:"label"`
	SoI        string `json:"soiHID"`
	Properties Props  `json:"properties"`
}
type Relationship struct {
	ID         string `json:"id"`
	Source     string `json:"sourceId"`
	Target     string `json:"targetId"`
	Type       string `json:"type"`
	Properties Props  `json:"properties"`
}
type Graph struct {
	Nodes         map[string]*Node
	Relationships map[string]*Relationship
}
type User struct {
	UUID          string `json:"uuid"`
	UserName      string `json:"userName"`
	DisplayName   string `json:"displayName"`
	Email         string `json:"email"`
	Role          string `json:"role"`
	IsAdmin       bool   `json:"isAdmin"`
	Status        string `json:"status"`
	Created       string `json:"created"`
	LastTouch     string `json:"lastTouch"`
	DisenrolledAt string `json:"disenrolledAt,omitempty"`
	DisenrolledBy string `json:"disenrolledBy,omitempty"`
}
type Mailbox struct {
	MailboxID, Owner, OwnerEmail, Created, LastTouch string
	UnreadCount                                      int
}
type Message struct {
	ID               string   `json:"messageId"`
	UUID             string   `json:"uuid"`
	Subject          string   `json:"subject"`
	Body             string   `json:"body"`
	Type             string   `json:"messageType"`
	SentAt           string   `json:"sentAt"`
	ReadAt           string   `json:"readAt,omitempty"`
	DeletedAt        string   `json:"deletedAt,omitempty"`
	Sender           string   `json:"sender"`
	SenderEmail      string   `json:"senderEmail"`
	Recipient        string   `json:"recipient"`
	RecipientEmail   string   `json:"recipientEmail"`
	HIDs             []string `json:"relatedNodeHIDs"`
	Types            []string `json:"relatedRelationshipTypes"`
	CommitID         string   `json:"commitId,omitempty"`
	Read             bool     `json:"isRead"`
	Deleted          bool     `json:"isDeleted"`
	ReplyTo          string   `json:"replyTo,omitempty"`
	RequiresApproval bool     `json:"requiresApproval"`
	ApprovalStatus   string   `json:"approvalStatus"`
}
type State struct {
	Graph
	Reference, Example Graph
	Users              map[string]*User
	Passwords          map[string]string
	Mailboxes          map[string]*Mailbox
	Messages           map[string]*Message
	Product, Help      Props
	Revision           int64
	Protection         map[string][3]string
	Counters           map[string]int
}

func NewGraph() Graph { return Graph{map[string]*Node{}, map[string]*Relationship{}} }
func Empty() *State {
	return &State{Graph: NewGraph(), Reference: NewGraph(), Example: NewGraph(), Users: map[string]*User{}, Passwords: map[string]string{}, Mailboxes: map[string]*Mailbox{}, Messages: map[string]*Message{}, Protection: map[string][3]string{}, Counters: map[string]int{}}
}

func Now() string         { return time.Now().UTC().Format(time.RFC3339Nano) }
func ID() string          { return uuid.NewString() }
func String(x any) string { v, _ := x.(string); return v }
func Int(x any) int {
	switch v := x.(type) {
	case int:
		return v
	case int64:
		return int(v)
	case float64:
		return int(v)
	}
	return 0
}

func (n *Node) S(k string) string {
	if n == nil {
		return ""
	}
	return String(n.Properties[k])
}

func (n *Node) Name() string { return n.S("Name") }
func (g Graph) Node(id string) *Node {
	if id == "" {
		return nil
	}
	if n := g.Nodes[id]; n != nil {
		return n
	}
	for _, n := range g.Nodes {
		if n.UUID == id {
			return n
		}
	}
	return nil
}

func (g Graph) List(label, soi string) []*Node {
	out := []*Node{}
	for _, n := range g.Nodes {
		if (label == "" || n.Label == label) && (soi == "" || n.SoI == soi) {
			out = append(out, n)
		}
	}
	slices.SortFunc(out, func(a, b *Node) int { return strings.Compare(a.ID, b.ID) })
	return out
}

func (g Graph) Edges(src, typ, dst string) []*Relationship {
	out := []*Relationship{}
	for _, r := range g.Relationships {
		if (src == "" || r.Source == src) && (dst == "" || r.Target == dst) && (typ == "" || r.Type == typ) {
			out = append(out, r)
		}
	}
	slices.SortFunc(out, func(a, b *Relationship) int {
		return strings.Compare(a.Source+" "+a.Type+" "+a.Target+" "+a.ID, b.Source+" "+b.Type+" "+b.Target+" "+b.ID)
	})
	return out
}

func (g Graph) First(src, typ string) *Node {
	for _, r := range g.Edges(src, typ, "") {
		if n := g.Nodes[r.Target]; n != nil {
			return n
		}
	}
	return nil
}

func (g Graph) Link(a, t, b string, p Props) *Relationship {
	values := schema.Defaults(schema.RelProperties[t])
	maps.Copy(values, p)
	e := &Relationship{ID(), a, b, t, values}
	g.Relationships[e.ID] = e
	return e
}

func (s *State) Next(label, index string) string {
	key := schema.Labels[label].Prefix + "_" + index + "_"
	seq := s.Counters[key]
	if seq == 0 {
		for id := range s.Nodes {
			if strings.HasPrefix(id, key) {
				seq = max(seq, schema.Sequence(id))
			}
		}
	}
	s.Counters[key] = seq + 1
	return schema.HID(label, index, seq+1)
}

func (s *State) NextSystem() string {
	maxIndex := s.Counters["SYS"]
	for _, n := range s.List("System", "") {
		v, _ := strconv.Atoi(schema.Index(n.HID))
		maxIndex = max(maxIndex, v)
	}
	s.Counters["SYS"] = maxIndex + 1
	return strconv.Itoa(maxIndex + 1)
}

func (s *State) Add(label, hid string, p Props, u *User) *Node {
	v := schema.Defaults(schema.Labels[label].Properties)
	now := Now()
	id := ID()
	maps.Copy(v, Props{"HID": hid, "uuid": id, "TypeName": label, "Owner": u.UserName, "Creator": u.UserName, "OwnerEmail": u.Email, "CreatorEmail": u.Email, "Created": now, "LastTouch": now, "VersionID": "7.0"})
	if strings.HasPrefix(label, "Gsn") {
		v[label[3:]+"ID"] = schema.Sequence(hid)
	}
	maps.Copy(v, p)
	soi := schema.HID("System", schema.Index(hid), 0)
	if label == "Project" || label == "Sandbox" || schema.Index(hid) == "null" {
		soi = ""
	}
	n := &Node{hid, hid, String(v["uuid"]), label, soi, v}
	s.Nodes[hid] = n
	return n
}

func Hash(password string) string {
	h := sha512.Sum384([]byte(password))
	return hex.EncodeToString(h[:])
}

func (s *State) Authenticate(name, pw string) bool {
	u := s.Users[name]
	return u != nil && u.Status == Active && subtle.ConstantTimeCompare([]byte(s.Passwords[name]), []byte(Hash(pw))) == 1
}

func (s *State) Enroll(name, display, email, pw, role string) (*User, error) {
	if strings.TrimSpace(name) == "" || pw == "" || email == "" || name == Tools || !slices.Contains([]string{UserRole, Admin, Root}, role) {
		return nil, errors.New("invalid account")
	}
	for _, u := range s.Users {
		if strings.EqualFold(u.UserName, name) || strings.EqualFold(u.Email, email) || role == Root && u.Role == Root {
			return nil, errors.New("account already exists")
		}
	}
	now := Now()
	u := &User{UUID: ID(), UserName: name, DisplayName: display, Email: email, Role: role, IsAdmin: role != UserRole, Status: Active, Created: now, LastTouch: now}
	s.Users[name] = u
	s.Passwords[name] = Hash(pw)
	s.Mailboxes[name] = &Mailbox{ID(), name, email, now, now, 0}
	return u, s.Send(&Message{Sender: Tools, Recipient: name, Subject: "Welcome to SSTPA Tools", Body: "Open FireSat to explore the example project.", Type: "SYSTEM"})
}

func (s *State) Send(m *Message) error {
	box := s.Mailboxes[m.Recipient]
	from := s.Mailboxes[m.Sender]
	if box == nil || from == nil {
		return fmt.Errorf("mailbox unavailable for %s", m.Recipient)
	}
	m.ID = ID()
	m.UUID = m.ID
	m.SentAt = Now()
	m.SenderEmail = from.OwnerEmail
	m.RecipientEmail = box.OwnerEmail
	m.ApprovalStatus = "NOT_APPLICABLE"
	box.LastTouch = m.SentAt
	box.UnreadCount++
	s.Messages[m.ID] = m
	return nil
}

func (s *State) Recount() {
	for _, b := range s.Mailboxes {
		b.UnreadCount = 0
	}
	for _, m := range s.Messages {
		if b := s.Mailboxes[m.Recipient]; b != nil && !m.Read && !m.Deleted {
			b.UnreadCount++
		}
	}
}

func Copy[T any](v T) (T, error) {
	var out T
	// Preserve concrete integer values, especially saturated int64 route counts.
	switch x := any(v).(type) {
	case Graph:
		g, err := copyGraph(x)
		if err != nil {
			return out, err
		}
		return any(g).(T), nil
	case *State:
		y := *x
		var err error
		if y.Graph, err = copyGraph(x.Graph); err != nil {
			return out, err
		}
		if y.Reference, err = copyGraph(x.Reference); err != nil {
			return out, err
		}
		if y.Example, err = copyGraph(x.Example); err != nil {
			return out, err
		}
		if y.Product, err = copyProperties(x.Product); err != nil {
			return out, err
		}
		if y.Help, err = copyProperties(x.Help); err != nil {
			return out, err
		}
		y.Users = copyRecords(x.Users)
		y.Mailboxes = copyRecords(x.Mailboxes)
		y.Messages = copyRecords(x.Messages)
		for _, m := range y.Messages {
			m.Types = slices.Clone(m.Types)
			m.HIDs = slices.Clone(m.HIDs)
		}
		y.Passwords = maps.Clone(x.Passwords)
		y.Counters = maps.Clone(x.Counters)
		y.Protection = maps.Clone(x.Protection)
		return any(&y).(T), nil
	}
	b, e := json.Marshal(v)
	if e != nil {
		return out, e
	}
	e = json.Unmarshal(b, &out)
	return out, e
}

func copyRecords[T any](src map[string]*T) map[string]*T {
	dst := make(map[string]*T, len(src))
	for k, v := range src {
		if v != nil {
			tmp := *v
			dst[k] = &tmp
		}
	}
	return dst
}

func copyProperties(src Props) (Props, error) {
	dst := maps.Clone(src)
	for k, v := range src {
		switch v.(type) {
		case string, bool, int, int64, float64, nil:
			continue
		}
		b, err := json.Marshal(v)
		if err != nil {
			return nil, err
		}
		var tmp any
		if err = json.Unmarshal(b, &tmp); err != nil {
			return nil, err
		}
		dst[k] = tmp
	}
	return dst, nil
}

func copyGraph(src Graph) (Graph, error) {
	dst := Graph{Nodes: copyRecords(src.Nodes), Relationships: copyRecords(src.Relationships)}
	var err error
	for _, n := range dst.Nodes {
		if n.Properties, err = copyProperties(n.Properties); err != nil {
			return Graph{}, err
		}
	}
	for _, r := range dst.Relationships {
		if r.Properties, err = copyProperties(r.Properties); err != nil {
			return Graph{}, err
		}
	}
	return dst, nil
}
