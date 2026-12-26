import { useMutation } from "@tanstack/react-query";
import { BookOpen, Maximize2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { CoreNode, ReferenceNode, ToolLaunchContext } from "@/types/models";
import { api } from "@/api/client";
import { useGoalKeeperList, useLossCommitMutation, useLossTree } from "@/api/queries";
import { CommitConfirmModal } from "@/components/drawer/CommitConfirmModal";
import { ToolShell } from "@/components/shell/ToolShell";
import type { DiagramCanvasHandle, DiagramContextMenuEvent } from "@/components/sysml";
import {
  Badge,
  Button,
  ConfirmDialog,
  ContextMenu,
  EmptyState,
  IconButton,
  Modal,
  SegmentedControl,
  Select,
  SplitPane,
  type StatusTone,
} from "@/components/ui/Primitives";
import { evaluateMetrics, pathSummary } from "@/domain/lossEngine";
import { getToolManifest } from "@/domain/manifests";
import { NODE_SCHEMA } from "@/domain/schema";
import { downloadText } from "@/domain/sysmlFormat";
import { useWorkspaceStore } from "@/store/useWorkspaceStore";
import { ReferencePickerModal } from "../reference/ReferenceBrowser";
import { attackLevelFor, REFERENCE_TARGETS } from "../reference/referenceData";
import {
  advisoryFindings,
  addChild,
  blockingFindings,
  capacityOf,
  changesOf,
  commitPreview,
  commitRequest,
  decide,
  draftFrom,
  expandSubAttacks,
  gateOf,
  isSavedView,
  moveInSequence,
  nextGate,
  removeEdge,
  setGate,
  setNodeProperties,
  treeModel,
  type EdgeDecision,
  type LossDraft,
  type LossView,
  type TreeEdge,
  type TreeFinding,
} from "./lossDraft";
import { AddChildDialog, DisplayDialog, MetricDefinitionsDialog, ReasonDialog, TypeColorsDialog, type ChildLabel } from "./lossDialogs";
import { treeMenu, type MenuHandlers } from "./lossMenu";
import { CapacityBanner, FindingsPanel, MetricSummaryBar } from "./lossPanels";
import { allPaths, derivedAssetRecord, describePath, meets, pathsCsv, printHtmlReport, residualReport, residualReportHtml, treeJson, treeMarkdown } from "./lossPaths";
import { hasAttacks, traceCoverage } from "./lossTrace";
import { PathAnalysisView } from "./PathAnalysisView";
import { assurances, criticalities, isDraftId, prop, readMetrics, type GraphIndex } from "./support/graph";
import { notationOf } from "./support/CommitDialog";
import {
  errorText,
  useDiagramExports,
  useModelPanel,
  useRefresh,
  useSoIIndex,
  useUnsavedGuard,
  type AnalysisToolProps,
} from "./support/toolSupport";
import { TraceCoverageView } from "./TraceCoverageView";
import { TreeCanvas, type Selection } from "./TreeCanvas";
import { TreeInspector, type TreeActions } from "./TreeInspector";

type Mode = "trace" | "tree" | "paths";
type Dialog =
  | { kind: "no-attacks" | "rebuild" | "revert" | "commit" | "metrics" | "colors" | "display" }
  | { kind: "reason"; edge: TreeEdge; decision: EdgeDecision }
  | { kind: "child"; parent: string; label: ChildLabel }
  | { kind: "clone"; parent: string; label: "Attack" | "Countermeasure" };

const STATUS_TONE: Record<string, StatusTone> = {
  INVALIDATED: "error",
  BASELINED: "success",
  EXPORTED: "success",
  ANALYST_REFINED: "accent",
};

/** Losses relevant to the invoking node, SRS §6.5.10.4. */
function lossesFor(index: GraphIndex, context: ToolLaunchContext): CoreNode[] {
  const losses = index.list("Loss");
  const hid = context.focusNodeHID;
  switch (hid ? context.focusNodeLabel : null) {
    case "Loss":
      return losses.filter((loss) => loss.hid === hid);
    case "Asset":
      return losses.filter((loss) => index.out(hid!, "HAS_LOSS").some((edge) => edge.targetHID === loss.hid));
    case "Environment":
      return losses.filter((loss) => index.out(loss.hid, "HAS_ENVIRONMENT").some((edge) => edge.targetHID === hid));
    case "Attack":
    case "Countermeasure":
    case "State":
    case "Component":
    case "Interface":
    case "SystemFunction": {
      const trees = new Set([...index.in(hid!, "AT_RELATES_TO"), ...index.out(hid!, "AT_RELATES_TO")].map((edge) => edge.properties.LossHID));
      return losses.filter((loss) => trees.has(loss.hid));
    }
    default:
      return losses;
  }
}

export function LossTool({ context, onOpenNode, onOpenTool }: AnalysisToolProps) {
  const manifest = getToolManifest("loss")!;
  const { index, error, isLoading } = useSoIIndex(context.soiHID);
  const [chosen, setChosen] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [staged, setStaged] = useState(false);
  const matching = useMemo(() => (index ? lossesFor(index, context) : []), [index, context]);
  const all = useMemo(() => index?.list("Loss") ?? [], [index]);
  const candidates = showAll ? all : matching;
  // One match opens directly.
  const hid = chosen ?? (matching.length === 1 ? matching[0].hid : null);
  const loss = index?.node(hid);

  if (!index || !loss)
    return (
      <ToolShell manifest={manifest} context={context} error={error ? errorText(error) : null}>
        {!index ? (
          <EmptyState title={isLoading ? "Loading" : "No data"} />
        ) : (
          <>
            <div className="sa-bar">
              <strong>Select Loss</strong>
              <span className="ui-count">{candidates.length}</span>
              {matching.length < all.length && (
                <Button size="sm" variant="ghost" onClick={() => setShowAll(!showAll)}>
                  {showAll ? `Related to ${context.focusNodeHID}` : "All Losses"}
                </Button>
              )}
            </div>
            {candidates.length === 0 ? (
              <EmptyState title={context.focusNodeHID && !showAll ? `No Loss references ${context.focusNodeHID}` : "No Loss in this SoI"} />
            ) : (
              <div className="ui-table-wrap" style={{ flex: 1, minHeight: 0 }}>
                <table className="ui-table">
                  <thead>
                    <tr>
                      {["HID", "Name", "Asset", "Environment", "AttackTreeStatus", "Version", "Paths"].map((name) => (
                        <th key={name} scope="col">
                          {name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {candidates.map((node) => {
                      const asset = index.node(index.in(node.hid, "HAS_LOSS")[0]?.sourceHID);
                      const environment = index.node(index.out(node.hid, "HAS_ENVIRONMENT")[0]?.targetHID);
                      return (
                        <tr key={node.hid} onClick={() => setChosen(node.hid)}>
                          <td>
                            <button type="button" className="ui-link ui-mono">
                              {node.hid}
                            </button>
                          </td>
                          <td>{node.name}</td>
                          <td>{asset?.name}</td>
                          <td>{environment?.name}</td>
                          <td>{prop(node, "AttackTreeStatus") || "NOT_BUILT"}</td>
                          <td className="ui-numeric">{prop(node, "AttackTreeVersion")}</td>
                          <td className="ui-numeric">{prop(node, "PathCount")}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </ToolShell>
    );
  return (
    <LossWorkspace
      key={loss.hid}
      loss={loss}
      live={index}
      context={context}
      onStaged={setStaged}
      onOpenLoss={setChosen}
      onOpenNode={onOpenNode}
      onOpenTool={onOpenTool}
      picker={
        <Select
          aria-label="Loss"
          value={loss.hid}
          disabled={staged}
          title={staged ? "Commit or revert staged changes first" : undefined}
          onChange={(event) => setChosen(event.target.value)}
          options={(matching.some((node) => node.hid === loss.hid) ? matching : all).map((node) => ({ value: node.hid, label: `${node.hid} ${node.name}` }))}
        />
      }
    />
  );
}

/* ------------------------------------------------------------ workspace */

function LossWorkspace({
  loss,
  live,
  context,
  picker,
  onStaged,
  onOpenLoss,
  onOpenNode,
  onOpenTool,
}: AnalysisToolProps & {
  loss: CoreNode;
  live: GraphIndex;
  picker: ReactNode;
  onStaged: (staged: boolean) => void;
  onOpenLoss: (hid: string) => void;
}) {
  const manifest = getToolManifest("loss")!;
  const toast = useWorkspaceStore((state) => state.toast);
  const refresh = useRefresh();
  const built = Boolean(loss.properties.AttackTreeJSON);
  const treeQuery = useLossTree(built ? loss.hid : null);
  const goals = useGoalKeeperList(context.soiHID);
  const commit = useLossCommitMutation(loss.hid);
  const [mode, setMode] = useState<Mode>("trace");
  const [draft, setDraft] = useState<LossDraft | null>(null);
  const [analysis, setAnalysis] = useState<"SCALAR" | "SCENARIO" | null>(null);
  const [selection, setSelection] = useState<Selection>(null);
  const [path, setPath] = useState<string[] | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [menu, setMenu] = useState<DiagramContextMenuEvent | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [findingsOpen, setFindingsOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [ratio, setRatio] = useState(0.52);
  const viewport = useRef<LossView["viewport"] | null>(null);
  const canvas = useRef<DiagramCanvasHandle>(null);

  const coverage = useMemo(() => traceCoverage(live, loss.hid), [live, loss.hid]);
  const tree = built ? treeQuery.data : undefined;
  const base = useMemo(() => (tree ? draftFrom(tree) : null), [tree]);
  const current = draft ?? base;
  const model = useMemo(() => (tree && current ? treeModel(tree, current, live) : null), [tree, current, live]);
  const changes = useMemo(() => (current && base ? changesOf(current, base) : null), [current, base]);
  const staged = draft ? (changes?.total ?? 0) : 0;
  const semantic = draft ? (changes?.semantic ?? 0) : 0;
  const stale = staged > 0 && draft!.baseVersion !== base?.baseVersion;
  useUnsavedGuard(staged > 0 && !context.readOnly);
  useEffect(() => {
    onStaged(staged > 0);
    return () => onStaged(false);
  }, [staged, onStaged]);

  const selectedHids = useMemo(
    () => (selection?.type === "node" && !isDraftId(selection.id) ? [selection.id] : [loss.hid]),
    [selection, loss.hid],
  );
  const text = useModelPanel({
    slug: "loss",
    context,
    selection: selectedHids,
    staged: staged > 0,
    onSelectHid: (hid) => {
      if (model?.node(hid)) setSelection({ type: "node", id: hid });
    },
  });
  const readOnly = context.readOnly || text.editing || stale;

  /* analysis */
  const profile = current?.analysisProfile;
  const analysisMode = analysis ?? profile?.mode ?? "SCALAR";
  const evaluation = useMemo(() => {
    if (!model || !profile) return null;
    try {
      return { result: evaluateMetrics(model.graph, analysisMode, profile.scenarioBudget), error: null };
    } catch (failure) {
      return { result: null, error: errorText(failure) };
    }
  }, [model, profile, analysisMode]);
  const capacity = useMemo(() => (model ? capacityOf(model) : null), [model]);
  const summary = useMemo(() => {
    if (!model) return null;
    try {
      return pathSummary(model.graph);
    } catch {
      return null;
    }
  }, [model]);
  const goal = goals.data?.find((item) => item.loss?.hid === loss.hid)?.status;
  const treeStatus = prop(tree?.loss ?? loss, "AttackTreeStatus") || "NOT_BUILT";
  const { findings, blocking } = useMemo(() => {
    if (!model || !tree || !current) return { findings: [], blocking: [] };
    const blocking = blockingFindings(model, current, live);
    const root = evaluation?.result?.root ?? {};
    const terminals = model.nodes.filter((node) => ["Attack", "Asset", "DerivedAsset"].includes(node.label) && model.out(node.hid).length === 0);
    const metrics = current.metricDefinitions.flatMap((definition): TreeFinding[] => [
      ...(meets(definition, root[definition.metricName]) === false
        ? [{ severity: "WARNING" as const, hid: loss.hid, message: `${definition.metricName} fails its acceptance threshold` }]
        : []),
      ...(terminals.some((node) => Object.hasOwn(readMetrics(node), definition.metricName))
        ? []
        : [{ severity: "WARNING" as const, hid: loss.hid, message: `${definition.metricName} has no leaf values; LeafDefault applies` }]),
    ]);
    return {
      blocking,
      findings: [
        ...tree.findings.map((item): TreeFinding => ({ severity: item.severity, hid: item.affectedHID, message: item.description || item.findingType })),
        ...blocking,
        ...(evaluation?.error ? [{ severity: "ERROR" as const, hid: loss.hid, message: evaluation.error }] : []),
        ...advisoryFindings(model, live, coverage.asset?.hid),
        ...metrics,
        ...(treeStatus === "BASELINED" && goal && goal !== "Complete"
          ? [{ severity: "WARNING" as const, hid: loss.hid, message: "Loss is baselined with an incomplete Goal Structure" }]
          : []),
        ...(evaluation?.result?.findings ?? []).map((item): TreeFinding => ({ severity: "WARNING", hid: item.nodeId, message: item.message })),
      ],
    };
  }, [model, tree, current, live, evaluation, coverage.asset, loss.hid, treeStatus, goal]);
  const invalid = useMemo(() => new Set(findings.filter((item) => item.severity === "ERROR").map((item) => item.hid)), [findings]);

  /* service actions */
  const settleTree = () => {
    setDraft(null);
    setSelection(null);
    setPath(null);
    commit.reset();
  };
  const build = useMutation({
    mutationFn: () =>
      api.loss.autobuild(loss.hid, {
        // The Loss node carries the version even when its tree cannot be read.
        expectedVersion: Number(loss.properties.AttackTreeVersion ?? 0),
        rebuild: built,
        stateGate: model && gateOf(model.edges, loss.hid, "Loss") === "SAND" ? "SAND" : "OR",
      }),
    onSuccess: async () => {
      setNotice(null);
      await refresh();
      settleTree();
      setDialog(null);
      toast(built ? "Attack Tree rebuilt." : "Attack Tree built.", "success");
    },
  });
  const reconcile = useMutation({
    mutationFn: () => api.loss.validate(loss.hid),
    onSuccess: async (result) => {
      setNotice(null);
      if (result.findings.some((item) => item.severity === "ERROR")) setFindingsOpen(true);
      await refresh();
    },
  });
  const openTree = () => {
    setDialog(null);
    setMode("tree");
    if (treeStatus === "INVALIDATED") setFindingsOpen(true);
    if (context.readOnly) return;
    if (built) reconcile.mutate();
    else build.mutate();
  };
  const proceed = () => (hasAttacks(live, coverage) ? openTree() : setDialog({ kind: "no-attacks" }));
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    if (coverage.level === "full") proceed();
    // The open sequence runs once per Loss.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const clone = useMutation({
    mutationFn: async ({ item, parent, label }: { item: ReferenceNode; parent: string; label: "Attack" | "Countermeasure" }) => {
      if (label === "Countermeasure") {
        const security = live.list("Security")[0];
        if (!security) throw new Error("The SoI has no Security node to own a Countermeasure.");
        const response = await api.reference.clone({
          soiHID: context.soiHID,
          refFramework: item.frameworkName,
          refExternalId: item.externalId,
          createNewCoreLabel: "Countermeasure",
          parentId: security.hid,
          parentRelType: "HAS_COUNTERMEASURE",
        });
        const hid = response.createdNodes.find(({ node }) => node.label === "Countermeasure")?.hid;
        if (!hid) throw new Error("The clone response did not include the new Countermeasure.");
        await refresh();
        return { hid, parent, label, level: null as ReturnType<typeof attackLevelFor> | null };
      }
      const response = await api.reference.clone({
        soiHID: context.soiHID,
        refFramework: item.frameworkName,
        refExternalId: item.externalId,
        createNewCoreLabel: "Attack",
        parentId: parent,
      });
      const hid = response.createdNodes.find(({ node }) => node.label === "Attack")?.hid;
      if (!hid) throw new Error("The clone response did not include the new Attack.");
      await refresh();
      return { hid, parent, label, level: attackLevelFor(item) };
    },
    onSuccess: ({ hid, parent, label, level }) => {
      editStructure((value) => {
        const next = addChild(value, model!, live, parent, {
          target: { hid, label },
          relationships: label === "Countermeasure" ? [{ sourceId: "$self", type: "BLOCKS", targetId: parent }] : [],
        });
        return label === "Attack" && level && level !== "TACTIC" ? setNodeProperties(next, live, hid, { AttackLevel: level }) : next;
      });
      setSelection({ type: "node", id: hid });
      setDialog(null);
      toast(`${hid} created. Tree connector staged.`, "success");
    },
  });

  /* draft edits */
  const apply = (edit: (value: LossDraft) => LossDraft) => {
    if (!current) return;
    const next = edit(current);
    const allowed = (value: LossDraft) => value.edges.filter((edge) => edge.properties.AllowedRV === true).length;
    const kept = next.edges.length >= current.edges.length && allowed(next) < allowed(current);
    setDraft(next);
    return kept;
  };
  const editStructure = (edit: (value: LossDraft) => LossDraft) => {
    if (apply(edit)) toast("AllowedRV cleared: the Attack is no longer terminal.", "info");
  };
  const editView = useCallback(
    (patch: Partial<LossView>) => setDraft((value) => {
      const from = value ?? base;
      return from ? { ...from, view: { ...from.view, ...patch } } : value;
    }),
    [base],
  );
  const actions: TreeActions = {
    select: (target) => {
      setSelection(target);
      if (target?.type === "node") canvas.current?.centerOn(target.id);
    },
    gate: (source, gate) => apply((value) => setGate(value, model!, source, gate)),
    move: (edge, delta) => apply((value) => moveInSequence(value, edge, delta)),
    ask: (edge, decision) => setDialog({ kind: "reason", edge, decision }),
    clear: (edge, decision) => editStructure((value) => decide(value, loss.hid, edge, decision, null)),
    remove: (edge) => {
      apply((value) => removeEdge(value, loss.hid, edge));
      setSelection(null);
    },
    properties: (hid, properties) => apply((value) => setNodeProperties(value, live, hid, properties)),
  };
  const menuHandlers: MenuHandlers = {
    inspect: (target) => {
      setSelection(target);
      setInspectorOpen(true);
    },
    openNode: onOpenNode,
    openTool: onOpenTool && ((slug, hid) => onOpenTool(slug, hid)),
    openLoss: (hid) => (staged > 0 ? toast("Commit or revert staged changes first.", "info") : onOpenLoss(hid)),
    defineMetrics: () => setDialog({ kind: "metrics" }),
    rebuild: () => setDialog({ kind: "rebuild" }),
    gate: actions.gate,
    addChild: (parent, label) => setDialog({ kind: "child", parent, label }),
    cloneAttack: (parent) => {
      clone.reset();
      setDialog({ kind: "clone", parent, label: "Attack" });
    },
    cloneCountermeasure: (parent) => {
      clone.reset();
      setDialog({ kind: "clone", parent, label: "Countermeasure" });
    },
    expand: (hid) => editStructure((value) => expandSubAttacks(value, model!, live, hid, (next) => treeModel(tree!, next, live))),
    ask: actions.ask,
    clear: actions.clear,
    remove: actions.remove,
    fold: (hid) => {
      const folded = current!.view.collapsedNodeIds;
      editView({ collapsedNodeIds: folded.includes(hid) ? folded.filter((item) => item !== hid) : [...folded, hid] });
    },
    unfoldAll: () => editView({ collapsedNodeIds: [] }),
    arrange: () => editView({ positions: {} }),
    colors: () => setDialog({ kind: "colors" }),
    compartments: () => setDialog({ kind: "display" }),
  };

  // The canvas handles Escape for its own selection only.
  useEffect(() => {
    if (!path || dialog) return;
    const clear = (event: KeyboardEvent) => event.key === "Escape" && setPath(null);
    window.addEventListener("keydown", clear);
    return () => window.removeEventListener("keydown", clear);
  }, [path, dialog]);

  const diagram = useDiagramExports(`${loss.hid}-attack-tree`, `Attack Tree ${loss.hid} ${loss.name}`, mode !== "trace" && model !== null);
  const request = useMemo(
    () => (dialog?.kind === "commit" && current && changes ? commitRequest(current, changes, loss, viewport.current ?? current.view.viewport) : null),
    [dialog, current, changes, loss],
  );
  const runCommit = () =>
    commit.mutate(request!, {
      onSuccess: async () => {
        const version = draft!.baseVersion + 1;
        const result = await treeQuery.refetch();
        settleTree();
        setDialog(null);
        if (result.isError) setNotice(`Version ${version} is committed. Refresh failed: ${errorText(result.error)}`);
        else toast(`Attack Tree version ${version} committed.`, "success");
      },
    });
  const reportRV = async (format: "md" | "pdf") => {
    try {
      const rows = await allPaths(loss.hid, { filter: "rv" });
      const paths = rows.map((row) => describePath(row, model!, current!.metricDefinitions));
      const meta = { rvCountExact: summary!.rvCountExact, truncated: summary!.truncated };
      if (format === "pdf") printHtmlReport(residualReportHtml(tree!, model!, paths, meta));
      else downloadText(residualReport(tree!, model!, paths, meta), `${loss.hid}-residual-vulnerabilities.md`, "text/markdown;charset=utf-8");
    } catch (failure) {
      toast(errorText(failure), "error");
    }
  };
  const reportPaths = async () => {
    try {
      const rows = await allPaths(loss.hid, {});
      const paths = rows.map((row) => describePath(row, model!, current!.metricDefinitions));
      downloadText(pathsCsv(paths, current!.metricDefinitions), `${loss.hid}-attack-paths.csv`, "text/csv;charset=utf-8");
    } catch (failure) {
      toast(errorText(failure), "error");
    }
  };

  const limit = capacity?.limitExceeded ?? false;
  const busy = build.isPending || reconcile.isPending;
  const treeError = built && treeQuery.error ? errorText(treeQuery.error) : null;
  const failure = build.error && dialog?.kind !== "rebuild" ? errorText(build.error) : reconcile.error ? errorText(reconcile.error) : null;
  const message = stale
    ? `The Attack Tree is now version ${base?.baseVersion}. Changes staged on version ${draft?.baseVersion} cannot be committed; revert to continue.`
    : (treeError ?? notice ?? failure);
  const definitions = current?.metricDefinitions ?? [];
  const decisions = base?.edges.filter((edge) => ["TailoredOut", "CompleteBlock", "AllowedRV"].some((key) => edge.properties[key] === true)).length ?? 0;
  const savedReport = !model || semantic > 0;
  const savedOnly = semantic > 0 ? " (commit first)" : "";
  const treeCanvas = model && current && (
    <TreeCanvas
      model={model}
      view={current.view}
      metrics={evaluation?.result?.byNode ?? null}
      selection={mode === "tree" ? selection : null}
      path={mode === "paths" ? path : null}
      invalid={invalid}
      sceneKey={`${loss.hid}/${mode}/${current.view.direction}`}
      initialViewport={isSavedView(current.view) && mode === "tree" ? current.view.viewport : null}
      svgRef={diagram.svgRef}
      handleRef={canvas}
      onSelect={(target) => {
        if (mode === "paths") return target === null && setPath(null);
        setSelection(target);
        if (target) setInspectorOpen(true);
      }}
      onOpen={(hid) => !isDraftId(hid) && onOpenNode?.(hid)}
      onMove={mode === "tree" ? (hid, position) => editView({ positions: { ...current.view.positions, [hid]: position } }) : undefined}
      onGate={
        mode === "tree" && !readOnly
          ? (id) => {
              const edge = model.edges.find((item) => item.id === id);
              const gate = edge && nextGate(model, edge);
              if (gate) actions.gate(edge.sourceHID, gate);
            }
          : undefined
      }
      onContextMenu={mode === "tree" ? setMenu : undefined}
      onViewport={(next) => {
        if (mode === "tree") viewport.current = next;
      }}
    />
  );
  const treeBody = treeCanvas || (
    <EmptyState
      title={busy || treeQuery.isLoading ? "Loading" : treeError ? "Stored Attack Tree is not readable" : "Attack Tree not built"}
      action={
        busy || treeQuery.isLoading || context.readOnly ? undefined : (
          <Button onClick={() => (built ? setDialog({ kind: "rebuild" }) : build.mutate())}>{built ? "Rebuild Tree" : "Build Tree"}</Button>
        )
      }
    />
  );

  return (
    <ToolShell<Mode>
      manifest={manifest}
      context={context}
      modes={[
        { value: "trace", label: "Trace Coverage" },
        {
          value: "tree",
          label: "Attack Tree",
          disabled: coverage.level === "none" && !built,
          title: coverage.level === "none" ? "No Trace Data" : undefined,
        },
        { value: "paths", label: "Path Analysis", disabled: !model },
      ]}
      mode={mode}
      onModeChange={(next) => (next === "tree" && mode === "trace" && !model ? proceed() : setMode(next))}
      error={message}
      stagedCount={context.readOnly ? 0 : staged}
      toolbar={
        <>
          <Button size="sm" disabled={!current} onClick={() => setDialog({ kind: "metrics" })}>
            Define Metrics
          </Button>
          <Button
            size="sm"
            disabled={context.readOnly || text.editing || !built || limit || coverage.level === "none"}
            busy={build.isPending}
            title={limit ? capacity?.message : undefined}
            onClick={() => {
              build.reset();
              setDialog({ kind: "rebuild" });
            }}
          >
            Rebuild Tree
          </Button>
        </>
      }
      actions={{
        validate: {
          disabled: context.readOnly || !built || staged > 0,
          title: staged > 0 ? "Validation reconciles the committed tree" : undefined,
          busy: reconcile.isPending,
          onRun: () => {
            setFindingsOpen(true);
            reconcile.mutate();
          },
        },
        revert: { disabled: staged === 0, onRun: () => setDialog({ kind: "revert" }) },
        commit: {
          disabled: readOnly || staged === 0 || limit || blocking.length > 0,
          title: limit ? capacity?.message : blocking[0]?.message,
          onRun: () => {
            commit.reset();
            setDialog({ kind: "commit" });
          },
        },
        exports: [
          ...diagram.options,
          { id: "csv", label: `Attack Paths CSV${savedOnly}`, disabled: savedReport, onRun: () => void reportPaths() },
          { id: "rv", label: `Residual Vulnerabilities Markdown${savedOnly}`, disabled: savedReport || !summary, onRun: () => void reportRV("md") },
          { id: "rv-pdf", label: `Residual Vulnerabilities PDF${savedOnly}`, disabled: savedReport || !summary, onRun: () => void reportRV("pdf") },
          {
            id: "tree-md",
            label: "Attack Tree Markdown",
            disabled: !model,
            onRun: () => downloadText(treeMarkdown(model!), `${loss.hid}-attack-tree.md`, "text/markdown;charset=utf-8"),
          },
          {
            id: "json",
            label: `Attack Tree JSON${savedOnly}`,
            disabled: savedReport,
            onRun: () => downloadText(treeJson(tree!), `${loss.hid}-attack-tree.json`, "application/json;charset=utf-8"),
          },
          {
            id: "derived",
            label: "Derived Asset Record Markdown",
            disabled: !model?.nodes.some((node) => node.label === "DerivedAsset" || (node.label === "Asset" && model.in(node.hid).length > 0)),
            onRun: () => downloadText(derivedAssetRecord(model!), `${loss.hid}-derived-assets.md`, "text/markdown;charset=utf-8"),
          },
        ],
      }}
      inspector={
        mode === "tree" && model && current ? (
          <TreeInspector
            model={model}
            draft={current}
            selection={selection}
            metrics={evaluation?.result?.byNode ?? null}
            definitions={definitions}
            readOnly={readOnly}
            actions={actions}
            onOpenNode={onOpenNode}
          />
        ) : undefined
      }
      inspectorOpen={inspectorOpen}
      onInspectorOpenChange={setInspectorOpen}
      modelText={text.element}
      modelTextOpen={text.open}
      onModelTextOpenChange={text.setOpen}
      footer={
        mode !== "trace" && model && current ? (
          <MetricSummaryBar
            definitions={definitions}
            root={evaluation?.result?.root ?? {}}
            mode={analysisMode}
            note={[
              ...(evaluation?.result?.assumptions ?? []),
              evaluation?.result?.truncated ? `Scenario enumeration incomplete at budget ${profile?.scenarioBudget}.` : "",
            ]
              .filter(Boolean)
              .join(" ")}
            shown={current.view.visibleMetricProps}
            onMode={setAnalysis}
            onToggle={(name) => {
              const shown = current.view.visibleMetricProps;
              editView({ visibleMetricProps: shown.includes(name) ? shown.filter((item) => item !== name) : [...shown, name] });
            }}
            onDefine={() => setDialog({ kind: "metrics" })}
          />
        ) : undefined
      }
    >
      <div className="sa-bar">
        {picker}
        <span title="Asset">{coverage.asset ? `${coverage.asset.hid} ${coverage.asset.name}` : "No Asset"}</span>
        <span className="ui-muted" title="Environment">
          {coverage.environment ? coverage.environment.name : "No Environment"}
        </span>
        {[...criticalities(loss), ...assurances(loss)].map((name) => (
          <Badge key={name} outline>
            {name}
          </Badge>
        ))}
        <span className="ui-spacer" />
        {built && (
          <Badge tone={invalid.size > 0 || treeError ? "error" : "success"}>{invalid.size > 0 || treeError ? "Invalid" : "Valid"}</Badge>
        )}
        <Badge tone={STATUS_TONE[treeStatus] ?? "neutral"}>{treeStatus}</Badge>
        {built && <Badge mono>v{base?.baseVersion ?? prop(loss, "AttackTreeVersion")}</Badge>}
        {summary && <span>{BigInt(summary.totalExact).toLocaleString("en")} paths</span>}
        <Badge outline>Goal: {goal ?? "Not Started"}</Badge>
      </div>
      {mode !== "trace" && (
        <>
          <CapacityBanner capacity={capacity} />
          {model && (
            <FindingsPanel
              findings={findings}
              open={findingsOpen}
              onToggle={setFindingsOpen}
              onSelect={(hid) => {
                if (!model.node(hid)) return onOpenNode?.(hid);
                setMode("tree");
                setInspectorOpen(true);
                actions.select({ type: "node", id: hid });
              }}
            />
          )}
        </>
      )}
      {mode === "trace" && (
        <TraceCoverageView
          coverage={coverage}
          busy={busy}
          onProceed={proceed}
          onLaunchTrace={onOpenTool && (() => onOpenTool("trace", coverage.asset?.hid))}
          onOpenNode={onOpenNode}
        />
      )}
      {mode === "tree" && (
        <>
          {current && (
            <div className="sa-bar">
              <SegmentedControl
                label="Direction"
                size="sm"
                options={[
                  { value: "DOWN", label: "Down" },
                  { value: "RIGHT", label: "Right" },
                ]}
                value={current.view.direction}
                onChange={(direction) => editView({ direction, positions: {} })}
              />
              <Button size="sm" variant="ghost" disabled={Object.keys(current.view.positions).length === 0} onClick={menuHandlers.arrange}>
                Arrange
              </Button>
              <Button size="sm" variant="ghost" disabled={current.view.collapsedNodeIds.length === 0} onClick={menuHandlers.unfoldAll}>
                Roll Down All
              </Button>
              <Button size="sm" variant="ghost" onClick={menuHandlers.compartments}>
                Card Compartments
              </Button>
              <Button size="sm" variant="ghost" onClick={menuHandlers.colors}>
                Type Colors
              </Button>
              <IconButton icon={Maximize2} label="Fit" onClick={() => canvas.current?.fit()} />
              <span className="ui-spacer" />
              {onOpenTool && (
                <>
                  <Button size="sm" variant="ghost" onClick={() => onOpenTool("context", coverage.environment?.hid)}>
                    Context Tool
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => onOpenTool("trace", coverage.asset?.hid)}>
                    Trace Tool
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => onOpenTool("attack", loss.hid)}>
                    Attack Tool
                  </Button>
                  <Button size="sm" variant="ghost" icon={BookOpen} onClick={() => onOpenTool("goalkeeper", loss.hid)}>
                    Goal Keeper
                  </Button>
                </>
              )}
            </div>
          )}
          {treeBody}
        </>
      )}
      {mode === "paths" && model && (
        <SplitPane
          ratio={ratio}
          onRatioChange={setRatio}
          primary={
            <PathAnalysisView
              model={model}
              definitions={definitions}
              staged={semantic > 0}
              readOnly={readOnly}
              selected={path}
              onSelect={setPath}
              onAllow={(edge) => setDialog({ kind: "reason", edge, decision: "AllowedRV" })}
            />
          }
          secondary={treeCanvas}
        />
      )}

      <ContextMenu
        open={menu !== null}
        x={menu?.clientX ?? 0}
        y={menu?.clientY ?? 0}
        label="Attack Tree"
        items={menu && model && current ? treeMenu(menu.target, model, live, current.view.collapsedNodeIds, readOnly, menuHandlers) : []}
        onClose={() => setMenu(null)}
      />
      {dialog?.kind === "no-attacks" && (
        <Modal
          open
          size="sm"
          title="No Attacks on traced entities"
          onClose={() => setDialog(null)}
          footer={
            <>
              <Button onClick={() => setDialog(null)}>Cancel</Button>
              {onOpenTool && <Button onClick={() => onOpenTool("attack", loss.hid)}>Launch Attack Tool</Button>}
              <Button variant="primary" onClick={openTree}>
                Continue Anyway
              </Button>
            </>
          }
        >
          <p>No Attack has an EXPLOITS relationship to an entity traced to {coverage.asset?.hid}. The tree will end at entities.</p>
        </Modal>
      )}
      <ConfirmDialog
        open={dialog?.kind === "rebuild"}
        title="Rebuild Attack Tree?"
        message={
          <>
            <p>
              Tree connectors are regenerated from Trace, EXPLOITS, SUBORDINATE_TO, BLOCKS and DEFEATS relationships.
              {decisions > 0 && ` ${decisions} connectors with TailoredOut, CompleteBlock or AllowedRV decisions will lose them.`}
              {staged > 0 && ` ${staged} staged changes will be discarded.`}
            </p>
            {build.error && <p className="ui-notice ui-tone-error">{errorText(build.error)}</p>}
          </>
        }
        confirmLabel="Rebuild"
        danger
        busy={build.isPending}
        onCancel={() => setDialog(null)}
        onConfirm={() => build.mutate()}
      />
      <ConfirmDialog
        open={dialog?.kind === "revert"}
        title="Discard staged changes?"
        message={`${staged} staged ${staged === 1 ? "change" : "changes"} will be discarded.`}
        confirmLabel="Discard"
        danger
        onCancel={() => setDialog(null)}
        onConfirm={() => {
          settleTree();
          setDialog(null);
        }}
      />
      {request && current && changes && model && (
        <CommitConfirmModal
          open
          preview={commitPreview(
            current,
            changes,
            model,
            [
              ...(capacity?.message ? [capacity.message] : []),
              ...new Set(findings.filter((item) => item.severity === "WARNING").map((item) => `${item.hid}: ${item.message}`)),
            ],
          )}
          busy={commit.isPending}
          error={commit.error ? errorText(commit.error) : null}
          getNotation={notationOf}
          onConfirm={runCommit}
          onCancel={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "metrics" && current && (
        <MetricDefinitionsDialog
          definitions={current.metricDefinitions}
          profile={current.analysisProfile}
          readOnly={readOnly}
          onApply={(metricDefinitions, analysisProfile) => {
            const names = metricDefinitions.map((item) => item.metricName);
            setAnalysis(null);
            apply((value) => ({
              ...value,
              metricDefinitions,
              analysisProfile,
              view: { ...value.view, visibleMetricProps: value.view.visibleMetricProps.filter((name) => names.includes(name)) },
            }));
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "colors" && current && (
        <TypeColorsDialog colors={current.view.typeColors} onApply={(typeColors) => editView({ typeColors })} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === "display" && current && (
        <DisplayDialog view={current.view} metrics={definitions.map((item) => item.metricName)} onApply={editView} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === "reason" && (
        <ReasonDialog
          decision={dialog.decision}
          subject={`${isDraftId(dialog.edge.sourceHID) ? "not yet committed" : dialog.edge.sourceHID} → ${isDraftId(dialog.edge.targetHID) ? "not yet committed" : dialog.edge.targetHID}`}
          onConfirm={(reason) => {
            editStructure((value) => decide(value, loss.hid, dialog.edge, dialog.decision, reason));
            setDialog(null);
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "child" && model && (
        <AddChildDialog
          parent={model.node(dialog.parent)!}
          label={dialog.label}
          model={model}
          live={live}
          onAdd={(child) => {
            editStructure((value) => addChild(value, model, live, dialog.parent, child));
            setSelection({ type: "node", id: "tempId" in child.target ? child.target.tempId : child.target.hid });
            setDialog(null);
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "clone" && (
        <ReferencePickerModal
          open
          title={`Clone ${NODE_SCHEMA[dialog.label].displayName} for ${isDraftId(dialog.parent) ? "not yet committed" : dialog.parent}`}
          allowedTypes={REFERENCE_TARGETS[dialog.label]!}
          confirmLabel="Clone"
          busy={clone.isPending}
          error={clone.error ? errorText(clone.error) : null}
          onConfirm={(item) => clone.mutate({ item, parent: dialog.parent, label: dialog.label })}
          onClose={() => setDialog(null)}
        />
      )}
    </ToolShell>
  );
}
