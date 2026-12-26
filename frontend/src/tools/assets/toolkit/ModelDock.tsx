import { useCallback, useEffect, useMemo, useState } from "react";
import type { ModelLanguage, ModelValidateResponse, ToolLaunchContext, ToolSlug } from "@/types/models";
import { api } from "@/api/client";
import { useCapabilities, useModelCommitMutation, useModelText } from "@/api/queries";
import { downloadText } from "@/domain/sysmlFormat";
import { getToolManifest } from "@/domain/manifests";
import { defaultModelPanel, useWorkspaceStore } from "@/store/useWorkspaceStore";
import { LANGUAGE_EXTENSION, ModelTextPanel, type ModelTextMode } from "@/components/model/ModelTextPanel";
import { ConfirmDialog } from "@/components/ui/Primitives";
import { errorText } from "./graph";

const VALIDATE_DELAY = 600;

export function exportModelText(soiHID: string, language: ModelLanguage, text: string) {
  downloadText(text, soiHID + LANGUAGE_EXTENSION[language]);
}

export interface ModelDockOptions {
  slug: ToolSlug;
  context: ToolLaunchContext;
  /** HIDs shown under Selection scope. */
  selection: string[];
  /** The canvas or table holds staged changes. */
  staging: boolean;
  /** Language of the active pane; the panel follows it unless a draft is open. */
  paneLanguage?: ModelLanguage;
}

/** The §6.4.2 Model Text Panel, ready to spread onto `ToolShell`. */
export function useModelDock({ slug, context, selection, staging, paneLanguage }: ModelDockOptions) {
  const manifest = getToolManifest(slug)!;
  const stored = useWorkspaceStore((s) => s.modelPanels[slug]);
  const setModelPanel = useWorkspaceStore((s) => s.setModelPanel);
  const setEditActive = useWorkspaceStore((s) => s.setModelTextEditActive);
  const toast = useWorkspaceStore((s) => s.toast);
  const panel = stored ?? defaultModelPanel(slug, context.focusNodeLabel);
  const features = useCapabilities().data?.features;
  const canRead = features?.["model.translate.read"] ?? false;
  const canWrite = features?.["model.translate.write"] ?? false;

  const nodes = useMemo(() => [...new Set(selection)].sort(), [selection]);
  const scope = panel.scope === "NODESET" && nodes.length > 0 ? "NODESET" : "SOI";
  const open = !panel.collapsed;
  const { language } = panel;

  const [mode, setMode] = useState<ModelTextMode>("read");
  const [draft, setDraft] = useState("");
  const [validation, setValidation] = useState<{ text: string; result: ModelValidateResponse } | null>(null);
  const [validating, setValidating] = useState(false);
  const [validateError, setValidateError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const commit = useModelCommitMutation();

  const query = useModelText(
    language,
    { scope, soi: context.soiHID, nodes: scope === "NODESET" ? nodes : undefined },
    open && canRead && mode === "read",
  );
  // The text a draft started from. A refetch must not replace it mid-edit.
  const [base, setBase] = useState("");
  const text = mode === "edit" ? base : (query.data ?? "");
  const dirty = mode === "edit" && draft !== base;

  const changeMode = useCallback(
    (next: ModelTextMode) => {
      if (next === "edit") {
        if (!setEditActive(true)) return;
        setBase(query.data ?? "");
        setDraft(query.data ?? "");
      } else setEditActive(false);
      setValidation(null);
      setValidateError(null);
      setMode(next);
    },
    [query.data, setEditActive],
  );
  useEffect(() => {
    if (mode !== "edit") return;
    return () => void setEditActive(false);
  }, [mode, setEditActive]);

  useEffect(() => {
    if (paneLanguage && mode === "read") setModelPanel(slug, { language: paneLanguage });
    // Only a pane change moves the language; the user may still switch it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paneLanguage]);

  const { soiHID } = context;
  const { toolId } = manifest;
  useEffect(() => {
    if (!dirty) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      setValidating(true);
      setValidateError(null);
      try {
        const result = await api.model.validate({ language, text: draft, soiHID, toolId }, abort.signal);
        if (!abort.signal.aborted) setValidation({ text: draft, result });
      } catch (error) {
        if (!abort.signal.aborted) setValidateError(errorText(error));
      } finally {
        if (!abort.signal.aborted) setValidating(false);
      }
    }, VALIDATE_DELAY);
    return () => {
      clearTimeout(timer);
      abort.abort();
      setValidating(false);
    };
  }, [dirty, draft, language, soiHID, toolId, attempt]);

  const runCommit = async () => {
    try {
      await commit.mutateAsync({ language, text: draft, soiHID, toolId });
      setConfirming(false);
      changeMode("read");
      toast("Model text committed", "success");
    } catch (error) {
      setConfirming(false);
      setValidateError(errorText(error));
    }
  };

  const summary = validation?.result.diffSummary;
  const readError = !canRead && features ? "The Backend does not provide model translation." : query.error ? errorText(query.error) : null;
  const setOpen = (next: boolean) => setModelPanel(slug, { collapsed: !next });

  return {
    modelTextOpen: open,
    // A collapsed panel would hide an open draft.
    onModelTextOpenChange: (next: boolean) => (next || !dirty) && setOpen(next),
    modelText: (
      <>
        <ModelTextPanel
          open={open}
          onOpenChange={(next) => (next || !dirty) && setOpen(next)}
          width={panel.width}
          onWidthChange={(width) => setModelPanel(slug, { width })}
          languages={manifest.modelTextLanguages}
          language={language}
          onLanguageChange={(next) => setModelPanel(slug, { language: next })}
          scope={scope}
          onScopeChange={(next) => setModelPanel(slug, { scope: next })}
          hasSelection={nodes.length > 0}
          text={text}
          loading={query.isLoading}
          error={validateError ?? readError}
          mode={mode}
          onModeChange={changeMode}
          editable={manifest.modelTextEditable && canWrite && !context.readOnly && scope === "SOI" && Boolean(query.data)}
          canvasStaging={staging}
          draft={draft}
          onDraftChange={setDraft}
          validation={validation?.result ?? null}
          validatedText={validation?.text ?? null}
          validating={validating}
          onValidate={() => setAttempt((value) => value + 1)}
          onCommit={() => setConfirming(true)}
          committing={commit.isPending}
          onExport={(lang, value) => exportModelText(soiHID, lang, value)}
        />
        <ConfirmDialog
          open={confirming}
          title="Commit model text?"
          confirmLabel="Commit"
          busy={commit.isPending}
          message={
            summary && (
              <div className="commit-preview">
                <span>
                  {`${summary.creates} created, ${summary.updates} updated, ${summary.relCreates} relationships added.`}
                </span>
                <span className="ui-muted">Elements omitted from the text are kept.</span>
              </div>
            )
          }
          onConfirm={runCommit}
          onCancel={() => setConfirming(false)}
        />
      </>
    ),
  };
}
