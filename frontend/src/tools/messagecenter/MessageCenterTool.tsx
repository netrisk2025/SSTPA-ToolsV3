import { PenLine, RotateCw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { MessageItem } from "@/types/models";
import { api, ApiError, type MessageQuery } from "@/api/client";
import { useMessage, useMessages } from "@/api/queries";
import { getToolManifest } from "@/domain/manifests";
import { useWorkspaceStore } from "@/store/useWorkspaceStore";
import { ToolShell } from "@/components/shell/ToolShell";
import { Badge, Button, ConfirmDialog, EmptyState, IconButton, Input, Modal, Select, Textarea } from "@/components/ui/Primitives";
import { DataTable, errorText, formatDate, HidLink, Loading, matches, plural, SearchField, useAction, type Column, type SortState, type ToolProps } from "../assets/toolkit";
import "./messagecenter.css";

const manifest = getToolManifest("messagecenter")!;
const PAGE = 200;
/** Columns the Backend can order; the others are ordered over the loaded rows. */
const SERVER_SORT: Record<string, string> = { subject: "subject", sent: "datetime", hid: "hid", sender: "sender" };

const MAILBOXES = [
  { value: "inbox", label: "Inbox" },
  { value: "sent", label: "Sent" },
] as const;
type Mailbox = (typeof MAILBOXES)[number]["value"];

export function MessageCenterTool({ context, onOpenNode }: ToolProps) {
  const { userName, role } = context.user;
  const [mailbox, setMailbox] = useState<Mailbox>("inbox");
  const [sort, setSort] = useState<SortState>({ column: "sent", descending: true });
  const [type, setType] = useState<NonNullable<MessageQuery["type"]>>("");
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [selected, setSelected] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);

  const list = useMessages({
    limit,
    type: type || undefined,
    sortBy: SERVER_SORT[sort.column] ?? "datetime",
    order: SERVER_SORT[sort.column] && !sort.descending ? "asc" : "desc",
  });
  const mine = mailbox === "inbox" ? "recipient" : "sender";
  const rows = useMemo(() => {
    const visible = (list.data ?? []).filter(
      (item) => item[mine] === userName && matches(search, item.subject, item.sender, item.recipient, item.body, ...(item.relatedNodeHIDs ?? [])),
    );
    if (SERVER_SORT[sort.column]) return visible;
    const key = (item: MessageItem) => (sort.column === "recipient" ? item.recipient : sort.column === "type" ? item.messageType : String(item.isRead));
    return visible.sort((a, b) => key(a).localeCompare(key(b)) * (sort.descending ? -1 : 1));
  }, [list.data, mine, userName, search, sort]);
  const unread = (list.data ?? []).filter((item) => item.recipient === userName && !item.isRead).length;
  const correspondents = useMemo(
    () => [...new Set((list.data ?? []).flatMap((item) => [item.sender, item.recipient]))].filter((name) => name && name !== userName).sort(),
    [list.data, userName],
  );

  const columns: Column<MessageItem>[] = [
    { id: "subject", header: "Subject", sort: (m) => m.subject, cell: (m) => m.subject },
    { id: "sent", header: "DateTime", sort: (m) => m.sentAt, cell: (m) => formatDate(m.sentAt) },
    {
      id: "hid",
      header: "HID",
      sort: (m) => m.relatedNodeHIDs?.[0] ?? "",
      cell: (m) => {
        const [first, ...others] = m.relatedNodeHIDs ?? [];
        return (
          first && (
            <span className="tk-inline tk-nowrap">
              <HidLink hid={first} onOpen={onOpenNode} />
              {others.length > 0 && <span className="ui-muted">+{others.length}</span>}
            </span>
          )
        );
      },
    },
    mailbox === "inbox"
      ? { id: "sender", header: "Sender", sort: (m) => m.sender, cell: (m) => m.sender }
      : { id: "recipient", header: "Recipient", sort: (m) => m.recipient, cell: (m) => m.recipient },
    { id: "type", header: "Type", sort: (m) => m.messageType, cell: (m) => <span className="ui-mono">{m.messageType}</span> },
    { id: "read", header: "Status", sort: (m) => String(m.isRead), cell: (m) => (m.isRead ? "Read" : <Badge tone="accent">Unread</Badge>) },
  ];

  return (
    <ToolShell
      manifest={manifest}
      context={context}
      modes={[...MAILBOXES]}
      mode={mailbox}
      onModeChange={(next) => {
        setMailbox(next);
        setSelected(null);
        if (sort.column === "sender" || sort.column === "recipient") setSort({ column: "sent", descending: true });
      }}
      toolbar={
        <>
          <Button size="sm" variant="primary" icon={PenLine} onClick={() => setComposing(true)}>
            New Message
          </Button>
          <IconButton icon={RotateCw} label="Refresh" disabled={list.isFetching} onClick={() => void list.refetch()} />
        </>
      }
      error={list.error ? errorText(list.error) : null}
    >
      <div className="tk-bar">
        <SearchField label="Search messages" value={search} onChange={setSearch} />
        <Select
          aria-label="Type"
          value={type}
          options={[{ value: "", label: "All types" }, ...["DIRECT", "CHANGE_NOTIFICATION", "SYSTEM"].map((value) => ({ value, label: value }))]}
          onChange={(event) => setType(event.target.value as typeof type)}
        />
        <span className="ui-spacer" />
        <span className="ui-muted">{plural(unread, "unread", "unread")}</span>
      </div>
      <div className="mc-split">
        <div className="mc-list">
          {list.data ? (
            <DataTable
              label="Messages"
              columns={columns}
              rows={rows}
              rowKey={(m) => m.messageId}
              rowClass={(m) => (!m.isRead && m.recipient === userName ? "mc-unread" : undefined)}
              selectedKey={selected}
              onSelect={(m) => setSelected(m.messageId)}
              sort={sort}
              onSortChange={setSort}
              empty={search || type ? "No matching messages" : "No messages"}
            />
          ) : (
            !list.error && <Loading />
          )}
          {(list.data?.length ?? 0) >= limit && (
            <div className="tk-more">
              <Button size="sm" variant="ghost" busy={list.isFetching} onClick={() => setLimit(limit + PAGE)}>
                Load more
              </Button>
            </div>
          )}
        </div>
        <section className="mc-detail" aria-label="Message">
          {selected ? (
            <MessageDetail key={selected} id={selected} userName={userName} isRoot={role === "ROOT_ADMIN"} onClose={() => setSelected(null)} onOpenNode={onOpenNode} />
          ) : (
            <EmptyState title="Select a message" />
          )}
        </section>
      </div>
      {composing && <ComposeDialog correspondents={correspondents} focus={context.focusNodeHID ?? ""} onClose={() => setComposing(false)} />}
    </ToolShell>
  );
}

interface MessageDetailProps {
  id: string;
  userName: string;
  isRoot: boolean;
  onClose: () => void;
  onOpenNode?: (hid: string) => void;
}

function MessageDetail({ id, userName, isRoot, onClose, onOpenNode }: MessageDetailProps) {
  const query = useMessage(id);
  const message = query.data as (MessageItem & { replyChain?: MessageItem[] }) | undefined;
  const toast = useWorkspaceStore((s) => s.toast);
  const read = useAction(api.messages.read);
  const remove = useAction(api.messages.delete, onClose);
  const reply = useAction(
    (body: string) => api.messages.reply(id, body),
    () => {
      setDraft(null);
      toast("Reply sent", "success");
    },
  );
  const [draft, setDraft] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  // Read status follows the content: it is set once, after the message has loaded.
  const marked = useRef(false);
  const { mutate: markRead } = read;
  useEffect(() => {
    if (!message || marked.current || message.isRead || message.recipient !== userName) return;
    marked.current = true;
    markRead(id);
  }, [message, userName, id, markRead]);

  if (!message) return <Loading error={query.error} />;
  const error = read.error ?? reply.error ?? remove.error;
  const locked = message.messageType === "SYSTEM" && !isRoot;
  return (
    <article>
      <div className="tk-section-head">
        <h2>{message.subject}</h2>
        <span className="ui-spacer" />
        <Button size="sm" disabled={draft !== null || message.messageType === "SYSTEM"} onClick={() => setDraft("")}>
          Reply
        </Button>
        <Button size="sm" disabled={locked} title={locked ? "System messages can be deleted by the Root Admin only" : undefined} onClick={() => setConfirming(true)}>
          Delete
        </Button>
        <Button size="sm" variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>
      {error && (
        <div className="tool-error" role="alert">
          {errorText(error)}
        </div>
      )}
      <dl className="ui-properties">
        <dt>From</dt>
        <dd>{message.sender}</dd>
        <dt>To</dt>
        <dd>{message.recipient}</dd>
        <dt>Sent</dt>
        <dd>{formatDate(message.sentAt)}</dd>
        <dt>Type</dt>
        <dd className="ui-mono">{message.messageType}</dd>
        {message.relatedNodeHIDs?.length > 0 && (
          <>
            <dt>Related</dt>
            <dd className="tk-inline">
              {message.relatedNodeHIDs.map((hid) => (
                <Badge key={hid} mono>
                  <HidLink hid={hid} onOpen={onOpenNode} />
                </Badge>
              ))}
            </dd>
          </>
        )}
      </dl>
      <p className="tk-text mc-body">{message.body}</p>
      {draft !== null && (
        <form
          className="tk-stack mc-thread"
          onSubmit={(event) => {
            event.preventDefault();
            if (draft.trim()) reply.mutate(draft);
          }}
        >
          <Textarea label={`Reply to ${message.sender === userName ? message.recipient : message.sender}`} rows={5} value={draft} autoFocus onChange={(event) => setDraft(event.target.value)} />
          <div className="tk-inline">
            <Button type="submit" variant="primary" size="sm" busy={reply.isPending} disabled={!draft.trim()}>
              Send
            </Button>
            <Button size="sm" disabled={reply.isPending} onClick={() => setDraft(null)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {(message.replyChain?.length ?? 0) > 0 && (
        <ol className="mc-thread" aria-label="Thread">
          {message.replyChain!.map((item) => (
            <li key={item.messageId}>
              <div className="mc-meta">
                <span>{item.sender}</span>
                <span>{formatDate(item.sentAt)}</span>
              </div>
              <p className="tk-text">{item.body}</p>
            </li>
          ))}
        </ol>
      )}
      <ConfirmDialog
        open={confirming}
        title="Delete message?"
        message="An administrator can restore it."
        confirmLabel="Delete"
        danger
        busy={remove.isPending}
        onConfirm={() => remove.mutate(id, { onSettled: () => setConfirming(false) })}
        onCancel={() => setConfirming(false)}
      />
    </article>
  );
}

function ComposeDialog({ correspondents, focus, onClose }: { correspondents: string[]; focus: string; onClose: () => void }) {
  const [recipient, setRecipient] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [hids, setHids] = useState(focus);
  const toast = useWorkspaceStore((s) => s.toast);
  const send = useAction(api.messages.send, () => {
    toast("Message sent", "success");
    onClose();
  });
  const ready = Boolean(recipient.trim() && subject.trim() && body.trim());
  const submit = () =>
    ready && send.mutate({ recipient: recipient.trim(), subject: subject.trim(), body, relatedNodeHIDs: hids.split(/[\s,;]+/).filter(Boolean) });
  const missing = send.error instanceof ApiError && send.error.status === 404;
  return (
    <Modal
      open
      title="New Message"
      onClose={onClose}
      // Escape and backdrop clicks must not lose a written message.
      dismissible={!send.isPending && !subject && !body}
      footer={
        <>
          <Button onClick={onClose} disabled={send.isPending}>
            Cancel
          </Button>
          <Button variant="primary" busy={send.isPending} disabled={!ready} onClick={submit}>
            Send
          </Button>
        </>
      }
    >
      <form
        className="tk-stack"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Input
          label="To"
          list="mc-correspondents"
          value={recipient}
          placeholder="User name"
          data-autofocus
          autoComplete="off"
          error={missing ? "No active user with this name" : null}
          onChange={(event) => setRecipient(event.target.value)}
        />
        <datalist id="mc-correspondents">
          {correspondents.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <Input label="Subject" value={subject} onChange={(event) => setSubject(event.target.value)} />
        <Textarea label="Message" rows={8} value={body} onChange={(event) => setBody(event.target.value)} />
        <Input label="Related HIDs" mono value={hids} placeholder="Optional" onChange={(event) => setHids(event.target.value)} />
        {send.error && !missing && (
          <div className="ui-notice ui-tone-error" role="alert">
            {errorText(send.error)}
          </div>
        )}
      </form>
    </Modal>
  );
}
