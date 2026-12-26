package store

import (
	"context"
	"reflect"
)

// Expose stewardship records as native nodes and relationships alongside
// engineering data. The revision snapshot remains the transaction boundary.
func persistPartitions(ctx context.Context, tx transaction, old, s *State, initial bool) error {
	run := func(q string, rows []Props) error {
		if len(rows) == 0 {
			return nil
		}
		_, e := query(ctx, tx, "UNWIND $rows AS row "+q, Props{"rows": rows})
		return e
	}
	accounts, mailboxes, messages, removed := []Props{}, []Props{}, []Props{}, []Props{}
	for name, u := range s.Users {
		if reflect.DeepEqual(old.Users[name], u) && old.Passwords[name] == s.Passwords[name] {
			continue
		}
		label := "User"
		if u.Role == Root {
			label = "RootAdmin"
		}
		p := Props{"uuid": u.UUID, "UserName": name, "Password": s.Passwords[name], "DisplayName": u.DisplayName, "Email": u.Email, "CreateDate": u.Created, "AccountStatus": u.Status, "LastTouch": u.LastTouch, "DisenrolledAt": u.DisenrolledAt, "DisenrolledBy": u.DisenrolledBy}
		if u.Role != Root {
			p["IsAdmin"] = u.IsAdmin
		}
		accounts = append(accounts, Props{"label": label, "id": "account:" + u.UUID, "p": p})
	}
	for name, b := range s.Mailboxes {
		if reflect.DeepEqual(old.Mailboxes[name], b) {
			continue
		}
		owner := ""
		if u := s.Users[name]; u != nil {
			owner = "account:" + u.UUID
		}
		mailboxes = append(mailboxes, Props{"id": "mailbox:" + b.MailboxID, "user": owner, "p": Props{"MailboxID": b.MailboxID, "Owner": name, "OwnerEmail": b.OwnerEmail, "UnreadCount": b.UnreadCount, "Created": b.Created, "LastTouch": b.LastTouch}})
	}
	for id, m := range s.Messages {
		if reflect.DeepEqual(old.Messages[id], m) {
			continue
		}
		b := s.Mailboxes[m.Recipient]
		if b == nil {
			return ErrMailbox
		}
		p := Props{"uuid": id, "MessageID": id, "Subject": m.Subject, "Body": m.Body, "MessageType": m.Type, "SentAt": m.SentAt, "ReadAt": m.ReadAt, "DeletedAt": m.DeletedAt, "Sender": m.Sender, "SenderEmail": m.SenderEmail, "Recipient": m.Recipient, "RecipientEmail": m.RecipientEmail, "RelatedNodeHIDs": m.HIDs, "RelatedRelationshipTypes": m.Types, "CommitID": m.CommitID, "IsRead": m.Read, "IsDeleted": m.Deleted, "RequiresApproval": m.RequiresApproval, "ApprovalStatus": m.ApprovalStatus}
		messages = append(messages, Props{"id": "message:" + id, "p": p, "reply": "message:" + m.ReplyTo, "box": "mailbox:" + b.MailboxID})
	}
	for id := range old.Messages {
		if s.Messages[id] == nil {
			removed = append(removed, Props{"id": "message:" + id})
		}
	}
	if e := run("MERGE (u:SSTPARecord {_key:row.id}) SET u:$(row.label), u += row.p", accounts); e != nil {
		return e
	}
	if e := run("MERGE (m:SSTPARecord:Mailbox {_key:row.id}) SET m += row.p WITH row,m MATCH (u:SSTPARecord {_key:row.user}) MERGE (u)-[:OWNS_MAILBOX]->(m)", mailboxes); e != nil {
		return e
	}
	if e := run("MATCH (m:SSTPARecord:Message {_key:row.id}) DETACH DELETE m", removed); e != nil {
		return e
	}
	if e := run("MERGE (m:SSTPARecord:Message {_key:row.id}) SET m += row.p WITH row,m OPTIONAL MATCH ()-[old:HAS_MESSAGE]->(m) DELETE old WITH row,m MATCH (b:SSTPARecord:Mailbox {_key:row.box}) MERGE (b)-[:HAS_MESSAGE]->(m)", messages); e != nil {
		return e
	}
	if e := run("MATCH (m:SSTPARecord {_key:row.id}), (p:SSTPARecord {_key:row.reply}) MERGE (m)-[:REPLY_TO]->(p)", messages); e != nil {
		return e
	}
	if e := run("MATCH (m:SSTPARecord {_key:row.id}) UNWIND row.p.RelatedNodeHIDs AS hid MATCH (n:Core {HID:hid}) MERGE (m)-[:RELATES_TO]->(n)", messages); e != nil {
		return e
	}
	if initial {
		_, e := query(ctx, tx, "MERGE (p:Product:SSTPARecord {_key:'product'}) SET p.version=$version, p.build=$build, p.license=$license, p.releaseDate=$release UNWIND $components AS c MERGE (n:ThirdPartyComponent {name:c.name}) SET n += c MERGE (p)-[:INCLUDES_COMPONENT]->(n)", Props{"version": s.Product["version"], "build": s.Product["build"], "license": s.Product["license"], "release": s.Product["releaseDate"], "components": s.Product["thirdPartyComponents"]})
		return e
	}
	return nil
}
