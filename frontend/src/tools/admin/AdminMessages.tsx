import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { MessageItem } from "@/types/models";
import { api } from "@/api/client";
import { useWorkspaceStore } from "@/store/useWorkspaceStore";
import { Badge, Button, Checkbox, EmptyState, Input, Modal, Select } from "@/components/ui/Primitives";
import { DataTable, formatDate, HidLink, Loading, matches, SearchField, useAction, type Column } from "../assets/toolkit";
import { ErrorNotice, exportMessages, HardDeleteDialog, UserSelect } from "./shared";

/** The Backend returns at most this many messages for one user. */
export const MESSAGE_LIMIT = 100;
export const useAdminMessages = (userName: string, showDeleted = false) =>
  useQuery({ queryKey: ["admin", "messages", userName, showDeleted], queryFn: () => api.admin.messages(userName, showDeleted), enabled: Boolean(userName) });

export function TransferMessageDialog({ message, onClose }: { message: MessageItem; onClose: () => void }) {
  const [to, setTo] = useState("");
  const toast = useWorkspaceStore((s) => s.toast);
  const transfer = useAction(
    () => api.admin.transferMessage(message.messageId, to),
    () => {
      toast(`Message transferred to ${to}`, "success");
      onClose();
    },
  );
  return (
    <Modal
      open
      size="sm"
      title="Transfer message?"
      onClose={onClose}
      dismissible={!transfer.isPending}
      footer={
        <>
          <Button disabled={transfer.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" busy={transfer.isPending} disabled={!to} onClick={() => transfer.mutate(undefined)}>
            Transfer
          </Button>
        </>
      }
    >
      <div className="tk-stack">
        <span>{message.subject}</span>
        <UserSelect owners label="Transfer to" value={to} exclude={message.recipient} onChange={setTo} />
        <ErrorNotice error={transfer.error} />
      </div>
    </Modal>
  );
}

export interface MessagesModeProps {
  subject: string;
  isRoot: boolean;
  onSubject: (userName: string) => void;
  onOpenNode?: (hid: string) => void;
}

export function MessagesMode({ subject, isRoot, onSubject, onOpenNode }: MessagesModeProps) {
  const [showDeleted, setShowDeleted] = useState(false);
  const [type, setType] = useState("");
  const [read, setRead] = useState("");
  const [search, setSearch] = useState("");
  const [since, setSince] = useState("");
  const [until, setUntil] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"transfer" | "hard" | null>(null);
  const list = useAdminMessages(subject, showDeleted);
  const remove = useAction((id: string) => api.admin.deleteMessage(id));
  const restore = useAction(api.admin.restoreMessage);
  const destroy = useAction(
    (id: string) => api.admin.deleteMessage(id, true),
    () => {
      setDialog(null);
      setSelected(null);
    },
  );

  const rows = (list.data ?? []).filter((item) => {
    const day = localDay(item.sentAt);
    return (
      (!type || item.messageType === type) &&
      (!read || String(item.isRead) === read) &&
      (!since || day >= since) &&
      (!until || day <= until) &&
      matches(search, item.subject, item.body, item.sender, item.recipient, ...(item.relatedNodeHIDs ?? []))
    );
  });
  const message = list.data?.find((item) => item.messageId === selected);
  const columns: Column<MessageItem>[] = [
    { id: "subject", header: "Subject", sort: (m) => m.subject, cell: (m) => m.subject },
    { id: "sent", header: "DateTime", sort: (m) => m.sentAt, cell: (m) => formatDate(m.sentAt) },
    { id: "hid", header: "HID", sort: (m) => m.relatedNodeHIDs?.[0] ?? "", cell: (m) => m.relatedNodeHIDs?.[0] && <HidLink hid={m.relatedNodeHIDs[0]} onOpen={onOpenNode} /> },
    { id: "sender", header: "Sender", sort: (m) => m.sender, cell: (m) => m.sender },
    { id: "recipient", header: "Recipient", sort: (m) => m.recipient, cell: (m) => m.recipient },
    { id: "type", header: "Type", sort: (m) => m.messageType, cell: (m) => <span className="ui-mono">{m.messageType}</span> },
    {
      id: "read",
      header: "Status",
      sort: (m) => `${m.isDeleted} ${m.isRead}`,
      cell: (m) => (m.isDeleted ? <Badge tone="warning">Deleted</Badge> : m.isRead ? "Read" : "Unread"),
    },
  ];
  const systemLocked = message?.messageType === "SYSTEM" && !isRoot;
  return (
    <>
      <div className="tk-bar admin-bar">
        <UserSelect
          label="User"
          value={subject}
          onChange={(userName) => {
            onSubject(userName);
            setSelected(null);
          }}
        />
        <Select
          label="Type"
          value={type}
          options={[{ value: "", label: "All types" }, ...["DIRECT", "CHANGE_NOTIFICATION", "SYSTEM"].map((value) => ({ value, label: value }))]}
          onChange={(event) => setType(event.target.value)}
        />
        <Select
          label="Status"
          value={read}
          options={[
            { value: "", label: "Read and unread" },
            { value: "false", label: "Unread" },
            { value: "true", label: "Read" },
          ]}
          onChange={(event) => setRead(event.target.value)}
        />
        <Input label="From date" type="date" value={since} onChange={(event) => setSince(event.target.value)} />
        <Input label="To date" type="date" value={until} onChange={(event) => setUntil(event.target.value)} />
        <SearchField label="Search messages" value={search} onChange={setSearch} />
        <Checkbox label="Show Deleted" checked={showDeleted} onChange={setShowDeleted} />
        <span className="ui-spacer" />
        {(["csv", "json"] as const).map((format) => (
          <Button key={format} size="sm" disabled={rows.length === 0} onClick={() => exportMessages(rows, `messages-${subject}`, format)}>
            {format.toUpperCase()}
          </Button>
        ))}
      </div>
      {!subject ? (
        <EmptyState title="Select a user" />
      ) : !list.data ? (
        <Loading error={list.error} />
      ) : (
        <div className="tk-columns">
          <div className="tk-scroll admin-flush">
            {list.data.length >= MESSAGE_LIMIT && <div className="ui-notice">Showing the {MESSAGE_LIMIT} most recent messages</div>}
            <DataTable
              label="Messages"
              columns={columns}
              rows={rows}
              rowKey={(m) => m.messageId}
              selectedKey={selected}
              onSelect={(m) => setSelected(m.messageId)}
              empty={list.data.length > 0 ? "No matching messages" : "No messages"}
            />
          </div>
          {message && (
            <aside className="admin-detail" aria-label="Message">
              <div className="tk-stack">
                <h2>{message.subject}</h2>
                <dl className="ui-properties">
                  <dt>From</dt>
                  <dd>{message.sender}</dd>
                  <dt>To</dt>
                  <dd>{message.recipient}</dd>
                  <dt>Sent</dt>
                  <dd>{formatDate(message.sentAt)}</dd>
                  <dt>Related</dt>
                  <dd className="ui-mono">{(message.relatedNodeHIDs ?? []).join(", ") || "None"}</dd>
                </dl>
                <p className="tk-text">{message.body}</p>
                <div className="tk-inline">
                  {message.isDeleted ? (
                    <Button size="sm" busy={restore.isPending} onClick={() => restore.mutate(message.messageId)}>
                      Restore
                    </Button>
                  ) : (
                    <>
                      <Button
                        size="sm"
                        // The Backend moves the recipient's copy, so a sent message has nothing to move.
                        disabled={message.recipient !== subject}
                        title={message.recipient !== subject ? "Only received messages can be transferred" : undefined}
                        onClick={() => setDialog("transfer")}
                      >
                        Transfer
                      </Button>
                      <Button
                        size="sm"
                        busy={remove.isPending}
                        disabled={systemLocked}
                        title={systemLocked ? "Root Admin only" : undefined}
                        onClick={() => remove.mutate(message.messageId)}
                      >
                        Delete
                      </Button>
                    </>
                  )}
                  {isRoot && (
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => {
                        destroy.reset();
                        setDialog("hard");
                      }}
                    >
                      Delete Permanently
                    </Button>
                  )}
                </div>
                <ErrorNotice error={remove.error ?? restore.error} />
              </div>
            </aside>
          )}
        </div>
      )}
      {message && dialog === "transfer" && <TransferMessageDialog message={message} onClose={() => setDialog(null)} />}
      {message && dialog === "hard" && (
        <HardDeleteDialog
          title="Delete message permanently?"
          message={`${message.subject}. This cannot be undone.`}
          phrase="DELETE"
          busy={destroy.isPending}
          error={destroy.error}
          onConfirm={() => destroy.mutate(message.messageId)}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}

/** Local calendar day as `YYYY-MM-DD`, comparable with a date input. */
function localDay(value: string): string {
  const date = new Date(value);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
}
