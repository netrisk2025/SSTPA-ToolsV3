import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { CoreNode } from "@/types/models";
import { api } from "@/api/client";
import { useWorkspaceStore } from "@/store/useWorkspaceStore";
import { Button, Modal } from "@/components/ui/Primitives";
import { DataTable, formatDate, HidLink, Loading, Section, useAction, type Column } from "../assets/toolkit";
import { ErrorNotice, HardDeleteDialog, UserSelect } from "./shared";

/** Sandboxes one user owns, each to be transferred or deleted with everything in it. */
export function SandboxPanel({ owner, onOpenNode }: { owner: string; onOpenNode?: (hid: string) => void }) {
  const query = useQuery({ queryKey: ["admin", "sandboxes", owner], queryFn: () => api.admin.sandboxes(owner) });
  const [pending, setPending] = useState<{ action: "transfer" | "delete"; sandbox: CoreNode } | null>(null);
  const [to, setTo] = useState("");
  const toast = useWorkspaceStore((s) => s.toast);
  const finish = (message: string) => () => {
    setPending(null);
    toast(message, "success");
  };
  const transfer = useAction((hid: string) => api.admin.transferSandbox(hid, to), finish("Sandbox transferred"));
  const remove = useAction(api.admin.deleteSandbox, finish("Sandbox deleted"));
  const open = (action: "transfer" | "delete", sandbox: CoreNode) => {
    transfer.reset();
    remove.reset();
    setTo("");
    setPending({ action, sandbox });
  };

  if (!query.data) return <Loading error={query.error} />;
  const columns: Column<CoreNode>[] = [
    { id: "hid", header: "HID", sort: (n) => n.hid, cell: (n) => <HidLink hid={n.hid} onOpen={onOpenNode} /> },
    { id: "name", header: "Name", sort: (n) => n.name, cell: (n) => n.name },
    { id: "created", header: "Created", sort: (n) => n.created, cell: (n) => formatDate(n.created) },
    { id: "touched", header: "LastTouch", sort: (n) => n.lastTouch, cell: (n) => formatDate(n.lastTouch) },
    {
      id: "actions",
      header: "",
      cell: (n) => (
        <span className="tk-inline tk-nowrap">
          <Button size="sm" onClick={() => open("transfer", n)}>
            Transfer
          </Button>
          <Button size="sm" onClick={() => open("delete", n)}>
            Delete
          </Button>
        </span>
      ),
    },
  ];
  const { hid, name } = pending?.sandbox ?? { hid: "", name: "" };
  return (
    <>
      <DataTable label="Sandboxes" columns={columns} rows={query.data} rowKey={(n) => n.hid} empty="No sandboxes" />
      {pending?.action === "transfer" && (
        <Modal
          open
          size="sm"
          title={`Transfer ${hid}?`}
          onClose={() => setPending(null)}
          dismissible={!transfer.isPending}
          footer={
            <>
              <Button disabled={transfer.isPending} onClick={() => setPending(null)}>
                Cancel
              </Button>
              <Button variant="primary" busy={transfer.isPending} disabled={!to} onClick={() => transfer.mutate(hid)}>
                Transfer
              </Button>
            </>
          }
        >
          <div className="tk-stack">
            <span>{name}</span>
            <UserSelect owners label="Transfer to" value={to} exclude={owner} onChange={setTo} />
            <ErrorNotice error={transfer.error} />
          </div>
        </Modal>
      )}
      {pending?.action === "delete" && (
        <HardDeleteDialog
          title={`Delete ${hid}?`}
          message={`${name} and everything in it are deleted. This cannot be undone.`}
          phrase={hid}
          busy={remove.isPending}
          error={remove.error}
          onConfirm={() => remove.mutate(hid)}
          onClose={() => setPending(null)}
        />
      )}
    </>
  );
}

export interface SandboxesModeProps {
  subject: string;
  onSubject: (userName: string) => void;
  onOpenNode?: (hid: string) => void;
}

export function SandboxesMode({ subject, onSubject, onOpenNode }: SandboxesModeProps) {
  return (
    <div className="tk-scroll">
      <Section title="Sandboxes">
        <div className="tk-stack">
          <div className="tk-form">
            <UserSelect label="Owner" value={subject} onChange={onSubject} />
          </div>
          {subject && <SandboxPanel key={subject} owner={subject} onOpenNode={onOpenNode} />}
        </div>
      </Section>
    </div>
  );
}
