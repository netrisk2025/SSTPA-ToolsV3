import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { NodeLabel } from "@/types/models";
import { api } from "@/api/client";
import { NODE_SCHEMA } from "@/domain/schema";
import { downloadText } from "@/domain/sysmlFormat";
import { useWorkspaceStore } from "@/store/useWorkspaceStore";
import { Button, Checkbox, ConfirmDialog, EmptyState } from "@/components/ui/Primitives";
import { Loading, plural, Section, useAction } from "../assets/toolkit";
import { ErrorNotice, UserSelect } from "./shared";

export const useOwnedSummary = (userName: string | null) =>
  useQuery({ queryKey: ["admin", "owned", userName], queryFn: () => api.admin.ownedSummary(userName!), enabled: Boolean(userName) });

export interface TransferRecord {
  at: string;
  by: string;
  from: string;
  to: string;
  nodeTypes: NodeLabel[];
  transferred: number;
}

export interface TransferPanelProps {
  from: string;
  onTransferred?: (record: TransferRecord) => void;
}

/** Owned Core Data by type, moved to one active User. Repeat to split types between Users. */
export function TransferPanel({ from, onTransferred }: TransferPanelProps) {
  const summary = useOwnedSummary(from);
  const [to, setTo] = useState("");
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const by = useWorkspaceStore((s) => s.user?.userName ?? "");
  const toast = useWorkspaceStore((s) => s.toast);
  const transfer = useAction(api.admin.transferOwnership, ({ transferred }, { nodeTypes }) => {
    setConfirming(false);
    toast(`${plural(transferred, "node")} transferred to ${to}`, "success");
    onTransferred?.({ at: new Date().toISOString(), by, from, to, nodeTypes: nodeTypes ?? types.map(([label]) => label), transferred });
  });

  if (!summary.data) return <Loading error={summary.error} />;
  const types = (Object.entries(summary.data.byType) as [NodeLabel, number][]).sort(([a], [b]) => a.localeCompare(b));
  if (types.length === 0) return <EmptyState title="No owned Core Data" />;
  const chosen = types.filter(([label]) => !excluded.has(label));
  const count = chosen.reduce((sum, [, nodes]) => sum + nodes, 0);
  return (
    <div className="tk-stack">
      <table className="ui-table" aria-label="Owned Core Data">
        <thead>
          <tr>
            <th scope="col">Node type</th>
            <th scope="col" className="ui-numeric">
              Owned
            </th>
          </tr>
        </thead>
        <tbody>
          {types.map(([label, nodes]) => (
            <tr key={label}>
              <td>
                <Checkbox
                  label={NODE_SCHEMA[label]?.displayName ?? label}
                  checked={!excluded.has(label)}
                  onChange={(checked) => {
                    const next = new Set(excluded);
                    if (checked) next.delete(label);
                    else next.add(label);
                    setExcluded(next);
                  }}
                />
              </td>
              <td className="ui-numeric">{nodes}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="tk-form">
        <UserSelect owners label="Transfer to" value={to} exclude={from} onChange={setTo} />
      </div>
      <div>
        <Button variant="primary" disabled={!to || count === 0} onClick={() => setConfirming(true)}>
          {`Transfer ${plural(count, "Node")}`}
        </Button>
      </div>
      <ConfirmDialog
        open={confirming}
        title={`Transfer ${plural(count, "node")}?`}
        message={
          <div className="tk-stack">
            <span>
              Ownership moves from {from} to {to}. This cannot be undone. Creator is not changed.
            </span>
            <ErrorNotice error={transfer.error} />
          </div>
        }
        confirmLabel="Transfer"
        danger
        busy={transfer.isPending}
        onConfirm={() =>
          transfer.mutate({ fromUserName: from, toUserName: to, ...(chosen.length < types.length && { nodeTypes: chosen.map(([label]) => label) }) })
        }
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}

export function OwnershipMode({ subject, onSubject }: { subject: string; onSubject: (userName: string) => void }) {
  const [log, setLog] = useState<TransferRecord[]>([]);
  return (
    <div className="tk-scroll">
      <Section title="Ownership Transfer">
        <div className="tk-stack">
          <div className="tk-form">
            <UserSelect label="Transfer from" value={subject} onChange={onSubject} />
          </div>
          {subject && <TransferPanel key={subject} from={subject} onTransferred={(record) => setLog((current) => [...current, record])} />}
        </div>
      </Section>
      {log.length > 0 && (
        <Section
          title="Transfers This Session"
          count={log.length}
          actions={
            <Button size="sm" onClick={() => downloadText(JSON.stringify(log, null, 2), "ownership-transfer-log.json", "application/json")}>
              Export JSON
            </Button>
          }
        >
          <ul className="commit-items">
            {log.map((record) => (
              <li key={record.at}>
                {record.from} to {record.to}: {plural(record.transferred, "node")}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
