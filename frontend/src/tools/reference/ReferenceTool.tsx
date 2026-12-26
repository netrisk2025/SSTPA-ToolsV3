import { X } from "lucide-react";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import type { CoreNode, CoreRelationship, NodeLabel, ReferenceNode } from "@/types/models";
import { api } from "@/api/client";
import { useCommitMutation, useNodeDetail, useReferenceNode } from "@/api/queries";
import { ToolShell } from "@/components/shell/ToolShell";
import { Badge, Button, Checkbox, ConfirmDialog, IconButton, Modal, Select } from "@/components/ui/Primitives";
import { getToolManifest } from "@/domain/manifests";
import { NODE_SCHEMA, relationshipRule } from "@/domain/schema";
import { useWorkspaceStore } from "@/store/useWorkspaceStore";
import type { GraphIndex } from "../loss/support/graph";
import {
  errorText,
  useModelPanel,
  useRefresh,
  useSoIIndex,
  type AnalysisToolProps,
} from "../loss/support/toolSupport";
import { ReferenceBrowser } from "./ReferenceBrowser";
import { attackLevelFor, labelsForType, REFERENCE_TARGETS, referenceKey } from "./referenceData";
import { ReferenceInspector } from "./ReferenceInspector";

type Mode = "research" | "assignment";

/** Structural relationship that places a clone under its parent. */
const CLONE_PARENTS: Partial<Record<NodeLabel, { relType: string; parents: NodeLabel[] }>> = {
  Attack: { relType: "EXPLOITS", parents: ["Interface", "SystemFunction", "Component"] },
  Countermeasure: { relType: "HAS_COUNTERMEASURE", parents: ["Security"] },
  SecurityControl: { relType: "HAS_CONTROL", parents: ["Security"] },
  Component: { relType: "HAS_ELEMENT", parents: ["System"] },
  Hazard: { relType: "HAS_HAZARD", parents: ["Environment", "State"] },
};
const cloneLabels = (type: string) => labelsForType(type).filter((label) => CLONE_PARENTS[label]);

function CloneDialog({
  item,
  index,
  soiHID,
  onClose,
  onCloned,
}: {
  item: ReferenceNode;
  index: GraphIndex;
  soiHID: string;
  onClose: () => void;
  onCloned: (hid: string) => void;
}) {
  const labels = cloneLabels(item.externalType);
  const [label, setLabel] = useState<NodeLabel>(labels[0]);
  const rule = CLONE_PARENTS[label]!;
  const parents = index.list(...rule.parents).filter((node) => node.soiHID === soiHID);
  const [parentId, setParentId] = useState("");
  const parent = parents.find((node) => node.hid === parentId) ?? parents[0];
  const refresh = useRefresh();
  const clone = useMutation({
    mutationFn: async () => {
      const result = await api.reference.clone({
        soiHID,
        refFramework: item.frameworkName,
        refExternalId: item.externalId,
        createNewCoreLabel: label,
        parentId: parent.hid,
        // The endpoint links an Attack by EXPLOITS when no structural type is given.
        parentRelType: label === "Attack" ? undefined : rule.relType,
      });
      const hid = result.createdNodes.find(({ node }) => node.label === label)?.hid;
      if (!hid) throw new Error("The clone response did not include the new node.");
      // §6.5.16.7: the endpoint applies the default level only.
      const level = attackLevelFor(item);
      if (label === "Attack" && level !== "TACTIC") {
        try {
          await api.commit({ toolId: "sstpa.attack", soiHID, updateNodes: [{ id: hid, properties: { AttackLevel: level } }] });
        } catch (failure) {
          await refresh();
          throw new Error(`${hid} was created, but AttackLevel ${level} was not set: ${errorText(failure)}`);
        }
      }
      return hid;
    },
    onSuccess: async (hid) => {
      await refresh();
      onCloned(hid);
    },
  });
  return (
    <Modal
      open
      title="Clone into active SoI"
      onClose={onClose}
      dismissible={!clone.isPending}
      footer={
        <>
          <Button onClick={onClose} disabled={clone.isPending}>
            Cancel
          </Button>
          <Button variant="primary" busy={clone.isPending} disabled={!parent} onClick={() => clone.mutate()}>
            Clone
          </Button>
        </>
      }
    >
      <div className="sa-form">
        <dl className="ui-properties">
          <dt>Reference item</dt>
          <dd>
            <span className="ui-mono">{item.externalId}</span> {item.name}
          </dd>
          <dt>Active SoI</dt>
          <dd className="ui-mono">{soiHID}</dd>
        </dl>
        <Select
          label="Node type"
          value={label}
          onChange={(event) => {
            setLabel(event.target.value as NodeLabel);
            setParentId("");
          }}
          options={labels.map((value) => ({ value, label: `${NODE_SCHEMA[value].stereotype} ${NODE_SCHEMA[value].displayName}` }))}
        />
        <Select
          label={`Parent [:${rule.relType}]`}
          value={parent?.hid ?? ""}
          onChange={(event) => setParentId(event.target.value)}
          options={parents.map((node) => ({ value: node.hid, label: `${node.hid} ${node.name}` }))}
          error={parent ? null : `This SoI has no ${rule.parents.map((value) => NODE_SCHEMA[value].displayName).join(" or ")} node.`}
        />
        {clone.error && (
          <div className="ui-notice ui-tone-error" role="alert">
            {errorText(clone.error)}
          </div>
        )}
      </div>
    </Modal>
  );
}

function AssignmentBar({
  target,
  references,
  item,
  readOnly,
  onRemove,
}: {
  target: CoreNode;
  references: CoreRelationship[];
  item: ReferenceNode | null;
  readOnly: boolean;
  onRemove: (relationship: CoreRelationship) => void;
}) {
  const [overwrite, setOverwrite] = useState(false);
  const refresh = useRefresh();
  const toast = useWorkspaceStore((state) => state.toast);
  const attached = item !== null && references.some((edge) => edge.targetId === referenceKey(item));
  const compatible = item !== null && Boolean(REFERENCE_TARGETS[target.label]?.includes(item.externalType));
  const attach = useMutation({
    mutationFn: (node: ReferenceNode) =>
      api.reference.clone({
        soiHID: target.soiHID,
        targetNodeId: target.hid,
        refFramework: node.frameworkName,
        refExternalId: node.externalId,
        overwriteNonNull: overwrite,
      }),
    onSuccess: async (_, node) => {
      toast(`${target.hid} references ${node.externalId}.`, "success");
      await refresh();
    },
  });
  const reason = readOnly
    ? "Read-only"
    : !item
      ? "Select a reference item"
      : attached
        ? "Already attached"
        : !compatible
          ? `${item.externalType} cannot be referenced by ${NODE_SCHEMA[target.label].displayName}`
          : undefined;
  return (
    <div className="sa-bar">
      <span className="ui-mono">{NODE_SCHEMA[target.label].stereotype}</span>
      <strong>
        {target.hid} {target.name}
      </strong>
      {references.map((edge) => (
        <Badge key={edge.id} mono outline>
          {edge.targetId}
          {!readOnly && <IconButton icon={X} label={`Remove reference ${edge.targetId}`} onClick={() => onRemove(edge)} />}
        </Badge>
      ))}
      <span className="ui-spacer" />
      {attach.error && (
        <span className="ui-field-error" role="alert">
          {errorText(attach.error)}
        </span>
      )}
      <Checkbox
        label="Overwrite existing values"
        title="Empty name, description and reference fields are always filled"
        checked={overwrite}
        disabled={readOnly}
        onChange={setOverwrite}
      />
      <Button
        size="sm"
        variant="primary"
        busy={attach.isPending}
        disabled={reason !== undefined}
        title={reason}
        onClick={() => item && attach.mutate(item)}
      >
        Attach [:REFERENCES]
      </Button>
    </div>
  );
}

export function ReferenceTool({ context, onOpenNode }: AnalysisToolProps) {
  const manifest = getToolManifest("reference")!;
  const target = useNodeDetail(context.focusNodeHID);
  const targetNode = target.data && REFERENCE_TARGETS[target.data.node.label] ? target.data.node : null;
  const [requested, setRequested] = useState<Mode | null>(context.launchMode === "research" ? "research" : null);
  const mode: Mode = targetNode ? (requested ?? "assignment") : "research";
  const [framework, setFramework] = useState("ATT&CK");
  const [selected, setSelected] = useState<ReferenceNode | null>(null);
  const [lookup, setLookup] = useState<{ framework: string; externalId: string } | null>(null);
  const navigated = useReferenceNode(lookup?.externalId, lookup?.framework);
  const [cloning, setCloning] = useState(false);
  const [removing, setRemoving] = useState<CoreRelationship | null>(null);
  const { index } = useSoIIndex(context.soiHID);
  const commit = useCommitMutation();
  const toast = useWorkspaceStore((state) => state.toast);

  useEffect(() => {
    if (!lookup || !navigated.data) return;
    setFramework(lookup.framework);
    setSelected(navigated.data.node);
    setLookup(null);
  }, [lookup, navigated.data]);
  // Start where the target can reference something.
  const targetLabel = targetNode?.label;
  useEffect(() => {
    if (targetLabel === "SecurityControl") setFramework("NIST_800_53_R5");
    else if (targetLabel === "Component") setFramework("EMB3D");
  }, [targetLabel]);

  const selection = useMemo(() => (targetNode ? [targetNode.hid] : []), [targetNode]);
  const model = useModelPanel({ slug: "reference", context, selection, staged: false });
  const references = (target.data?.outgoing ?? []).filter((edge) => edge.type === "REFERENCES");
  const canClone = selected !== null && cloneLabels(selected.externalType).length > 0;

  return (
    <ToolShell<Mode>
      manifest={manifest}
      context={context}
      modes={[
        { value: "research", label: "Research" },
        {
          value: "assignment",
          label: "Assignment",
          disabled: !targetNode,
          title: targetNode ? undefined : "Open from a Control, Element, System, Hazard, Attack or Countermeasure",
        },
      ]}
      mode={mode}
      onModeChange={setRequested}
      error={target.error ? errorText(target.error) : navigated.error ? errorText(navigated.error) : null}
      toolbar={
        <Button
          size="sm"
          disabled={context.readOnly || !canClone || !index}
          title={
            context.readOnly
              ? "Read-only"
              : !selected
                ? "Select a reference item"
                : canClone
                  ? undefined
                  : `${selected.externalType} has no authorized Core node type`
          }
          onClick={() => setCloning(true)}
        >
          Clone into Active SoI
        </Button>
      }
      modelText={model.element}
      modelTextOpen={model.open}
      onModelTextOpenChange={model.setOpen}
    >
      {mode === "assignment" && targetNode && (
        <AssignmentBar
          target={targetNode}
          references={references}
          item={selected}
          readOnly={context.readOnly || !relationshipRule("REFERENCES", targetNode.label, "Reference")}
          onRemove={setRemoving}
        />
      )}
      <div className="sa-columns">
        <ReferenceBrowser
          framework={framework}
          onFrameworkChange={(next) => {
            setFramework(next);
            setSelected(null);
          }}
          selected={selected}
          onSelect={setSelected}
          allowedTypes={mode === "assignment" && targetNode ? REFERENCE_TARGETS[targetNode.label] : undefined}
        />
        <aside className="sa-side sa-side-end sa-wide" aria-label="Reference item">
          <div className="sa-block">
            <ReferenceInspector node={selected} onNavigate={(name, externalId) => setLookup({ framework: name, externalId })} />
          </div>
        </aside>
      </div>
      {cloning && selected && index && (
        <CloneDialog
          item={selected}
          index={index}
          soiHID={context.soiHID}
          onClose={() => setCloning(false)}
          onCloned={(hid) => {
            setCloning(false);
            toast(`${hid} created from ${selected.externalId}.`, "success");
            onOpenNode?.(hid);
          }}
        />
      )}
      <ConfirmDialog
        open={removing !== null}
        title="Remove reference?"
        message={
          <>
            <p>
              Deletes the [:REFERENCES] relationship to <span className="ui-mono">{removing?.targetId}</span>. The reference item and cloned
              property values are kept.
            </p>
            {commit.error && <p className="ui-field-error">{errorText(commit.error)}</p>}
          </>
        }
        confirmLabel="Remove"
        danger
        busy={commit.isPending}
        onCancel={() => {
          commit.reset();
          setRemoving(null);
        }}
        onConfirm={() =>
          removing &&
          targetNode &&
          commit.mutate(
            { toolId: "sstpa.reference", soiHID: targetNode.soiHID, deleteRelationships: [{ id: removing.id }] },
            { onSuccess: () => setRemoving(null) },
          )
        }
      />
    </ToolShell>
  );
}
