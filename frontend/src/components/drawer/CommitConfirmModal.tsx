import type { NotationResolver } from "../sysml/diagramTypes";
import { Button, EmptyState, Modal } from "../ui/Primitives";
import type { CommitPreview } from "./drawerTypes";

export interface CommitConfirmModalProps {
  open: boolean;
  /** Null while the preview is being computed. */
  preview: CommitPreview | null;
  title?: string;
  confirmLabel?: string;
  busy?: boolean;
  error?: string | null;
  getNotation: NotationResolver;
  onConfirm: () => void;
  onCancel: () => void;
}

export function CommitConfirmModal({
  open,
  preview,
  title = "Commit staged changes?",
  confirmLabel = "Commit",
  busy,
  error,
  getNotation,
  onConfirm,
  onCancel,
}: CommitConfirmModalProps) {
  const orphans = preview?.orphans ?? [];
  const destructive = orphans.length > 0 || (preview?.deletes ?? 0) > 0;
  const counts: Array<[string, number]> = preview
    ? [
        ["Created", preview.creates],
        ["Updated", preview.updates],
        ["Deleted", preview.deletes],
        ["Relationships added", preview.relCreates],
        ["Relationships updated", preview.relUpdates ?? 0],
        ["Relationships removed", preview.relDeletes],
      ]
    : [];

  return (
    <Modal
      open={open}
      title={title}
      onClose={onCancel}
      dismissible={!busy}
      footer={
        <>
          <Button onClick={onCancel} disabled={busy} data-autofocus={destructive || undefined}>
            Cancel
          </Button>
          <Button
            variant={destructive ? "danger" : "primary"}
            onClick={onConfirm}
            busy={busy}
            disabled={!preview}
            data-autofocus={!destructive || undefined}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {!preview && !error && <EmptyState title="Checking changes" />}
      {preview && (
        <div className="commit-preview">
          <dl className="commit-counts">
            {counts
              .filter(([, count]) => count > 0)
              .map(([label, count]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{count}</dd>
                </div>
              ))}
          </dl>
          {orphans.length > 0 && (
            <section className="ui-notice ui-tone-error" role="alert">
              <strong>WARNING: Cancel and Re-Associate the Following Nodes or They will be Deleted</strong>
              <ul>
                {orphans.map((node) => (
                  <li key={node.uuid}>
                    <span className="ui-mono">{node.hid}</span> {node.name}{" "}
                    <span className="ui-mono ui-muted">{getNotation(node.label).stereotype}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {preview.warnings.length > 0 && (
            <section className="ui-notice ui-tone-warning">
              <ul>
                {preview.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </section>
          )}
          {preview.peerOwners.length > 0 && (
            <section className="ui-notice">
              <strong>Owners to be notified</strong>
              <ul>
                {preview.peerOwners.map(({ owner, hids }) => (
                  <li key={owner}>
                    {owner} <span className="ui-mono ui-muted">{hids.join(", ")}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {preview.items.length > 0 && (
            <ul className="commit-items">
              {preview.items.map((item, index) => (
                <li key={index}>{item}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {error && (
        <div className="ui-notice ui-tone-error" role="alert">
          {error}
        </div>
      )}
    </Modal>
  );
}
