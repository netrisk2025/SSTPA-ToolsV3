import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { CommitRequest, CommitResponse, CoreNode } from "@/types/models";
import { useCommitMutation } from "@/api/queries";
import { useWorkspaceStore, type StagedEdits } from "@/store/useWorkspaceStore";
import { Button, EmptyState, Modal } from "@/components/ui/Primitives";
import { editDelta, type PropertyDelta } from "./delta";
import { errorText } from "./graph";

/**
 * Publishes a tool's staged delta to the workspace, which blocks tab close and
 * SoI switches while it is dirty. Returns true when another surface holds
 * staged changes or a model text draft, so this tool must not stage.
 */
export function useStagedGuard(edits: StagedEdits | null): boolean {
  const published = useRef<StagedEdits | null>(null);
  useEffect(() => {
    const store = useWorkspaceStore.getState();
    const previous = published.current;
    if (store.hasUnsavedChanges && store.stagedEdits !== previous) return;
    if (edits) {
      published.current = edits;
      if (!store.setStagedEdits(edits)) published.current = previous;
    } else if (previous) {
      published.current = null;
      store.clearStagedEdits();
    }
  }, [edits]);
  useEffect(
    () => () => {
      const store = useWorkspaceStore.getState();
      if (published.current && store.stagedEdits === published.current) store.clearStagedEdits();
      published.current = null;
    },
    [],
  );
  return useWorkspaceStore((s) => (s.hasUnsavedChanges && s.stagedEdits !== published.current) || s.modelTextEditActive);
}

/** Number of changes in a delta, for the shell's staged badge. */
export function countEdits(edits: StagedEdits | null): number {
  if (!edits) return 0;
  return Object.values(edits).reduce<number>((sum, value) => sum + (Array.isArray(value) ? value.length : 0), 0);
}

/** Runs a direct endpoint, then refreshes everything it could have changed. */
export function useAction<T, R>(run: (input: T) => Promise<R>, onSuccess?: (result: R, input: T) => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: run,
    retry: false,
    onSuccess: (result, input) => {
      // Views of a deleted or renamed record close first, so they are not fetched again.
      flushSync(() => onSuccess?.(result, input));
      void client.invalidateQueries({
        predicate: (query) => !["product", "capabilities", "reference", "help"].includes(String(query.queryKey[0])),
      });
    },
  });
}

export type RunCommit = (dryRun: boolean) => Promise<CommitResponse>;

export interface CommitReviewProps {
  open: boolean;
  title?: string;
  confirmLabel?: string;
  /** Called with `true` for the preview and `false` for the commit. */
  run: RunCommit;
  /** One line per staged change. */
  items?: string[];
  warnings?: string[];
  destructive?: boolean;
  children?: ReactNode;
  onClose: () => void;
  onCommitted: (response: CommitResponse) => void;
}

/** Commit confirmation. The counts come from a Backend dry run, not from the draft. */
export function CommitReview(props: CommitReviewProps) {
  return props.open ? <CommitReviewDialog {...props} /> : null;
}

function CommitReviewDialog({
  title = "Commit staged changes?",
  confirmLabel = "Commit",
  run,
  items = [],
  warnings = [],
  destructive,
  children,
  onClose,
  onCommitted,
}: CommitReviewProps) {
  const [preview, setPreview] = useState<CommitResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useWorkspaceStore((s) => s.toast);
  const latestRun = useRef(run);

  useEffect(() => {
    let live = true;
    latestRun.current(true).then(
      (response) => live && setPreview(response),
      (reason) => live && setError(errorText(reason)),
    );
    return () => {
      live = false;
    };
  }, []);

  const commit = async () => {
    setBusy(true);
    setError(null);
    try {
      const response = await latestRun.current(false);
      const { messagesGenerated } = response.notifications;
      toast(`Committed${messagesGenerated ? `. ${messagesGenerated} notified` : ""}`, "success");
      for (const warning of response.warnings ?? []) toast(warning, "warning");
      onCommitted(response);
    } catch (reason) {
      setError(errorText(reason));
      setBusy(false);
    }
  };

  const counts: Array<[string, number]> = preview
    ? [
        ["Created", preview.createdNodes.length],
        ["Updated", preview.updatedNodes.length],
        ["Deleted", preview.deletedNodeHIDs.length],
        ["Relationships added", preview.createdRelationships.length],
        ["Relationships updated", preview.updatedRelationships.length],
        ["Relationships removed", preview.deletedRelationshipIds.length],
        ["Requirements generated", preview.derivedChanges.requirementsCreated],
        ["Requirements orphaned", preview.derivedChanges.requirementsOrphaned],
        ["Entities recomputed", preview.derivedChanges.entitiesRecomputed],
      ]
    : [];
  const recipients = preview?.notifications.recipients ?? [];
  const allWarnings = [...warnings, ...(preview?.warnings ?? [])];

  return (
    <Modal
      open
      title={title}
      onClose={onClose}
      dismissible={!busy}
      footer={
        <>
          <Button onClick={onClose} disabled={busy} data-autofocus={destructive || undefined}>
            Cancel
          </Button>
          <Button variant={destructive ? "danger" : "primary"} onClick={commit} busy={busy} disabled={!preview}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="commit-preview">
        {error && (
          <div className="ui-notice ui-tone-error" role="alert">
            {error}
          </div>
        )}
        {!preview && !error && <EmptyState title="Checking changes" />}
        {preview && (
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
        )}
        {children}
        {allWarnings.length > 0 && (
          <section className="ui-notice ui-tone-warning">
            <ul>
              {allWarnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </section>
        )}
        {recipients.length > 0 && (
          <section className="ui-notice">
            <strong>Owners to be notified</strong>
            {recipients.join(", ")}
          </section>
        )}
        {items.length > 0 && (
          <ul className="commit-items">
            {items.map((item, index) => (
              <li key={index}>{item}</li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}

/** Drops empty arrays so an unchanged draft is `null`. */
export function commitRequest(base: Pick<CommitRequest, "toolId" | "soiHID">, delta: Partial<CommitRequest>): CommitRequest | null {
  const entries = Object.entries(delta).filter(([, value]) => Array.isArray(value) && value.length > 0);
  return entries.length > 0 ? { ...base, ...Object.fromEntries(entries) } : null;
}

export interface ReviewOptions extends Pick<CommitReviewProps, "title" | "confirmLabel" | "items" | "warnings" | "destructive" | "children"> {
  onCommitted?: (response: CommitResponse) => void;
}

/** Single path from a delta to the Core Commit API: preview, confirm, commit. */
export function useCommitReview() {
  const mutation = useCommitMutation();
  const [pending, setPending] = useState<(ReviewOptions & { request: CommitRequest }) | null>(null);
  const review = useCallback((request: CommitRequest, options: ReviewOptions = {}) => setPending({ request, ...options }), []);
  const { request, onCommitted, ...options } = pending ?? {};
  const dialog = request && (
    <CommitReview
      open
      {...options}
      run={(dryRun) => mutation.mutateAsync({ ...request, dryRun })}
      onClose={() => setPending(null)}
      onCommitted={(response) => {
        setPending(null);
        onCommitted?.(response);
      }}
    />
  );
  return { review, dialog };
}

/** Staged property edits, keyed by HID. */
export function useNodeDeltas() {
  const [deltas, setDeltas] = useState<Record<string, PropertyDelta>>({});
  const edit = useCallback((node: CoreNode, values: PropertyDelta) => {
    setDeltas((current) => {
      const delta = Object.entries(values).reduce((sum, [key, value]) => editDelta(node, sum, key, value), current[node.hid] ?? {});
      const { [node.hid]: _previous, ...rest } = current;
      return Object.keys(delta).length > 0 ? { ...rest, [node.hid]: delta } : rest;
    });
  }, []);
  const reset = useCallback(() => setDeltas({}), []);
  return { deltas, edit, reset };
}
