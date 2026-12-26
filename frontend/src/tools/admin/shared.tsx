import { useState, type ReactNode } from "react";
import type { MessageItem, UserAccount } from "@/types/models";
import { useAdminUsers } from "@/api/queries";
import { downloadText, tableExport } from "@/domain/sysmlFormat";
import { Badge, Button, Input, Modal, Select, type StatusTone } from "@/components/ui/Primitives";
import { errorText } from "../assets/toolkit";

const DIRECTORY = 500;

const STATUS_TONE: Record<UserAccount["status"], StatusTone> = { ACTIVE: "success", SUSPENDED: "warning", DISENROLLED: "neutral" };
export const StatusBadge = ({ status }: Pick<UserAccount, "status">) => (
  <Badge mono tone={STATUS_TONE[status]}>
    {status}
  </Badge>
);
export const RoleBadge = ({ role }: Pick<UserAccount, "role">) => (
  <Badge mono tone={role === "USER" ? "neutral" : "accent"}>
    {role}
  </Badge>
);

export interface UserSelectProps {
  label: string;
  value: string;
  onChange: (userName: string) => void;
  /** Only active `USER` accounts, which are the only ones that may own Core Data. */
  owners?: boolean;
  exclude?: string;
  disabled?: boolean;
}

export function UserSelect({ label, value, onChange, owners, exclude, disabled }: UserSelectProps) {
  const users = useAdminUsers(owners ? { role: "USER", status: "ACTIVE", pageSize: DIRECTORY } : { showDisenrolled: true, pageSize: DIRECTORY });
  const items = (users.data?.items ?? []).filter((user) => user.userName !== exclude);
  const total = users.data?.total ?? 0;
  return (
    <Select
      label={label}
      value={value}
      disabled={disabled || !users.data}
      hint={total > DIRECTORY ? `First ${DIRECTORY} of ${total} accounts` : undefined}
      error={users.error ? errorText(users.error) : null}
      options={[
        { value: "", label: users.data && items.length === 0 ? "None available" : "Select a user" },
        ...items.map((user) => ({
          value: user.userName,
          label: [user.userName, user.displayName, !owners && user.status !== "ACTIVE" ? user.status : ""].filter(Boolean).join(" · "),
        })),
      ]}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

export function ErrorNotice({ error }: { error: unknown }) {
  return error ? (
    <div className="ui-notice ui-tone-error" role="alert">
      {errorText(error)}
    </div>
  ) : null;
}

export interface HardDeleteDialogProps {
  title: string;
  message: ReactNode;
  /** Text to type in the second step. */
  phrase: string;
  busy: boolean;
  error: unknown;
  onConfirm: () => void;
  onClose: () => void;
}

/** Two steps, for deletions that cannot be reversed. */
export function HardDeleteDialog({ title, message, phrase, busy, error, onConfirm, onClose }: HardDeleteDialogProps) {
  const [step, setStep] = useState(1);
  const [typed, setTyped] = useState("");
  const ready = typed.trim() === phrase;
  return (
    <Modal
      open
      size="sm"
      title={title}
      onClose={onClose}
      dismissible={!busy}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          {step === 1 ? (
            <Button onClick={() => setStep(2)}>Continue</Button>
          ) : (
            <Button variant="danger" busy={busy} disabled={!ready} onClick={onConfirm}>
              Delete Permanently
            </Button>
          )}
        </>
      }
    >
      <div className="tk-stack">
        <div>{message}</div>
        {step === 2 && <Input label={`Type ${phrase} to confirm`} mono value={typed} autoFocus autoComplete="off" onChange={(event) => setTyped(event.target.value)} />}
        <ErrorNotice error={error} />
      </div>
    </Modal>
  );
}

/* ----------------------------------------------------------------- exports */

/** Named fields only, so credentials can never reach a file. */
const ROSTER = ["uuid", "userName", "displayName", "email", "role", "status", "created", "lastTouch", "disenrolledAt", "disenrolledBy"] as const;
export const rosterRecord = (user: UserAccount) => Object.fromEntries(ROSTER.map((key) => [key, user[key] ?? null]));

export function exportRoster(users: UserAccount[], format: "csv" | "json") {
  if (format === "json") downloadText(JSON.stringify(users.map(rosterRecord), null, 2), "account-roster.json", "application/json");
  else downloadText(tableExport([[...ROSTER], ...users.map((user) => ROSTER.map((key) => user[key] ?? ""))], "csv"), "account-roster.csv", "text/csv");
}

const MESSAGE = ["messageId", "subject", "messageType", "sentAt", "readAt", "deletedAt", "sender", "recipient", "relatedNodeHIDs", "commitId", "body"] as const;
export function exportMessages(messages: MessageItem[], name: string, format: "csv" | "json") {
  const value = (item: MessageItem, key: (typeof MESSAGE)[number]) => item[key] ?? null;
  if (format === "json")
    downloadText(JSON.stringify(messages.map((item) => Object.fromEntries(MESSAGE.map((key) => [key, value(item, key)]))), null, 2), `${name}.json`, "application/json");
  else
    downloadText(
      tableExport([[...MESSAGE], ...messages.map((item) => MESSAGE.map((key) => (key === "relatedNodeHIDs" ? (item.relatedNodeHIDs ?? []).join("; ") : value(item, key))))], "csv"),
      `${name}.csv`,
      "text/csv",
    );
}
