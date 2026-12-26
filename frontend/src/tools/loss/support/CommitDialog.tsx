import { useEffect, useState } from "react";
import type { CommitRequest, CommitResponse } from "@/types/models";
import { api } from "@/api/client";
import { CommitConfirmModal } from "@/components/drawer/CommitConfirmModal";
import type { CommitPreview } from "@/components/drawer/drawerTypes";
import { NODE_SCHEMA } from "@/domain/schema";
import { errorText } from "./toolSupport";

export const notationOf = (label: keyof typeof NODE_SCHEMA) => NODE_SCHEMA[label];

export function previewOf(response: CommitResponse): CommitPreview {
  return {
    creates: response.createdNodes.length,
    updates: response.updatedNodes.length,
    deletes: response.deletedNodeHIDs.length,
    relCreates: response.createdRelationships.length,
    relUpdates: response.updatedRelationships.length,
    relDeletes: response.deletedRelationshipIds.length,
    items: [
      ...response.createdNodes.map(({ node }) => `Create ${NODE_SCHEMA[node.label].stereotype} ${node.name}`),
      ...response.updatedNodes.map((node) => `Update ${node.hid} ${node.name}`),
      ...response.deletedNodeHIDs.map((hid) => `Delete ${hid}`),
      ...response.createdRelationships.map((edge) => `Add ${edge.sourceHID} ${edge.type} ${edge.targetHID}`),
      ...response.derivedChanges.lossesInvalidated.map((hid) => `Attack Tree invalidated ${hid}`),
    ],
    orphans: [],
    peerOwners: (response.notifications.recipients ?? []).map((owner) => ({ owner, hids: [] })),
    warnings: response.warnings,
  };
}

/** Confirmation backed by a backend dry run of the exact request. */
export function DryRunCommitDialog({
  request,
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  request: CommitRequest;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const [preview, setPreview] = useState<CommitPreview | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api.commit({ ...request, dryRun: true }).then(
      (response) => live && setPreview(previewOf(response)),
      (reason) => live && setFailure(errorText(reason)),
    );
    return () => {
      live = false;
    };
  }, [request]);
  return (
    <CommitConfirmModal
      open
      preview={preview}
      busy={busy}
      error={error ?? failure}
      getNotation={notationOf}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
