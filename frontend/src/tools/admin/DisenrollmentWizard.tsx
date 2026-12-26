import { useState } from "react";
import type { MessageItem, UserAccount } from "@/types/models";
import { api } from "@/api/client";
import { downloadText } from "@/domain/sysmlFormat";
import { Button, Checkbox, Modal, Select } from "@/components/ui/Primitives";
import { formatDate, Loading, plural, useAction } from "../assets/toolkit";
import { MESSAGE_LIMIT, TransferMessageDialog, useAdminMessages } from "./AdminMessages";
import { TransferPanel, useOwnedSummary, type TransferRecord } from "./OwnershipTransfer";
import { SandboxPanel } from "./Sandboxes";
import { ErrorNotice, exportMessages, rosterRecord, UserSelect } from "./shared";

const STEPS = ["Confirmation", "Core Data", "Sandboxes", "Messages", "Closure"];
const DISPOSITIONS = [
  { value: "TRANSFER", label: "Transfer all" },
  { value: "EXPORT", label: "Export, then delete" },
  { value: "DELETE", label: "Delete all" },
];

export interface DisenrollmentWizardProps {
  user: UserAccount;
  isRoot: boolean;
  onClose: () => void;
  onDone: () => void;
}

/**
 * The five sequential steps of §6.5.15.11. Each step reads its remaining count
 * from the Backend, so a later step cannot open while anything is left.
 */
export function DisenrollmentWizard({ user, isRoot, onClose, onDone }: DisenrollmentWizardProps) {
  const { userName } = user;
  const [step, setStep] = useState(0);
  const [acknowledged, setAcknowledged] = useState(false);
  const [disposition, setDisposition] = useState("");
  const [to, setTo] = useState("");
  const [transfers, setTransfers] = useState<TransferRecord[]>([]);
  const [moving, setMoving] = useState<MessageItem | null>(null);
  const summary = useOwnedSummary(userName);
  const mailbox = useAdminMessages(userName);
  const closure = useAction(
    () => api.admin.disenroll(userName, { confirm: true, messageDisposition: disposition || undefined, toUserName: disposition === "TRANSFER" ? to : undefined }),
    // The exported messages are deleted by the same call, so they are saved before anything else can fail.
    (result) => result.export?.length > 0 && exportMessages(result.export, `messages-${userName}`, "json"),
  );

  const counts = summary.data;
  const messages = mailbox.data ?? [];
  const systemOnly = !isRoot && messages.some((item) => item.messageType === "SYSTEM");
  const done = closure.data;
  const ready = [
    acknowledged,
    counts?.ownedNodes === 0,
    counts?.sandboxes === 0,
    counts?.messages === 0 || (!mailbox.isFetching && (!systemOnly || disposition === "TRANSFER") && (disposition === "TRANSFER" ? to !== "" : disposition !== "")),
    counts?.ownedNodes === 0 && counts?.sandboxes === 0,
  ][step];
  // A refetch in flight may still change the count that gates the next step.
  const settled = counts !== undefined && !summary.isFetching;
  const dispositionLabel = counts?.messages === 0 ? "None left" : disposition === "TRANSFER" ? `Transfer to ${to}` : DISPOSITIONS.find((item) => item.value === disposition)?.label;

  let body;
  if (done)
    body = (
      <>
        <p>{userName} is disenrolled. The account record is kept for audit.</p>
        <div className="tk-inline">
          <Button
            size="sm"
            onClick={() =>
              downloadText(
                JSON.stringify({ account: rosterRecord(done.user), messageDisposition: disposition || null, messagesTransferredTo: to || null, ownershipTransfers: transfers }, null, 2),
                `disenrollment-${userName}.json`,
                "application/json",
              )
            }
          >
            Export Record
          </Button>
          {done.export?.length > 0 && (
            <>
              <Button size="sm" onClick={() => exportMessages(done.export, `messages-${userName}`, "json")}>
                Messages JSON
              </Button>
              <Button size="sm" onClick={() => exportMessages(done.export, `messages-${userName}`, "csv")}>
                Messages CSV
              </Button>
            </>
          )}
        </div>
      </>
    );
  else if (!counts) body = <Loading error={summary.error} />;
  else if (step === 0)
    body = (
      <>
        <dl className="ui-properties">
          <dt>Account</dt>
          <dd>
            {userName}, {user.displayName}
          </dd>
          <dt>Owned Core Data</dt>
          <dd>{plural(counts.ownedNodes, "node")}</dd>
          <dt>Sandboxes</dt>
          <dd>{counts.sandboxes}</dd>
          <dt>Messages</dt>
          <dd>{counts.messages}</dd>
        </dl>
        <div className="ui-notice ui-tone-warning">Disenrollment is permanent. {userName} will not be able to sign in again.</div>
        <Checkbox label="Disenroll this account" checked={acknowledged} onChange={setAcknowledged} />
      </>
    );
  else if (step === 1)
    body = (
      <>
        <strong>{plural(counts.ownedNodes, "node")} remaining</strong>
        <TransferPanel from={userName} onTransferred={(record) => setTransfers((current) => [...current, record])} />
      </>
    );
  else if (step === 2)
    body = (
      <>
        <strong>{plural(counts.sandboxes, "sandbox", "sandboxes")} remaining</strong>
        <SandboxPanel owner={userName} />
      </>
    );
  else if (step === 3)
    body = (
      <>
        <strong>{plural(counts.messages, "message")} remaining</strong>
        {counts.messages > 0 && (
          <>
            <div className="tk-form">
              <Select
                label="Disposition"
                value={disposition}
                options={[{ value: "", label: "Select" }, ...DISPOSITIONS.map((item) => ({ ...item, disabled: systemOnly && item.value !== "TRANSFER" }))]}
                hint={systemOnly ? "Only the Root Admin can delete system messages" : undefined}
                onChange={(event) => setDisposition(event.target.value)}
              />
              {disposition === "TRANSFER" && <UserSelect owners label="Transfer to" value={to} exclude={userName} onChange={setTo} />}
            </div>
            <ul className="admin-messages">
              {messages.map((item) => (
                <li key={item.messageId}>
                  <span className="ui-muted">{formatDate(item.sentAt)}</span>
                  <span>{item.subject}</span>
                  {item.recipient === userName && (
                    <Button size="sm" variant="ghost" onClick={() => setMoving(item)}>
                      Transfer
                    </Button>
                  )}
                </li>
              ))}
            </ul>
            {messages.length >= MESSAGE_LIMIT && <span className="ui-muted">Showing the {MESSAGE_LIMIT} most recent. The disposition applies to all.</span>}
          </>
        )}
        <ErrorNotice error={mailbox.error} />
      </>
    );
  else
    body = (
      <>
        <dl className="ui-properties">
          <dt>Account</dt>
          <dd>{userName}</dd>
          <dt>Core Data</dt>
          <dd>{transfers.length > 0 ? transfers.map((item) => `${plural(item.transferred, "node")} to ${item.to}`).join(", ") : "None left"}</dd>
          <dt>Sandboxes</dt>
          <dd>None left</dd>
          <dt>Messages</dt>
          <dd>{dispositionLabel}</dd>
        </dl>
        <div className="ui-notice ui-tone-warning">Closing the account cannot be undone.</div>
        <ErrorNotice error={closure.error} />
      </>
    );

  return (
    <Modal
      open
      size="lg"
      title={`Disenroll ${userName}`}
      onClose={done ? onDone : onClose}
      dismissible={!closure.isPending}
      footer={
        done ? (
          <Button variant="primary" onClick={onDone}>
            Done
          </Button>
        ) : (
          <>
            <Button disabled={closure.isPending} onClick={onClose}>
              Cancel
            </Button>
            <span className="ui-spacer" />
            {step > 0 && (
              <Button disabled={closure.isPending} onClick={() => setStep(step - 1)}>
                Back
              </Button>
            )}
            {step < STEPS.length - 1 ? (
              <Button variant="primary" disabled={!ready || !settled} onClick={() => setStep(step + 1)}>
                Continue
              </Button>
            ) : (
              <Button variant="danger" busy={closure.isPending} disabled={!settled || !ready} onClick={() => closure.mutate(undefined)}>
                Disenroll
              </Button>
            )}
          </>
        )
      }
    >
      <div className="tk-stack">
        {!done && (
          <ol className="admin-steps" aria-label="Steps">
            {STEPS.map((name, position) => (
              <li key={name} aria-current={position === step ? "step" : undefined} data-done={position < step || undefined}>
                {position + 1}. {name}
              </li>
            ))}
          </ol>
        )}
        {body}
      </div>
      {moving && <TransferMessageDialog message={moving} onClose={() => setMoving(null)} />}
    </Modal>
  );
}
