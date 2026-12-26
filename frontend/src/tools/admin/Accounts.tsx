import { useState } from "react";
import type { UserAccount } from "@/types/models";
import { api } from "@/api/client";
import { useAdminUsers } from "@/api/queries";
import { useWorkspaceStore } from "@/store/useWorkspaceStore";
import { Button, Checkbox, ConfirmDialog, Select } from "@/components/ui/Primitives";
import { DataTable, errorText, formatDate, Loading, plural, SearchField, useAction, type Column } from "../assets/toolkit";
import { EditAccountDialog, NewAccountDialog, PasswordDialog } from "./AccountDialogs";
import { DisenrollmentWizard } from "./DisenrollmentWizard";
import { useOwnedSummary } from "./OwnershipTransfer";
import { ErrorNotice, exportRoster, RoleBadge, StatusBadge } from "./shared";

const PAGE_SIZE = 50;
const EXPORT_PAGE = 500;

export type SubjectMode = "messages" | "ownership" | "sandboxes";
type Dialog = "new-user" | "new-admin" | "edit" | "status" | "password";

export interface AccountsModeProps {
  me: string;
  isRoot: boolean;
  onSubject: (userName: string, mode: SubjectMode) => void;
}

export function AccountsMode({ me, isRoot, onSubject }: AccountsModeProps) {
  const [search, setSearch] = useState("");
  const [role, setRole] = useState<UserAccount["role"] | "">("");
  const [status, setStatus] = useState<UserAccount["status"] | "">("");
  const [showDisenrolled, setShowDisenrolled] = useState(false);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  // Held apart from the roster, which drops the account before the wizard has shown its record.
  const [disenrolling, setDisenrolling] = useState<UserAccount | null>(null);
  const [exporting, setExporting] = useState(false);
  const toast = useWorkspaceStore((s) => s.toast);
  const filters = { q: search || undefined, role: role || undefined, status: status || undefined, showDisenrolled };
  const users = useAdminUsers({ ...filters, page, pageSize: PAGE_SIZE });
  const rows = users.data?.items ?? [];
  const total = users.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const user = rows.find((item) => item.userName === selected);
  const filter = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setPage(1);
  };

  const exportAll = async (format: "csv" | "json") => {
    setExporting(true);
    try {
      const all: UserAccount[] = [];
      for (let next = 1; ; next++) {
        const result = await api.admin.users({ ...filters, page: next, pageSize: EXPORT_PAGE });
        all.push(...result.items);
        if (result.items.length === 0 || all.length >= result.total) break;
      }
      exportRoster(all, format);
    } catch (error) {
      toast(errorText(error), "error");
    } finally {
      setExporting(false);
    }
  };

  // The roster endpoint may omit these counts; a missing count is not a zero.
  const counted = (key: "ownedCoreCount" | "unreadMessages") => rows.some((item) => typeof item[key] === "number");
  const columns: Column<UserAccount>[] = [
    { id: "name", header: "Display Name", sort: (u) => u.displayName, cell: (u) => u.displayName },
    { id: "user", header: "User Name", sort: (u) => u.userName, cell: (u) => <span className="ui-mono">{u.userName}</span> },
    { id: "email", header: "Email", sort: (u) => u.email, cell: (u) => u.email },
    { id: "role", header: "Role", sort: (u) => u.role, cell: (u) => <RoleBadge role={u.role} /> },
    { id: "status", header: "Status", sort: (u) => u.status, cell: (u) => <StatusBadge status={u.status} /> },
    { id: "created", header: "Created", sort: (u) => u.created, cell: (u) => formatDate(u.created) },
    { id: "touched", header: "LastTouch", sort: (u) => u.lastTouch, cell: (u) => formatDate(u.lastTouch) },
    ...(counted("ownedCoreCount") ? [{ id: "owned", header: "Owned", numeric: true, sort: (u: UserAccount) => u.ownedCoreCount, cell: (u: UserAccount) => u.ownedCoreCount }] : []),
    ...(counted("unreadMessages") ? [{ id: "unread", header: "Unread", numeric: true, sort: (u: UserAccount) => u.unreadMessages, cell: (u: UserAccount) => u.unreadMessages }] : []),
  ];

  return (
    <>
      <div className="tk-bar">
        <SearchField label="Search accounts" value={search} onChange={filter(setSearch)} />
        <Select
          aria-label="Role"
          value={role}
          options={[{ value: "", label: "All roles" }, ...["USER", "ADMIN", "ROOT_ADMIN"].map((value) => ({ value, label: value }))]}
          onChange={(event) => filter(setRole)(event.target.value as typeof role)}
        />
        <Select
          aria-label="Status"
          value={status}
          options={[{ value: "", label: "All statuses" }, ...["ACTIVE", "SUSPENDED", ...(showDisenrolled ? ["DISENROLLED"] : [])].map((value) => ({ value, label: value }))]}
          onChange={(event) => filter(setStatus)(event.target.value as typeof status)}
        />
        <Checkbox
          label="Show Disenrolled"
          checked={showDisenrolled}
          onChange={(checked) => {
            filter(setShowDisenrolled)(checked);
            if (!checked && status === "DISENROLLED") setStatus("");
          }}
        />
        <span className="ui-spacer" />
        {(["csv", "json"] as const).map((format) => (
          <Button key={format} size="sm" disabled={exporting || total === 0} onClick={() => void exportAll(format)}>
            {format.toUpperCase()}
          </Button>
        ))}
        <Button size="sm" onClick={() => setDialog("new-user")}>
          New User
        </Button>
        <Button size="sm" onClick={() => setDialog("new-admin")}>
          New Admin
        </Button>
      </div>
      {!users.data ? (
        <Loading error={users.error} />
      ) : (
        <div className="tk-columns">
          <div className="tk-main">
            <div className="tk-scroll admin-flush">
              <DataTable label="Accounts" columns={columns} rows={rows} rowKey={(u) => u.userName} selectedKey={selected} onSelect={(u) => setSelected(u.userName)} empty="No matching accounts" />
            </div>
            <div className="admin-pager">
              <span className="ui-muted">{plural(total, "account")}</span>
              <span className="ui-spacer" />
              <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                Previous
              </Button>
              <span>
                {page} of {pages}
              </span>
              <Button size="sm" variant="ghost" disabled={page >= pages} onClick={() => setPage(page + 1)}>
                Next
              </Button>
            </div>
          </div>
          {user && <AccountDetail key={user.userName} user={user} me={me} isRoot={isRoot} onDialog={setDialog} onDisenroll={() => setDisenrolling(user)} onSubject={(mode) => onSubject(user.userName, mode)} />}
        </div>
      )}
      {(dialog === "new-user" || dialog === "new-admin") && <NewAccountDialog role={dialog === "new-user" ? "USER" : "ADMIN"} onClose={() => setDialog(null)} />}
      {user && dialog === "edit" && (
        <EditAccountDialog
          user={user}
          canRename={isRoot}
          onClose={() => setDialog(null)}
          onSaved={(saved) => {
            setSelected(saved.userName);
            setDialog(null);
          }}
        />
      )}
      {user && dialog === "status" && <StatusDialog user={user} onClose={() => setDialog(null)} />}
      {user && dialog === "password" && <PasswordDialog userName={user.userName} own={user.userName === me} onClose={() => setDialog(null)} />}
      {disenrolling && (
        <DisenrollmentWizard
          user={disenrolling}
          isRoot={isRoot}
          onClose={() => setDisenrolling(null)}
          onDone={() => {
            setDisenrolling(null);
            setSelected(null);
          }}
        />
      )}
    </>
  );
}

function StatusDialog({ user, onClose }: { user: UserAccount; onClose: () => void }) {
  const suspend = user.status === "ACTIVE";
  const update = useAction(() => api.admin.updateUser(user.userName, { action: suspend ? "suspend" : "reinstate" }), onClose);
  return (
    <ConfirmDialog
      open
      title={`${suspend ? "Suspend" : "Reinstate"} ${user.userName}?`}
      message={
        <div className="tk-stack">
          <span>{suspend ? "The account cannot sign in until it is reinstated. Owned data is kept." : "The account can sign in again."}</span>
          <ErrorNotice error={update.error} />
        </div>
      }
      confirmLabel={suspend ? "Suspend" : "Reinstate"}
      danger={suspend}
      busy={update.isPending}
      onConfirm={() => update.mutate(undefined)}
      onCancel={onClose}
    />
  );
}

interface AccountDetailProps {
  user: UserAccount;
  me: string;
  isRoot: boolean;
  onDialog: (dialog: Dialog) => void;
  onDisenroll: () => void;
  onSubject: (mode: SubjectMode) => void;
}

function AccountDetail({ user, me, isRoot, onDialog, onDisenroll, onSubject }: AccountDetailProps) {
  const summary = useOwnedSummary(user.userName);
  const root = user.role === "ROOT_ADMIN";
  const closed = user.status === "DISENROLLED";
  // Admin accounts are managed by the Root Admin only; the Backend enforces the same rule.
  const manageable = !root && !closed && (user.role === "USER" || isRoot);
  return (
    <aside className="admin-detail" aria-label="Account">
      <div className="tk-stack">
        <h2>{user.displayName}</h2>
        <span className="tk-inline">
          <RoleBadge role={user.role} />
          <StatusBadge status={user.status} />
        </span>
        <dl className="ui-properties">
          <dt>User name</dt>
          <dd className="ui-mono">{user.userName}</dd>
          <dt>Email</dt>
          <dd>{user.email}</dd>
          <dt>Created</dt>
          <dd>{formatDate(user.created)}</dd>
          <dt>LastTouch</dt>
          <dd>{formatDate(user.lastTouch)}</dd>
          {closed && (
            <>
              <dt>Disenrolled</dt>
              <dd>
                {formatDate(user.disenrolledAt)} by {user.disenrolledBy}
              </dd>
            </>
          )}
          {summary.data && (
            <>
              <dt>Owned Core Data</dt>
              <dd>{plural(summary.data.ownedNodes, "node")}</dd>
              <dt>Sandboxes</dt>
              <dd>{summary.data.sandboxes}</dd>
              <dt>Messages</dt>
              <dd>{summary.data.messages}</dd>
            </>
          )}
        </dl>
        <ErrorNotice error={summary.error} />
        {root && <div className="ui-notice">The Root Admin account cannot be modified through the Admin Tool.</div>}
        {!root && !closed && !manageable && <div className="ui-notice">Admin accounts are managed by the Root Admin.</div>}
        <div className="admin-actions">
          {root && isRoot && user.userName === me && <Button onClick={() => onDialog("password")}>Reset My Credentials</Button>}
          {manageable && (
            <>
              <Button onClick={() => onDialog("edit")}>Edit</Button>
              <Button onClick={() => onDialog("status")}>{user.status === "ACTIVE" ? "Suspend" : "Reinstate"}</Button>
              <Button onClick={() => onDialog("password")}>Reset Password</Button>
            </>
          )}
          <Button onClick={() => onSubject("messages")}>View Messages</Button>
          <Button onClick={() => onSubject("ownership")}>View Owned Data</Button>
          <Button onClick={() => onSubject("sandboxes")}>View Sandboxes</Button>
          {manageable && (
            <Button variant="danger" onClick={onDisenroll}>
              Disenroll
            </Button>
          )}
        </div>
      </div>
    </aside>
  );
}
