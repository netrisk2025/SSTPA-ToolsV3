import { useMemo, useState } from "react";
import { useControlsBaseline, useControlsCommitMutation } from "@/api/queries";
import { CommitConfirmModal } from "@/components/drawer/CommitConfirmModal";
import { ToolShell } from "@/components/shell/ToolShell";
import { Badge, ConfirmDialog, EmptyState } from "@/components/ui/Primitives";
import { getToolManifest } from "@/domain/manifests";
import { downloadText } from "@/domain/sysmlFormat";
import { useWorkspaceStore } from "@/store/useWorkspaceStore";
import { FindingsPanel } from "../loss/lossPanels";
import { notationOf } from "../loss/support/CommitDialog";
import { prop } from "../loss/support/graph";
import {
  errorText,
  useDiagramExports,
  useModelPanel,
  useSoIIndex,
  useUnsavedGuard,
  type AnalysisToolProps,
} from "../loss/support/toolSupport";
import { CategorizationView } from "./CategorizationView";
import {
  baselineFindings,
  baselineFrom,
  changedParts,
  commitBody,
  commitPreview,
  controlRows,
  isStage,
  srtm,
  STAGES,
  traceExport,
  traceRows,
  type Baseline,
} from "./controlsModel";
import { ExpansionView } from "./ExpansionView";
import { ResilienceView } from "./ResilienceView";
import { SurvivabilityView } from "./SurvivabilityView";
import { TailoringView } from "./TailoringView";
import { useTaxonomy } from "./taxonomy";
import { TraceabilityView } from "./TraceabilityView";

type Mode = "categorization" | "resilience" | "survivability" | "expansion" | "tailoring" | "traceability";
const MODES: Array<{ value: Mode; label: string }> = [
  { value: "categorization", label: "Categorization & Baseline" },
  { value: "resilience", label: "Cyber Resilience (CREF)" },
  { value: "survivability", label: "Cyber Survivability (CSA)" },
  { value: "expansion", label: "CSA Expansion" },
  { value: "tailoring", label: "Tailoring & Mapping" },
  { value: "traceability", label: "Traceability" },
];

export function ControlsTool({ context, onOpenNode }: AnalysisToolProps) {
  const manifest = getToolManifest("controls")!;
  const { index: live, error: graphError } = useSoIIndex(context.soiHID);
  const query = useControlsBaseline(context.soiHID);
  const taxonomy = useTaxonomy();
  const commit = useControlsCommitMutation();
  const toast = useWorkspaceStore((state) => state.toast);
  const [mode, setMode] = useState<Mode>(
    MODES.find((item) => item.value === context.launchMode)?.value ??
      (context.focusNodeLabel === "SecurityControl" ? "tailoring" : "categorization"),
  );
  const [draft, setDraft] = useState<{ value: Baseline; stamp: string } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [findingsOpen, setFindingsOpen] = useState(false);
  const [presentation, setPresentation] = useState<"table" | "graph">("table");
  const [dialog, setDialog] = useState<"commit" | "revert" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const node = query.data?.baselineNode ?? null;
  const base = useMemo(() => (query.data ? baselineFrom(query.data) : null), [query.data]);
  const baseline = draft?.value ?? base;
  const stamp = `${node?.hid} ${node?.lastTouch}`;
  const changes = useMemo(() => (draft && base ? changedParts(draft.value, base) : []), [draft, base]);
  // The commit service has no version check, so a changed baseline is detected here.
  const stale = changes.length > 0 && draft!.stamp !== stamp;
  useUnsavedGuard(changes.length > 0 && !context.readOnly);
  const change = (value: Baseline) => setDraft({ value, stamp: draft?.stamp ?? stamp });

  const rows = useMemo(() => (baseline && live ? controlRows(baseline, live, taxonomy) : []), [baseline, live, taxonomy]);
  const findings = useMemo(() => (baseline ? baselineFindings(baseline, rows, taxonomy) : []), [baseline, rows, taxonomy]);
  const errors = findings.filter((item) => item.severity === "ERROR");
  const chains = useMemo(
    () => (baseline && live && mode === "traceability" ? traceRows(baseline, rows, live, taxonomy) : []),
    [baseline, rows, live, taxonomy, mode],
  );
  // Launch focus applies until another control is selected.
  const focused = context.focusNodeLabel === "SecurityControl" ? rows.find((row) => row.mapped?.hid === context.focusNodeHID) : undefined;
  const activeId = selected ?? focused?.control.controlId ?? null;
  const activeRow = rows.find((row) => row.control.controlId === activeId);
  const selection = useMemo(() => (activeRow?.mapped ? [activeRow.mapped.hid] : []), [activeRow?.mapped]);
  const model = useModelPanel({
    slug: "controls",
    context,
    selection,
    staged: changes.length > 0,
    onSelectHid: (hid) => {
      const row = rows.find((item) => item.mapped?.hid === hid);
      if (row) setSelected(row.control.controlId);
    },
  });
  const readOnly = context.readOnly || model.editing || stale;
  const diagram = useDiagramExports(
    `${context.soiHID}-controls-traceability`,
    `Controls traceability ${context.soiHID}`,
    mode === "traceability" && presentation === "graph" && chains.length > 0,
  );

  const error = query.error ?? graphError;
  if (!baseline || !base || !live)
    return (
      <ToolShell manifest={manifest} context={context} error={error ? errorText(error) : null}>
        <EmptyState title={error ? "No data" : "Loading"} />
      </ToolShell>
    );
  const storedStatus = node ? prop(node, "Status") : "";
  const stored = STAGES.indexOf(isStage(storedStatus) ? storedStatus : "DRAFT");
  const reached = STAGES.indexOf(baseline.lifecycleState);
  const discard = () => {
    setDraft(null);
    commit.reset();
    setDialog(null);
  };
  const runCommit = () =>
    commit.mutate(commitBody(baseline, context.soiHID), {
      onSuccess: async () => {
        const result = await query.refetch();
        discard();
        if (result.isError) setNotice(`The baseline is committed. Refresh failed: ${errorText(result.error)}`);
        else toast("Controls baseline committed.", "success");
      },
    });
  const save = (content: string, name: string, format: "csv" | "md") =>
    downloadText(content, `${context.soiHID}-${name}.${format}`, `${format === "csv" ? "text/csv" : "text/markdown"};charset=utf-8`);

  return (
    <ToolShell<Mode>
      manifest={manifest}
      context={context}
      modes={MODES}
      mode={mode}
      onModeChange={setMode}
      error={
        stale
          ? "The stored baseline changed after these edits were staged. Revert to continue."
          : (notice ?? (error ? errorText(error) : taxonomy.error ? `Reference Data: ${errorText(taxonomy.error)}` : null))
      }
      stagedCount={changes.length}
      actions={{
        revert: { disabled: changes.length === 0, onRun: () => setDialog("revert") },
        commit: {
          disabled: readOnly || changes.length === 0 || errors.length > 0 || taxonomy.isLoading,
          title: errors[0] && `${errors[0].hid}: ${errors[0].message}`,
          onRun: () => {
            commit.reset();
            setDialog("commit");
          },
        },
        exports: [
          { id: "srtm-csv", label: "SRTM CSV", disabled: rows.length === 0, onRun: () => save(srtm(rows, "csv"), "srtm", "csv") },
          { id: "srtm-md", label: "SRTM Markdown", disabled: rows.length === 0, onRun: () => save(srtm(rows, "md"), "srtm", "md") },
          {
            id: "trace-csv",
            label: "Traceability CSV",
            disabled: rows.length === 0 || taxonomy.isLoading,
            onRun: () => save(traceExport(traceRows(baseline, rows, live, taxonomy), "csv"), "controls-traceability", "csv"),
          },
          {
            id: "trace-md",
            label: "Traceability Markdown",
            disabled: rows.length === 0 || taxonomy.isLoading,
            onRun: () => save(traceExport(traceRows(baseline, rows, live, taxonomy), "md"), "controls-traceability", "md"),
          },
          ...diagram.options,
        ],
      }}
      modelText={model.element}
      modelTextOpen={model.open}
      onModelTextOpenChange={model.setOpen}
    >
      <div className="sa-bar">
        <span className="ui-mono">{notationOf("ControlsBaseline").stereotype}</span>
        {node ? (
          <button type="button" className="ui-link ui-mono" disabled={!onOpenNode} onClick={() => onOpenNode?.(node.hid)}>
            {node.hid}
          </button>
        ) : (
          <Badge outline>not yet committed</Badge>
        )}
        <ol className="sa-pills" aria-label="Baseline lifecycle" style={{ listStyle: "none", margin: 0, padding: 0, alignItems: "center" }}>
          {STAGES.map((stage, at) => (
            <li key={stage} aria-current={at === reached ? "step" : undefined}>
              <button
                type="button"
                className="sa-pill"
                aria-pressed={at === reached}
                disabled={readOnly || at > stored + 1 || (at > stored && errors.length > 0)}
                title={
                  at > stored + 1 ? "Stages advance one at a time" : at > stored && errors.length > 0 ? "Resolve validation errors first" : undefined
                }
                onClick={() => change({ ...baseline, lifecycleState: stage })}
              >
                {stage}
              </button>
              {at < STAGES.length - 1 && <span aria-hidden="true"> →</span>}
            </li>
          ))}
        </ol>
        {node && !isStage(storedStatus) && (
          <Badge tone="warning" title="Commit replaces it with the stage shown">
            Stored status {storedStatus || "Null"}
          </Badge>
        )}
        <span className="ui-spacer" />
        <span className="ui-muted">
          C {baseline.categorization.confidentiality} / I {baseline.categorization.integrity} / A {baseline.categorization.availability}
        </span>
        <span className="ui-count">{baseline.controls.length} controls</span>
      </div>
      <FindingsPanel
        findings={findings}
        open={findingsOpen}
        onToggle={setFindingsOpen}
        onSelect={(id) => {
          if (/^CSA-/.test(id)) return setMode("survivability");
          if (rows.some((row) => row.control.controlId === id)) {
            setSelected(id);
            return setMode("tailoring");
          }
          setMode("resilience");
        }}
      />
      {mode === "categorization" && (
        <CategorizationView baseline={baseline} soiHID={context.soiHID} taxonomy={taxonomy} readOnly={readOnly} onChange={change} />
      )}
      {mode === "resilience" && <ResilienceView baseline={baseline} taxonomy={taxonomy} readOnly={readOnly} onChange={change} />}
      {mode === "survivability" && (
        <SurvivabilityView
          key={taxonomy.csa.length}
          baseline={baseline}
          taxonomy={taxonomy}
          live={live}
          readOnly={readOnly}
          onChange={change}
          onOpenNode={onOpenNode}
        />
      )}
      {mode === "expansion" && (
        <ExpansionView baseline={baseline} soiHID={context.soiHID} taxonomy={taxonomy} readOnly={readOnly} onChange={change} />
      )}
      {mode === "tailoring" && (
        <TailoringView
          baseline={baseline}
          rows={rows}
          live={live}
          taxonomy={taxonomy}
          soi={{ hid: context.soiHID, name: context.soiName }}
          selected={activeId}
          readOnly={readOnly}
          onSelect={setSelected}
          onChange={change}
          onOpenNode={onOpenNode}
        />
      )}
      {mode === "traceability" && (
        <TraceabilityView
          rows={chains}
          taxonomy={taxonomy}
          presentation={presentation}
          svgRef={diagram.svgRef}
          onPresentation={setPresentation}
          onOpenNode={onOpenNode}
        />
      )}
      {dialog === "commit" && (
        <CommitConfirmModal
          open
          preview={commitPreview(
            rows,
            changes,
            node !== null,
            findings.filter((item) => item.severity === "WARNING" && !/^No mapped SecurityControl|has no Requirement$/.test(item.message)).map((item) => `${item.hid} ${item.message}`.trim()),
          )}
          busy={commit.isPending}
          error={commit.error ? errorText(commit.error) : null}
          getNotation={notationOf}
          onConfirm={runCommit}
          onCancel={() => setDialog(null)}
        />
      )}
      <ConfirmDialog
        open={dialog === "revert"}
        title="Discard staged changes?"
        message={`${changes.length} staged ${changes.length === 1 ? "change" : "changes"} will be discarded.`}
        confirmLabel="Discard"
        danger
        onCancel={() => setDialog(null)}
        onConfirm={discard}
      />
    </ToolShell>
  );
}
