import { useMutation } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, type ModelRequest } from "@/api/client";
import { useCapabilities, useCommitMutation, useModelCommitMutation, useModelText } from "@/api/queries";
import { CommitConfirmModal } from "@/components/drawer/CommitConfirmModal";
import type { CommitPreview } from "@/components/drawer/drawerTypes";
import { LANGUAGE_EXTENSION, ModelTextPanel, type ModelTextMode } from "@/components/model/ModelTextPanel";
import type { ToolActions } from "@/components/shell/ToolShell";
import { getToolManifest } from "@/domain/manifests";
import { NODE_SCHEMA } from "@/domain/schema";
import { downloadText } from "@/domain/sysmlFormat";
import { defaultModelPanel, useWorkspaceStore } from "@/store/useWorkspaceStore";
import type {
  CommitRequest,
  CommitResponse,
  CoreNode,
  ModelLanguage,
  ModelValidateResponse,
  NodeLabel,
  ToolLaunchContext,
  ToolManifest,
  ToolSlug,
} from "@/types/models";
import { countStaged, isStaged, resolveStagedReferences, withoutStagedReferences, type Draft, type StageStep } from "./draft";

export interface ToolProps {
  context: ToolLaunchContext;
  onOpenNode?: (hid: string) => void;
  onOpenTool?: (slug: ToolSlug, focusHid?: string, mode?: string) => void;
  onSelectSoI?: (hid: string, name: string) => void;
}

export const getNotation = (label: NodeLabel) => NODE_SCHEMA[label];
export const manifestFor = (slug: ToolSlug): ToolManifest => {
  const manifest = getToolManifest(slug);
  if (!manifest) throw new Error(`Missing manifest: ${slug}`);
  return manifest;
};
export const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

const STAGED_ELSEWHERE = "Commit or revert staged changes first";
const NOTHING: Draft = {};

/** Host callbacks, falling back to the workspace store. */
export function useToolHost({ onOpenNode, onOpenTool, onSelectSoI }: ToolProps) {
  return useMemo(() => {
    const store = useWorkspaceStore.getState;
    return {
      openNode(hid: string) {
        if (isStaged(hid)) return;
        if (onOpenNode) onOpenNode(hid);
        else if (!store().openDrawer(hid)) store().toast(STAGED_ELSEWHERE, "warning");
      },
      openTool(slug: ToolSlug, focusHid?: string, mode?: string) {
        if (onOpenTool) onOpenTool(slug, focusHid, mode);
        else store().openTool(slug, { focusNodeHID: focusHid, launchMode: mode });
      },
      selectSoI(hid: string, name: string) {
        if (onSelectSoI) onSelectSoI(hid, name);
        else if (!store().setSoI(hid, name)) store().toast(STAGED_ELSEWHERE, "warning");
      },
    };
  }, [onOpenNode, onOpenTool, onSelectSoI]);
}
export type ToolHost = ReturnType<typeof useToolHost>;

function previewOf(draft: Draft, response: CommitResponse, names: (hid: string) => CoreNode | undefined): CommitPreview {
  const requested = new Set(draft.deleteNodes?.map(({ id }) => id));
  const { requirementsCreated, requirementsOrphaned, lossesInvalidated } = response.derivedChanges;
  const touched = [...response.updatedNodes, ...requested].flatMap((entry) =>
    typeof entry === "string" ? (names(entry) ?? []) : entry,
  );
  const title = (hid: string) => [hid, names(hid)?.name].filter(Boolean).join(" ");
  return {
    creates: response.createdNodes.length,
    updates: draft.updateNodes?.length ?? 0,
    deletes: response.deletedNodeHIDs.length,
    relCreates: response.createdRelationships.length,
    relUpdates: response.updatedRelationships.length,
    relDeletes: response.deletedRelationshipIds.length,
    items: [
      ...response.createdNodes.map(({ hid, node }) => `+ ${NODE_SCHEMA[node.label].stereotype} ${hid} ${node.name}`),
      ...(draft.updateNodes ?? [])
        .filter(({ id }) => !isStaged(id))
        .map(({ id, properties }) => `~ ${title(id)}: ${Object.keys(properties).join(", ")}`),
      ...response.deletedNodeHIDs.map((hid) => `− ${title(hid)}`),
      ...response.createdRelationships.map((rel) => `+ ${rel.sourceHID} ${rel.type} ${rel.targetHID}`),
      ...response.updatedRelationships.map((rel) => `~ ${rel.sourceHID} ${rel.type} ${rel.targetHID}`),
    ],
    orphans: response.deletedNodeHIDs.filter((hid) => !requested.has(hid)).flatMap((hid) => names(hid) ?? []),
    // The backend sends null when nobody is notified, as for a layout-only commit.
    peerOwners: (response.notifications.recipients ?? []).map((owner) => ({
      owner,
      hids: touched.filter((node) => node.owner === owner).map((node) => node.hid),
    })),
    warnings: [
      ...response.warnings,
      ...(requirementsCreated ? [`Requirements generated: ${requirementsCreated}`] : []),
      ...(requirementsOrphaned ? [`Requirements orphaned: ${requirementsOrphaned}`] : []),
      ...(lossesInvalidated.length ? [`Attack trees invalidated: ${lossesInvalidated.join(", ")}`] : []),
    ],
  };
}

export interface StagingOptions {
  slug: ToolSlug;
  context: ToolLaunchContext;
}

/** The tool's share of the workspace-wide staged delta. One tool stages at a time. */
export function useStaging({ slug, context }: StagingOptions) {
  const { toolId } = manifestFor(slug);
  const stagedEdits = useWorkspaceStore((s) => s.stagedEdits);
  const unsaved = useWorkspaceStore((s) => s.hasUnsavedChanges);
  const textEditing = useWorkspaceStore((s) => s.modelTextEditActive);
  const foreign = unsaved && stagedEdits.toolId !== toolId;
  const draft: Draft = unsaved && !foreign ? stagedEdits : NOTHING;
  const locked = context.readOnly ? "Read-only" : textEditing ? "Text editing active" : foreign ? STAGED_ELSEWHERE : null;

  const stage = useCallback(
    (step: StageStep): boolean => {
      const store = useWorkspaceStore.getState();
      const reason = context.readOnly
        ? "Read-only"
        : store.modelTextEditActive
          ? "Text editing active"
          : store.hasUnsavedChanges && store.stagedEdits.toolId !== toolId
            ? STAGED_ELSEWHERE
            : null;
      if (reason) {
        store.toast(reason, "warning");
        return false;
      }
      const next = step(store.hasUnsavedChanges ? store.stagedEdits : NOTHING);
      if (countStaged(next) === 0) store.clearStagedEdits();
      else store.setStagedEdits({ ...next, toolId, soiHID: context.soiHID });
      return true;
    },
    [toolId, context.soiHID, context.readOnly],
  );

  const [invalid, setInvalid] = useState<ReadonlySet<string>>(new Set());
  const onValidity = useCallback(
    (key: string, valid: boolean) =>
      setInvalid((current) => {
        if (current.has(key) === !valid) return current;
        const next = new Set(current);
        if (valid) next.delete(key);
        else next.add(key);
        return next;
      }),
    [],
  );
  return { draft, count: countStaged(draft), stage, locked, canEdit: !locked, invalid, onValidity };
}
export type Staging = ReturnType<typeof useStaging>;

export interface CommitFlowOptions extends StagingOptions {
  staging: Staging;
  nodes?: Map<string, CoreNode>;
  /** Rules that must hold before Commit is offered. */
  blockers?: string[];
  /** Adds derived edits, e.g. the diagram layout. */
  prepare?: (draft: Draft) => Draft;
  onCommitted?: (response: CommitResponse) => void;
}

/** Validate, Revert and Commit actions plus the confirmation dialog. */
export function useCommitFlow({ slug, context, staging, nodes, blockers = [], prepare, onCommitted }: CommitFlowOptions) {
  const { toolId } = manifestFor(slug);
  const check = useCommitMutation();
  const commit = useCommitMutation();
  const [dialog, setDialog] = useState<{ request: CommitRequest; preview: CommitPreview | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toast = useWorkspaceStore((s) => s.toast);

  // A finding refers to the delta it was computed from.
  useEffect(() => setError(null), [staging.draft]);

  const dryRun = async () => {
    const envelope = { toolId, soiHID: context.soiHID };
    let draft = prepare ? prepare(staging.draft) : staging.draft;
    const probe = withoutStagedReferences(draft);
    if (probe) {
      const { createdNodes } = await check.mutateAsync({ ...probe, ...envelope, dryRun: true });
      draft = resolveStagedReferences(draft, new Map(createdNodes.map(({ tempId, hid }) => [tempId, hid])));
    }
    const request: CommitRequest = { ...draft, ...envelope };
    const response = await check.mutateAsync({ ...request, dryRun: true });
    return { request, preview: previewOf(draft, response, (hid) => nodes?.get(hid)) };
  };
  const open = async () => {
    setError(null);
    try {
      setDialog(await dryRun());
    } catch (cause) {
      setError(errorText(cause));
    }
  };
  const confirm = async () => {
    if (!dialog) return;
    setError(null);
    try {
      const response = await commit.mutateAsync(dialog.request);
      useWorkspaceStore.getState().clearStagedEdits();
      setDialog(null);
      const { messagesGenerated } = response.notifications;
      toast(messagesGenerated ? `Committed. Owners notified: ${messagesGenerated}` : "Committed", "success");
      onCommitted?.(response);
    } catch (cause) {
      setError(errorText(cause));
    }
  };

  const reason = staging.locked ?? (staging.invalid.size ? "Invalid field value" : blockers[0]);
  const idle = staging.count === 0;
  const busy = check.isPending || commit.isPending;
  const actions: ToolActions = context.readOnly
    ? {}
    : {
        validate: {
          disabled: idle || Boolean(reason) || busy,
          title: reason,
          onRun: () => {
            setError(null);
            dryRun().then(
              () => toast("Staged changes are valid", "success"),
              (cause) => setError(errorText(cause)),
            );
          },
        },
        revert: { disabled: idle || busy, onRun: () => useWorkspaceStore.getState().clearStagedEdits() },
        commit: { disabled: idle || Boolean(reason), busy, title: reason, onRun: () => void open() },
      };
  const modal: ReactNode = (
    <CommitConfirmModal
      open={dialog !== null}
      preview={dialog?.preview ?? null}
      busy={commit.isPending}
      error={dialog ? error : null}
      getNotation={getNotation}
      onConfirm={() => void confirm()}
      onCancel={() => setDialog(null)}
    />
  );
  return { actions, modal, error: dialog ? null : error };
}

export interface ModelPanelOptions {
  slug: ToolSlug;
  context: ToolLaunchContext;
  /** SoI the text covers; defaults to the launch SoI. */
  soiHID?: string;
  /** HIDs for Selection scope. Staged nodes have no text yet. */
  selection: string[];
  canvasStaged: boolean;
  /** Overrides the stored choice, e.g. Flow follows its mode. */
  language?: ModelLanguage;
  onSelectHid?: (hid: string) => void;
}

const SHORT_NAME = /<'([^']+)'>/;

/** Docked SysML v2 / KerML 1.0 text for the diagram scope (§6.4.2). */
export function useModelPanel({ slug, context, soiHID, selection, canvasStaged, language: forced, onSelectHid }: ModelPanelOptions) {
  const manifest = manifestFor(slug);
  const stored = useWorkspaceStore((s) => s.modelPanels[slug]);
  const setPanel = useWorkspaceStore((s) => s.setModelPanel);
  const panel = stored ?? defaultModelPanel(slug, context.focusNodeLabel);
  const language = forced ?? panel.language;
  const open = !panel.collapsed;
  const soi = soiHID ?? context.soiHID;
  const nodes = selection.filter((hid) => !isStaged(hid));
  const scope = panel.scope === "NODESET" && nodes.length ? "NODESET" : "SOI";

  const query = useModelText(language, { scope, soi, nodes: scope === "NODESET" ? nodes : undefined }, open);
  const writable = useCapabilities().data?.features["model.translate.write"] === true;
  const text = query.data ?? "";

  const [mode, setMode] = useState<ModelTextMode>("read");
  const [draft, setDraft] = useState("");
  const [checked, setChecked] = useState<{ text: string; result: ModelValidateResponse } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const validate = useMutation({ mutationFn: (body: ModelRequest) => api.model.validate(body), retry: false });
  const commit = useModelCommitMutation();
  const [error, setError] = useState<string | null>(null);

  const editing = mode === "edit";
  const leave = useCallback(() => {
    setMode("read");
    setChecked(null);
    setError(null);
    useWorkspaceStore.getState().setModelTextEditActive(false);
  }, []);
  const active = useRef(false);
  active.current = editing;
  useEffect(() => () => void (active.current && useWorkspaceStore.getState().setModelTextEditActive(false)), []);

  const body = (value: string): ModelRequest => ({ language, text: value, soiHID: soi, toolId: manifest.toolId });
  const runValidation = (value: string) =>
    validate.mutateAsync(body(value)).then(
      (result) => {
        setChecked({ text: value, result });
        setError(null);
      },
      (cause) => setError(errorText(cause)),
    );
  const latest = useRef(runValidation);
  latest.current = runValidation;
  useEffect(() => {
    if (!editing || draft === text) return;
    const timer = setTimeout(() => void latest.current(draft), 700);
    return () => clearTimeout(timer);
  }, [editing, draft, text]);

  const lines = useMemo(() => text.split("\n"), [text]);
  const selected = nodes[0];
  const line = useMemo(() => (selected ? lines.findIndex((row) => row.includes(`<'${selected}'>`)) + 1 : 0), [lines, selected]);
  const diff = checked?.result.diffSummary;

  const modelText = manifest.modelTextLanguages.length > 0 && (
    <>
      <ModelTextPanel
        open={open}
        onOpenChange={(next) => setPanel(slug, { collapsed: !next })}
        width={panel.width}
        onWidthChange={(width) => setPanel(slug, { width })}
        languages={forced ? [forced] : manifest.modelTextLanguages}
        language={language}
        onLanguageChange={(next) => setPanel(slug, { language: next })}
        scope={scope}
        onScopeChange={(next) => setPanel(slug, { scope: next })}
        hasSelection={nodes.length > 0}
        text={text}
        loading={query.isFetching}
        error={error ?? (query.error ? errorText(query.error) : null)}
        mode={mode}
        onModeChange={(next) => {
          if (next === "read") leave();
          else if (useWorkspaceStore.getState().setModelTextEditActive(true)) {
            setDraft(text);
            setMode("edit");
          }
        }}
        editable={manifest.modelTextEditable && writable && !context.readOnly}
        canvasStaging={canvasStaged}
        draft={draft}
        onDraftChange={setDraft}
        validation={checked?.result ?? null}
        validatedText={checked?.text ?? null}
        validating={validate.isPending}
        onValidate={() => void runValidation(draft)}
        onCommit={() => setConfirming(true)}
        committing={commit.isPending}
        onExport={(lang, value) => downloadText(value, (soi || "capability") + LANGUAGE_EXTENSION[lang])}
        selectedLines={line ? { start: line, end: line } : null}
        onCaretLineChange={
          onSelectHid &&
          ((caret) => {
            for (let index = Math.min(caret, lines.length) - 1; index >= 0; index -= 1) {
              const hid = lines[index].match(SHORT_NAME)?.[1];
              if (hid) return onSelectHid(hid);
            }
          })
        }
      />
      <CommitConfirmModal
        open={confirming}
        title="Commit text changes?"
        preview={diff ? { ...diff, orphans: [], peerOwners: [], warnings: [] } : null}
        busy={commit.isPending}
        error={error}
        getNotation={getNotation}
        onCancel={() => setConfirming(false)}
        onConfirm={() =>
          commit.mutateAsync(body(draft)).then(
            () => {
              setConfirming(false);
              leave();
              useWorkspaceStore.getState().toast("Committed", "success");
            },
            (cause) => setError(errorText(cause)),
          )
        }
      />
    </>
  );
  return { modelText, modelTextOpen: open, onModelTextOpenChange: (next: boolean) => setPanel(slug, { collapsed: !next }) };
}
