import { Plus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { CoreNode, GsnGraphPayload } from "@/types/models";
import { api, type GoalSummary } from "@/api/client";
import { useGoalKeeper, useGoalKeeperList, useSoIGraph } from "@/api/queries";
import { exportGsnJson, exportGsnMarkdown, validateGsn } from "@/domain/gsnEngine";
import { getToolManifest } from "@/domain/manifests";
import { downloadText } from "@/domain/sysmlFormat";
import { ToolShell } from "@/components/shell/ToolShell";
import { renderSvgToPng, serializeDiagramSvg, type DiagramCanvasHandle, type DiagramContextMenuEvent, type DiagramTarget } from "@/components/sysml";
import { Badge, Button, ConfirmDialog, ContextMenu, EmptyState, Select, useAnchoredMenu } from "@/components/ui/Primitives";
import {
  assuranceLabel,
  assurancesOf,
  compareHid,
  countEdits,
  criticalitiesOf,
  DataTable,
  errorText,
  fileName,
  HidLink,
  indexGraph,
  Loading,
  matches,
  plural,
  saveBlob,
  SearchField,
  Section,
  useAction,
  useCommitReview,
  useStagedGuard,
  type Column,
  type GraphIndex,
  type ToolProps,
} from "../assets/toolkit";
import { ArgumentInspector } from "./ArgumentInspector";
import {
  addLink,
  addNode,
  ancestors,
  applyDraft,
  argumentRequest,
  blockingFindings,
  canLink,
  deleteNodes,
  deletionSet,
  descendants,
  editNode,
  EMPTY_ARGUMENT,
  gsnLabel,
  GSN_TYPES,
  gsnType,
  isStaged,
  pathToRoot,
  readView,
  removeLink,
  statementOf,
  visibleIds,
  type Argument,
  type ArgumentDraft,
  type GsnType,
  type ViewDraft,
} from "./argumentDraft";
import { EquivalentDialog, StatementDialog, TypeColorsDialog } from "./dialogs";
import { GsnCanvas, resolvePositions, useArgumentLayout } from "./GsnCanvas";

const manifest = getToolManifest("goalkeeper")!;
const TOOL = manifest.toolId;

const MODES = [
  { value: "structure", label: "Structure" },
  { value: "evidence", label: "Evidence" },
  { value: "validation", label: "Validation" },
  { value: "export", label: "Export" },
] as const;
type Mode = (typeof MODES)[number]["value"];

export function GoalKeeperTool(props: ToolProps) {
  if (!props.context.soiHID) return <EmptyState title="Select a System of Interest" />;
  return <GoalKeeper key={props.context.soiHID} {...props} />;
}

/** Root Goals whose argument contains a node, or that belong to its Asset. */
function rootsFor(index: GraphIndex, hid: string, roots: GoalSummary[]): string[] {
  const rootHids = new Set(roots.map((row) => row.rootGoal.hid));
  const seen = new Set([hid]);
  for (const at of seen) for (const edge of index.in(at)) if (["SUPPORTED_BY", "IN_CONTEXT_OF", "HAS_VALIDATION", "HAS_VERIFICATION"].includes(edge.type) || edge.sourceLabel === "GsnSolution") seen.add(edge.sourceHID);
  const direct = [...seen].filter((at) => rootHids.has(at));
  if (direct.length > 0) return direct;
  const owners = new Set([hid, ...index.sources(hid, "HAS_LOSS", "Asset").map((asset) => asset.hid)]);
  return roots.filter((row) => row.asset && owners.has(row.asset.hid)).map((row) => row.rootGoal.hid);
}

function GoalKeeper(props: ToolProps) {
  const { context, onOpenNode, onOpenTool } = props;
  const { soiHID, focusNodeHID } = context;
  const list = useGoalKeeperList(soiHID);
  const graph = useSoIGraph(soiHID);
  const index = useMemo(() => indexGraph(graph.data?.nodes, graph.data?.relationships), [graph.data]);
  /** Undefined until the launch focus has been resolved. */
  const [root, setRoot] = useState<string | null | undefined>(focusNodeHID ? undefined : null);
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const { review, dialog } = useCommitReview();

  const focused = useMemo(
    () => (focusNodeHID && list.data && graph.data ? rootsFor(index, focusNodeHID, list.data) : null),
    [focusNodeHID, list.data, graph.data, index],
  );
  useEffect(() => {
    if (root === undefined && focused) setRoot(focused.length === 1 ? focused[0] : null);
  }, [root, focused]);

  const rows = list.data ?? [];
  if (root)
    return (
      <ArgumentWorkspace
        key={root}
        {...props}
        root={root}
        rows={rows}
        index={index}
        graphError={graph.error}
        focus={focusNodeHID && focusNodeHID !== root ? focusNodeHID : null}
        onRoot={setRoot}
      />
    );

  const assets = index.list("Asset");
  const lossesOf = (row: GoalSummary) => (row.asset ? index.targets(row.asset.hid, "HAS_LOSS") : []);
  const visible = rows.filter(
    (row) =>
      (!focused || focused.length === 0 || focused.includes(row.rootGoal.hid)) &&
      matches(search, row.rootGoal.hid, row.rootGoal.uuid, row.rootGoal.name, statementOf(row.rootGoal), row.asset?.hid, row.asset?.name),
  );
  const named = (node: CoreNode | null | undefined) =>
    node && (
      <span className="tk-inline">
        <HidLink hid={node.hid} onOpen={onOpenNode} /> {node.name}
      </span>
    );
  const columns: Column<GoalSummary>[] = [
    { id: "goal", header: "Root Goal", sort: (r) => r.rootGoal.hid, cell: (r) => named({ ...r.rootGoal, name: statementOf(r.rootGoal) || r.rootGoal.name }) },
    { id: "asset", header: "Asset", sort: (r) => r.asset?.hid ?? "", cell: (r) => named(r.asset) },
    {
      id: "loss",
      header: "Loss",
      sort: (r) => lossesOf(r).length,
      // The Backend links a root Goal to its Asset only, so one Loss is named only when it is the only one.
      cell: (r) => {
        const losses = lossesOf(r);
        return losses.length === 1 ? named(losses[0]) : plural(losses.length, "loss", "losses");
      },
    },
    { id: "criticality", header: "Criticality", cell: (r) => r.asset && criticalitiesOf(r.asset.properties).join(", ") },
    { id: "assurance", header: "Assurance", cell: (r) => r.asset && assurancesOf(r.asset.properties).map(assuranceLabel).join(", ") },
    {
      id: "environment",
      header: "Environment",
      cell: (r) => [...new Set(lossesOf(r).flatMap((loss) => index.targets(loss.hid, "HAS_ENVIRONMENT").map((node) => node.name)))].join(", "),
    },
    { id: "status", header: "Structure", sort: (r) => r.status, cell: (r) => <Badge tone={r.status === "Complete" ? "success" : "neutral"}>{r.status}</Badge> },
  ];
  return (
    <ToolShell
      manifest={manifest}
      context={context}
      toolbar={
        <Button size="sm" icon={Plus} disabled={context.readOnly || assets.length === 0} title={assets.length === 0 ? "No assets" : undefined} onClick={() => setCreating(true)}>
          New Root Goal
        </Button>
      }
    >
      <div className="tk-bar">
        <SearchField label="Search goals" value={search} onChange={setSearch} />
      </div>
      {list.data && root === null ? (
        <DataTable
          label="Root Goals"
          columns={columns}
          rows={visible}
          rowKey={(row) => row.rootGoal.hid}
          onSelect={(row) => setRoot(row.rootGoal.hid)}
          empty={rows.length > 0 ? "No matching goals" : "No root goals"}
        />
      ) : (
        <Loading error={list.error ?? graph.error} />
      )}
      {creating && (
        <StatementDialog
          title="New Root Goal"
          statementLabel="GoalStatement"
          submitLabel="Continue"
          assets={assets}
          asset={context.focusNodeLabel === "Asset" ? focusNodeHID : null}
          onClose={() => setCreating(false)}
          onSubmit={({ asset, name, statement }) => {
            setCreating(false);
            review(
              { toolId: TOOL, soiHID, createNodes: [{ tempId: "$root", label: "GsnGoal", parentId: asset, parentRelType: "HAS_GOAL", properties: { Name: name, GoalStatement: statement } }] },
              { title: "Create root goal?", onCommitted: (response) => setRoot(response.createdNodes[0]?.hid ?? null) },
            );
          }}
        />
      )}
      {dialog}
      {assets.length === 0 && graph.data && rows.length === 0 && (
        <div className="tk-more">
          <Button size="sm" onClick={() => onOpenTool?.("assets")}>
            Open Asset Manager
          </Button>
        </div>
      )}
    </ToolShell>
  );
}

/* --------------------------------------------------------------- argument */

interface WorkspaceProps extends ToolProps {
  root: string;
  rows: GoalSummary[];
  index: GraphIndex;
  graphError: unknown;
  focus: string | null;
  onRoot: (hid: string | null) => void;
}

const NO_VIEW: ViewDraft = {};
type Dialog = { kind: "colors" | "equivalent" | "layout" } | { kind: "add"; parent: CoreNode; type: GsnType } | { kind: "delete"; hids: string[] } | { kind: "leave"; root: string | null };

function ArgumentWorkspace({ context, onOpenNode, root, rows, index, graphError, focus, onRoot }: WorkspaceProps) {
  const { soiHID } = context;
  const query = useGoalKeeper(root);
  const row = rows.find((item) => item.rootGoal.hid === root);
  const losses = row?.asset ? index.targets(row.asset.hid, "HAS_LOSS") : [];
  const onlyLoss = losses.length === 1 ? losses[0] : null;
  const base = useMemo<Argument | null>(
    () => (query.data ? { ...query.data, asset: row?.asset ?? null, loss: onlyLoss } : null),
    [query.data, row?.asset, onlyLoss],
  );

  const [mode, setMode] = useState<Mode>(MODES.find((item) => item.value === context.launchMode)?.value ?? "structure");
  const [draft, setDraftState] = useState<ArgumentDraft>(EMPTY_ARGUMENT);
  const [view, setViewState] = useState<ViewDraft>(NO_VIEW);
  /** Server data the current draft started from. */
  const [origin, setOrigin] = useState<GsnGraphPayload | null>(null);
  const [selected, setSelected] = useState<string | null>(focus);
  const [search, setSearch] = useState("");
  const [branch, setBranch] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [dialogState, setDialog] = useState<Dialog | null>(null);
  const [nodeMenu, setNodeMenu] = useState<{ hid: string; x: number; y: number } | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const canvas = useRef<DiagramCanvasHandle>(null);
  const svg = useRef<SVGSVGElement>(null);
  const viewMenu = useAnchoredMenu();
  const { review, dialog: reviewDialog } = useCommitReview();
  const backendCheck = useAction((hid: string) => api.goalkeeper.validate(hid));

  const working = useMemo(() => base && applyDraft(base, draft, index.get), [base, draft, index]);
  const saved = useMemo(() => (base ? readView(base.goalStructure, base.nodes) : null), [base]);
  const layout = useArgumentLayout(working);
  const positions = useMemo(
    () => working && saved && layout.positions && resolvePositions(working, view.positions ?? saved.positions, layout.positions),
    [working, saved, layout.positions, view.positions],
  );
  const typeColors = view.typeColors ?? saved?.typeColors ?? {};

  const request = useMemo(() => base && argumentRequest(soiHID, base, draft, view), [soiHID, base, draft, view]);
  const blocked = useStagedGuard(request);
  const readOnly = context.readOnly || blocked;
  const viewLocked = readOnly || Boolean(saved?.unreadable);
  const blocking = useMemo(() => (working && base ? blockingFindings(working, base) : []), [working, base]);
  const untitled = working?.nodes.some((node) => !node.name.trim() || ((node.hid in draft.updated || isStaged(node.hid)) && !statementOf(node).trim())) ?? false;
  const superseded = request !== null && origin !== null && query.data !== origin;

  const setDraft = (next: ArgumentDraft) => {
    if (!request) setOrigin(query.data ?? null);
    setDraftState(next);
  };
  const setView = (next: ViewDraft) => {
    if (!request) setOrigin(query.data ?? null);
    setViewState(next);
  };
  const reset = () => {
    setDraftState(EMPTY_ARGUMENT);
    setViewState(NO_VIEW);
    setOrigin(null);
    setSelected((id) => (id?.startsWith("$") ? null : id));
  };
  const leave = (next: string | null) => (request ? setDialog({ kind: "leave", root: next }) : onRoot(next));
  const show = (hid: string) => {
    setSelected(hid);
    setMode("structure");
    requestAnimationFrame(() => canvas.current?.centerOn(hid));
  };
  const usedElsewhere = (hid: string) =>
    index.in(hid).some((edge) => (edge.type === "SUPPORTED_BY" || edge.type === "IN_CONTEXT_OF") && !working?.nodes.some((node) => node.hid === edge.sourceHID));
  const startDelete = (hid: string) => working && setDialog({ kind: "delete", hids: deletionSet(working, hid, usedElsewhere) });

  const found = useMemo(() => {
    if (!working || !search.trim()) return null;
    const ids = visibleIds(working.nodes);
    const evidence = new Map(working.evidence.map((node) => [node.hid, node]));
    return working.nodes
      .filter((node) => {
        const attached = working.edges.filter((edge) => edge.sourceHID === node.hid && !edge.targetLabel.startsWith("Gsn"));
        return matches(
          search,
          ids.get(node.hid),
          node.hid,
          node.uuid,
          node.name,
          gsnType(node.label),
          statementOf(node),
          ...attached.flatMap((edge) => [edge.targetHID, edge.targetLabel, evidence.get(edge.targetHID)?.name]),
        );
      })
      .map((node) => node.hid);
  }, [working, search]);
  const highlighted = useMemo(() => {
    if (found) return new Set(found);
    if (!branch || !working || !selected || !working.nodes.some((node) => node.hid === selected)) return null;
    return new Set([...ancestors(working.edges, selected), ...descendants(working.edges, [selected])]);
  }, [found, branch, working, selected]);

  const commit = () => {
    if (!base) return;
    const full = argumentRequest(soiHID, base, draft, view, canvas.current?.getViewport() ?? null);
    if (!full) return;
    const items = [
      ...draft.created.map((node) => `Create ${gsnType(node.label)}: ${statementOf(node)}`),
      ...Object.entries(draft.updated).flatMap(([hid, delta]) => Object.keys(delta).map((key) => `${hid} ${key} = ${String(delta[key])}`)),
      ...draft.deleted.map((hid) => `Delete ${hid}`),
      ...draft.added.filter((edge) => !isStaged(edge.targetHID)).map((edge) => `Add ${edge.sourceHID} ${edge.type} ${edge.targetHID}`),
      ...draft.removed.flatMap((id) => {
        const edge = base.edges.find((item) => item.id === id);
        return edge ? [`Remove ${edge.sourceHID} ${edge.type} ${edge.targetHID}`] : [];
      }),
      ...(view.positions || view.typeColors ? [`${root} GoalStructure view`] : []),
    ];
    review(full, {
      title: "Commit goal structure?",
      items,
      warnings: superseded ? ["The stored argument changed after these edits began."] : [],
      onCommitted: reset,
    });
  };

  const typesFor = (node: CoreNode) => GSN_TYPES.filter((type) => canLink(node.label, gsnLabel(type)));
  const onContextMenu = ({ target, clientX, clientY }: DiagramContextMenuEvent) => {
    if (target.type !== "node") return;
    setSelected(target.id);
    setNodeMenu({ hid: target.id, x: clientX, y: clientY });
  };
  const menuNode = nodeMenu && working?.nodes.find((node) => node.hid === nodeMenu.hid);

  let body;
  if (!working || !base || !saved) body = <Loading error={query.error ?? graphError} />;
  else if (mode === "evidence") body = <EvidenceView argument={working} onShow={show} onOpenNode={onOpenNode} />;
  else if (mode === "validation")
    body = (
      <ValidationView
        argument={working}
        backend={query.data!.validation}
        dirty={request !== null}
        checking={backendCheck.isPending}
        onCheck={() => backendCheck.mutate(root)}
        onShow={show}
      />
    );
  else {
    const exporting = mode === "export";
    body = (
      <>
        {exporting ? (
          <ExportBar
            argument={{ ...working, goalStructure: { ...base.goalStructure, positions: positions ?? {}, typeColors } }}
            svg={() => svg.current}
            ready={positions !== null}
            onError={setExportError}
          />
        ) : (
          <div className="tk-bar">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (found?.[0]) show(found[0]);
              }}
            >
              <SearchField label="Search argument" value={search} onChange={setSearch} />
            </form>
            {found && <span className="ui-muted">{plural(found.length, "match", "matches")}</span>}
            <span className="ui-spacer" />
            {branch && <Badge>Branch highlighted</Badge>}
          </div>
        )}
        <GsnCanvas
          key={mode}
          argument={working}
          positions={positions}
          typeColors={typeColors}
          selectedId={exporting ? null : selected}
          highlighted={exporting ? null : highlighted}
          viewport={exporting ? null : saved.viewport}
          onSelect={exporting ? undefined : (target: DiagramTarget) => setSelected(target.type === "canvas" ? null : target.id)}
          onOpen={(hid) => !isStaged(hid) && onOpenNode?.(hid)}
          onMove={exporting || viewLocked || !positions ? undefined : (hid, at) => setView({ ...view, positions: { ...positions, [hid]: at } })}
          onContextMenu={exporting ? undefined : onContextMenu}
          svgRef={svg}
          handleRef={canvas}
        />
      </>
    );
  }

  const incomplete = working ? validateGsn(working) : null;
  const structure = mode === "structure";
  return (
    <ToolShell
      manifest={manifest}
      context={context}
      modes={[...MODES]}
      mode={mode}
      onModeChange={setMode}
      stagedCount={countEdits(request)}
      actions={{
        revert: { onRun: reset, disabled: !request },
        commit: {
          onRun: commit,
          disabled: !request || blocking.length > 0 || untitled,
          title: blocking[0]?.message ?? (untitled ? "Name and statement are required" : undefined),
        },
      }}
      toolbar={
        <>
          <Button ref={viewMenu.trigger} size="sm" {...viewMenu.triggerProps}>
            View
          </Button>
          <ContextMenu
            label="View"
            items={[
              { id: "equivalent", label: "SysML / KerML Equivalent", disabled: !working, onSelect: () => setDialog({ kind: "equivalent" }) },
              { id: "colors", label: "Node Type Colors", disabled: viewLocked, onSelect: () => setDialog({ kind: "colors" }) },
              { id: "branch", label: branch ? "Clear Branch Highlight" : "Highlight Branch", disabled: !structure, onSelect: () => setBranch(!branch) },
              { id: "fit", label: "Fit", disabled: !structure, onSelect: () => canvas.current?.fit() },
              { id: "layout", label: "Auto Layout", disabled: !structure || viewLocked || !layout.positions, onSelect: () => setDialog({ kind: "layout" }) },
              { id: "restore", label: "Restore Last Committed View", disabled: view === NO_VIEW, onSelect: () => setViewState(NO_VIEW) },
            ]}
            {...viewMenu.menuProps}
          />
        </>
      }
      error={exportError ?? layout.error ?? (backendCheck.error ? errorText(backendCheck.error) : null)}
      inspector={
        structure &&
        working && (
          <ArgumentInspector
            argument={working}
            index={index}
            selected={selected}
            readOnly={readOnly}
            onSelect={show}
            onEdit={(hid, key, value) => base && setDraft(editNode(draft, base, hid, key, value))}
            onAdd={(parent, type) => setDialog({ kind: "add", parent, type })}
            onLink={(source, target) => base && setDraft(addLink(draft, base, source, target))}
            onUnlink={(id) => {
              setDraft(removeLink(draft, id));
              if (selected === id) setSelected(null);
            }}
            onDelete={startDelete}
            onOpenNode={onOpenNode}
          />
        )
      }
      inspectorOpen={inspectorOpen}
      onInspectorOpenChange={setInspectorOpen}
      status={
        <>
          <Button size="sm" variant="ghost" onClick={() => leave(null)}>
            All Goals
          </Button>
          <Select
            aria-label="Root Goal"
            value={root}
            options={rows.map((item) => ({ value: item.rootGoal.hid, label: `${item.rootGoal.hid} ${statementOf(item.rootGoal) || item.rootGoal.name}` }))}
            onChange={(event) => leave(event.target.value)}
          />
          {row?.asset && (
            <span className="tk-inline">
              <HidLink hid={row.asset.hid} onOpen={onOpenNode} /> {row.asset.name}
            </span>
          )}
          {incomplete && <Badge tone={incomplete.complete ? "success" : "neutral"}>{incomplete.complete ? "Structure complete" : "Structure incomplete"}</Badge>}
          {blocking.length > 0 && <Badge tone="error">{plural(blocking.length, "new violation")}</Badge>}
          {superseded && <Badge tone="warning">Stored argument changed</Badge>}
          {saved?.unreadable && <Badge tone="warning">Saved view unreadable. View changes are off.</Badge>}
          {saved !== null && saved.stale > 0 && <Badge>{plural(saved.stale, "saved position")} ignored</Badge>}
          {blocked && <Badge tone="warning">Changes staged elsewhere</Badge>}
        </>
      }
    >
      {body}
      <ContextMenu
        open={Boolean(menuNode)}
        x={nodeMenu?.x ?? 0}
        y={nodeMenu?.y ?? 0}
        label="Node"
        onClose={() => setNodeMenu(null)}
        items={
          !menuNode
            ? []
            : [
                ...typesFor(menuNode).map((type) => ({ id: type, label: `Add ${type}`, disabled: readOnly, onSelect: () => setDialog({ kind: "add" as const, parent: menuNode, type }) })),
                { id: "open", label: "Open Node", disabled: isStaged(menuNode.hid) || !onOpenNode, onSelect: () => onOpenNode?.(menuNode.hid) },
                { id: "delete", label: `Delete ${gsnType(menuNode.label)}`, disabled: readOnly || menuNode.hid === root, onSelect: () => startDelete(menuNode.hid) },
              ]
        }
      />
      {dialogState?.kind === "add" && (
        <StatementDialog
          title={`New ${dialogState.type}`}
          statementLabel={`${dialogState.type}Statement`}
          submitLabel="Add"
          onClose={() => setDialog(null)}
          onSubmit={({ name, statement }) => {
            const next = addNode(draft, dialogState.parent, dialogState.type, name, statement);
            setDraft(next.draft);
            setSelected(next.hid);
            setDialog(null);
          }}
        />
      )}
      {dialogState?.kind === "colors" && (
        <TypeColorsDialog
          colors={typeColors}
          onClose={() => setDialog(null)}
          onApply={(colors) => {
            const { typeColors: _previous, ...rest } = view;
            const unchanged = JSON.stringify(colors) === JSON.stringify(saved?.typeColors);
            setView(unchanged ? (rest.positions ? rest : NO_VIEW) : { ...rest, typeColors: colors });
            setDialog(null);
          }}
        />
      )}
      {dialogState?.kind === "equivalent" && working && (
        <EquivalentDialog soiHID={soiHID} argument={working} typeColors={typeColors} onClose={() => setDialog(null)} />
      )}
      <ConfirmDialog
        open={dialogState?.kind === "layout"}
        title="Replace the current layout?"
        confirmLabel="Auto Layout"
        message="Manual positions are replaced when you commit."
        onConfirm={() => {
          if (layout.positions) setView({ ...view, positions: layout.positions });
          setDialog(null);
          requestAnimationFrame(() => canvas.current?.fit());
        }}
        onCancel={() => setDialog(null)}
      />
      <ConfirmDialog
        open={dialogState?.kind === "leave"}
        title="Discard staged changes?"
        confirmLabel="Discard"
        danger
        onConfirm={() => dialogState?.kind === "leave" && onRoot(dialogState.root)}
        onCancel={() => setDialog(null)}
      />
      <ConfirmDialog
        open={dialogState?.kind === "delete"}
        title={dialogState?.kind === "delete" && dialogState.hids.length > 1 ? `Delete ${dialogState.hids.length} nodes?` : "Delete node?"}
        confirmLabel="Delete"
        danger
        message={
          dialogState?.kind === "delete" &&
          working && (
            <ul className="commit-items">
              {dialogState.hids.map((hid) => {
                const node = working.nodes.find((item) => item.hid === hid);
                return (
                  <li key={hid}>
                    {visibleIds(working.nodes).get(hid)} {node && (statementOf(node) || node.name)}
                  </li>
                );
              })}
            </ul>
          )
        }
        onConfirm={() => {
          if (dialogState?.kind !== "delete") return;
          setDraft(deleteNodes(draft, dialogState.hids));
          setSelected(null);
          setDialog(null);
        }}
        onCancel={() => setDialog(null)}
      />
      {reviewDialog}
    </ToolShell>
  );
}

/* --------------------------------------------------------------- evidence */

function EvidenceView({ argument, onShow, onOpenNode }: { argument: Argument; onShow: (hid: string) => void; onOpenNode?: (hid: string) => void }) {
  const ids = visibleIds(argument.nodes);
  const evidence = new Map(argument.evidence.map((node) => [node.hid, node]));
  const itemsOf = (node: CoreNode) => argument.edges.filter((edge) => edge.sourceHID === node.hid && !edge.targetLabel.startsWith("Gsn"));
  const solutions = argument.nodes.filter((node) => node.label === "GsnSolution").sort((a, b) => compareHid(a.hid, b.hid));
  const supported = new Set(argument.edges.flatMap((edge) => (edge.type === "SUPPORTED_BY" ? [edge.sourceHID] : [])));
  // A Goal is unsupported while nothing below it reaches a Solution with evidence.
  const evidenced = new Set(solutions.filter((node) => itemsOf(node).length > 0).map((node) => node.hid));
  const goals = argument.nodes.filter((node) => node.label === "GsnGoal" && ![...descendants(argument.edges, [node.hid])].some((hid) => evidenced.has(hid)));
  const statement = (node: CoreNode) => statementOf(node) || node.name;
  const idCell = (node: CoreNode) => (
    <Button size="sm" variant="ghost" onClick={() => onShow(node.hid)}>
      {ids.get(node.hid)}
    </Button>
  );
  const columns: Column<CoreNode>[] = [
    { id: "id", header: "Solution", sort: (n) => ids.get(n.hid)!, cell: idCell },
    { id: "statement", header: "SolutionStatement", sort: statement, cell: statement },
    {
      id: "evidence",
      header: "Evidence",
      sort: (n) => itemsOf(n).length,
      cell: (n) => {
        const items = itemsOf(n);
        return items.length === 0 ? (
          <Badge tone="warning">None</Badge>
        ) : (
          <span className="tk-stack">
            {items.map((edge) => (
              <span key={edge.id} className="tk-inline">
                <span className="ui-muted">{edge.targetLabel}</span>
                <HidLink hid={edge.targetHID} onOpen={onOpenNode} /> {evidence.get(edge.targetHID)?.name}
              </span>
            ))}
          </span>
        );
      },
    },
    {
      id: "path",
      header: "Supporting Path",
      cell: (n) => (
        <span className="gk-path">
          {(pathToRoot(argument, n.hid) ?? []).slice(0, -1).map((hid) => (
            <button key={hid} type="button" onClick={() => onShow(hid)}>
              {ids.get(hid)}
            </button>
          ))}
        </span>
      ),
    },
  ];
  const goalColumns: Column<CoreNode>[] = [
    { id: "id", header: "Goal", sort: (n) => ids.get(n.hid)!, cell: idCell },
    { id: "statement", header: "GoalStatement", sort: statement, cell: statement },
    { id: "state", header: "Support", cell: (n) => (supported.has(n.hid) ? "No evidence below" : "Undeveloped") },
  ];
  return (
    <div className="tk-scroll">
      <Section title="Solutions" count={solutions.length}>
        <DataTable label="Solutions" columns={columns} rows={solutions} rowKey={(n) => n.hid} empty="No solutions" />
      </Section>
      <Section title="Goals without Evidence" count={goals.length}>
        <DataTable label="Goals without Evidence" columns={goalColumns} rows={goals} rowKey={(n) => n.hid} empty="None" />
      </Section>
    </div>
  );
}

/* ------------------------------------------------------------- validation */

interface Finding {
  severity: string;
  hid?: string;
  message: string;
}

interface ValidationViewProps {
  argument: Argument;
  backend: GsnGraphPayload["validation"];
  dirty: boolean;
  checking: boolean;
  onCheck: () => void;
  onShow: (hid: string) => void;
}

function ValidationView({ argument, backend, dirty, checking, onCheck, onShow }: ValidationViewProps) {
  const ids = visibleIds(argument.nodes);
  const local: Finding[] = validateGsn(argument).findings.map(({ severity, nodeHID, message }) => ({ severity, hid: nodeHID, message }));
  // The Backend names the node `hid`; the shared contract says `nodeHID`.
  const stored: Finding[] = (backend.findings ?? []).map((finding) => ({
    severity: finding.severity,
    hid: finding.nodeHID ?? (finding as { hid?: string }).hid,
    message: finding.message,
  }));
  const columns: Column<Finding>[] = [
    { id: "severity", header: "Severity", sort: (f) => f.severity, cell: (f) => <Badge tone={f.severity === "ERROR" ? "error" : "warning"}>{f.severity}</Badge> },
    { id: "node", header: "Node", sort: (f) => f.hid ?? "", cell: (f) => f.hid && <span className="ui-mono">{ids.get(f.hid) ?? f.hid}</span> },
    { id: "finding", header: "Finding", sort: (f) => f.message, cell: (f) => f.message },
    {
      id: "action",
      header: "",
      cell: (f) =>
        f.hid && ids.has(f.hid) ? (
          <Button size="sm" variant="ghost" onClick={() => onShow(f.hid!)}>
            Show in Structure
          </Button>
        ) : null,
    },
  ];
  const key = (finding: Finding) => [finding.hid, finding.message].join("/");
  return (
    <div className="tk-scroll">
      <p className="tk-text ui-muted">Structural validity does not establish evidence sufficiency or certification authorization.</p>
      <Section title={dirty ? "Working Argument" : "Structure"} count={local.length}>
        <DataTable label="Structure findings" columns={columns} rows={local} rowKey={key} empty="No findings" />
      </Section>
      <Section
        title="Backend, Last Committed"
        count={stored.length}
        actions={
          <Button size="sm" busy={checking} onClick={onCheck}>
            Validate
          </Button>
        }
      >
        <DataTable label="Backend findings" columns={columns} rows={stored} rowKey={key} empty="No findings" />
      </Section>
    </div>
  );
}

/* ----------------------------------------------------------------- export */

interface ExportBarProps {
  argument: Argument;
  svg: () => SVGSVGElement | null;
  ready: boolean;
  onError: (message: string | null) => void;
}

function ExportBar({ argument, svg, ready, onError }: ExportBarProps) {
  const [scope, setScope] = useState<"full" | "viewport">("full");
  const { hid } = argument.rootGoal;
  const markup = () => {
    const element = svg();
    if (!element) throw new Error("The diagram is not ready.");
    return serializeDiagramSvg(element, { scope, title: `${hid} ${statementOf(argument.rootGoal)}` });
  };
  const run = (task: () => void | Promise<void>) => async () => {
    onError(null);
    try {
      await task();
    } catch (error) {
      onError(errorText(error));
    }
  };
  return (
    <div className="tk-bar">
      <Select
        aria-label="Diagram scope"
        value={scope}
        options={[
          { value: "full", label: "Full structure" },
          { value: "viewport", label: "Current view" },
        ]}
        onChange={(event) => setScope(event.target.value as typeof scope)}
      />
      <Button size="sm" disabled={!ready} onClick={run(() => downloadText(markup(), fileName(hid, "goal-structure", "svg"), "image/svg+xml"))}>
        SVG
      </Button>
      <Button size="sm" disabled={!ready} onClick={run(async () => saveBlob(await renderSvgToPng(markup()), fileName(hid, "goal-structure", "png")))}>
        PNG
      </Button>
      <Button size="sm" onClick={run(() => downloadText(exportGsnJson(argument), fileName(hid, "argument", "json"), "application/json"))}>
        JSON
      </Button>
      <Button size="sm" onClick={run(() => downloadText(exportGsnMarkdown(argument), fileName(hid, "argument", "md"), "text/markdown"))}>
        Markdown
      </Button>
      <span className="ui-spacer" />
      <span className="ui-muted">Structural validity does not establish evidence sufficiency.</span>
    </div>
  );
}
