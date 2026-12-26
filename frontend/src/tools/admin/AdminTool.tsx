import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCw } from "lucide-react";
import { useState } from "react";
import { api, getBaseUrl } from "@/api/client";
import { getToolManifest } from "@/domain/manifests";
import { ToolShell } from "@/components/shell/ToolShell";
import { Badge, EmptyState, IconButton } from "@/components/ui/Primitives";
import { formatDate, Loading, Section, type ToolProps } from "../assets/toolkit";
import { AccountsMode } from "./Accounts";
import { MessagesMode } from "./AdminMessages";
import { OwnershipMode } from "./OwnershipTransfer";
import { SandboxesMode } from "./Sandboxes";
import { RoleBadge } from "./shared";
import "./admin.css";

const manifest = getToolManifest("admin")!;

const MODES = [
  { value: "accounts", label: "Accounts" },
  { value: "messages", label: "Messages" },
  { value: "ownership", label: "Ownership Transfer" },
  { value: "sandboxes", label: "Sandboxes" },
  { value: "status", label: "Backend Status" },
] as const;
type Mode = (typeof MODES)[number]["value"];

/** Renders nothing that queries an admin endpoint unless the session is an administrator's. */
export function AdminTool(props: ToolProps) {
  const { role } = props.context.user;
  if (role !== "ADMIN" && role !== "ROOT_ADMIN") return <EmptyState title="Administrator access required" />;
  return <AdminConsole {...props} />;
}

function AdminConsole({ context, onOpenNode }: ToolProps) {
  const { userName, displayName, role } = context.user;
  const isRoot = role === "ROOT_ADMIN";
  const [mode, setMode] = useState<Mode>(MODES.find((item) => item.value === context.launchMode)?.value ?? "accounts");
  /** User whose mailbox, data or sandboxes are open; kept when the mode changes. */
  const [subject, setSubject] = useState("");
  const client = useQueryClient();
  const health = useQuery({ queryKey: ["admin", "status"], queryFn: api.admin.status, refetchInterval: 30_000 });
  const address = getBaseUrl().replace(/^https?:\/\//, "") || window.location.host;
  const down = health.isError;
  const state = down ? "DOWN" : health.data?.status;
  return (
    <ToolShell
      manifest={manifest}
      context={context}
      modes={[...MODES]}
      mode={mode}
      onModeChange={setMode}
      toolbar={<IconButton icon={RotateCw} label="Refresh" onClick={() => void client.invalidateQueries({ queryKey: ["admin"] })} />}
      status={
        <>
          <span>{displayName || userName}</span>
          <RoleBadge role={role} />
          <span className="ui-spacer" />
          <span className="ui-mono">{address}</span>
          {state && <Badge tone={state === "UP" ? "success" : state === "DEGRADED" ? "warning" : "error"}>{state}</Badge>}
        </>
      }
    >
      {mode === "accounts" && (
        <AccountsMode
          me={userName}
          isRoot={isRoot}
          onSubject={(name, next) => {
            setSubject(name);
            setMode(next);
          }}
        />
      )}
      {mode === "messages" && <MessagesMode subject={subject} isRoot={isRoot} onSubject={setSubject} onOpenNode={onOpenNode} />}
      {mode === "ownership" && <OwnershipMode subject={subject} onSubject={setSubject} />}
      {mode === "sandboxes" && <SandboxesMode subject={subject} onSubject={setSubject} onOpenNode={onOpenNode} />}
      {mode === "status" &&
        (health.data ? (
          <div className="tk-scroll">
            <Section title="Backend">
              <dl className="ui-properties">
                <dt>Address</dt>
                <dd className="ui-mono">{address}</dd>
                <dt>Service</dt>
                <dd>{state}</dd>
                <dt>Store</dt>
                <dd>{health.data.storeDriver}</dd>
                <dt>Database version</dt>
                <dd>{health.data.neo4jVersion || "Not reported"}</dd>
                <dt>Schema version</dt>
                <dd>{health.data.schemaVersion}</dd>
                <dt>Uptime</dt>
                <dd>{uptime(health.data.uptimeSeconds)}</dd>
                <dt>Core Data nodes</dt>
                <dd>{health.data.nodeCounts?.core ?? "Not reported"}</dd>
                <dt>Tool Data nodes</dt>
                <dd>{health.data.nodeCounts?.tool || "Not reported"}</dd>
                <dt>Reference nodes</dt>
                <dd>{health.data.nodeCounts?.reference || "Not reported"}</dd>
                <dt>Active sessions</dt>
                <dd>{health.data.activeSessions}</dd>
                <dt>Last backup</dt>
                <dd>{formatDate(health.data.lastBackup) || "Not reported"}</dd>
              </dl>
            </Section>
          </div>
        ) : (
          <Loading error={health.error} />
        ))}
    </ToolShell>
  );
}

function uptime(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return hours >= 24 ? `${Math.floor(hours / 24)} d ${hours % 24} h` : `${hours} h ${minutes} min`;
}
