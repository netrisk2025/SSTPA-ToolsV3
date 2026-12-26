import { Pencil, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import type { CommitRequest, CoreNode, CoreRelationship } from "@/types/models";
import { useGoalKeeperList, useSoIGraph } from "@/api/queries";
import { getToolManifest } from "@/domain/manifests";
import { ToolShell } from "@/components/shell/ToolShell";
import { Badge, Button, Checkbox, EmptyState, Select } from "@/components/ui/Primitives";
import {
  assuranceLabel,
  assurancesOf,
  AttackTreeBadge,
  attributeRows,
  commitRequest,
  compareHid,
  connectorEdge,
  countEdits,
  CreateNodeDialog,
  criticalitiesOf,
  CRITICALITY_KEYS,
  DataTable,
  HidLink,
  indexGraph,
  isDerived,
  Loading,
  matches,
  ModelDiagram,
  nodeSpec,
  plural,
  PropertyForm,
  SearchField,
  Section,
  useCommitReview,
  useModelDock,
  useNodeDeltas,
  useStagedGuard,
  type Column,
  type GraphIndex,
  type PropertyDelta,
  type SceneNode,
  type ToolProps,
} from "./toolkit";
import { assetFindings, assetParent, inheritedCriticality, type AssetFinding } from "./findings";

const manifest = getToolManifest("assets")!;
const TOOL = manifest.toolId;
const TRACE_TYPES = ["HOLDS", "TRANSPORTS", "USES"];
const ALLOCATED = [
  ["Component", "Elements"],
  ["SystemFunction", "Functions"],
  ["Interface", "Interfaces"],
  ["State", "States"],
  ["Environment", "Environments"],
] as const;

const MODES = [
  { value: "table", label: "Table" },
  { value: "detail", label: "Detail" },
  { value: "regime", label: "Regime" },
  { value: "validation", label: "Validation" },
] as const;
type Mode = (typeof MODES)[number]["value"];

interface AssetRow {
  asset: CoreNode;
  regimes: CoreNode[];
  losses: CoreNode[];
  goals: CoreNode[];
  allocated: Map<string, CoreNode[]>;
  goalStatus: string;
  findings: AssetFinding[];
}

/** Entities, States and Environments reached through CURRENT trace connectors and Losses. */
function allocations(asset: CoreNode, losses: CoreNode[], index: GraphIndex): Map<string, CoreNode[]> {
  const trace = index.in(asset.hid).filter((r) => TRACE_TYPES.includes(r.type) && r.properties.TraceStatus === "CURRENT");
  const hids = new Set([
    ...trace.flatMap((r) => [r.sourceHID, String(r.properties.TraceStateHID ?? "")]),
    ...losses.flatMap((loss) => index.out(loss.hid, "HAS_ENVIRONMENT").map((r) => r.targetHID)),
  ]);
  const nodes = [...hids].flatMap((hid) => index.get(hid) ?? []).sort((a, b) => compareHid(a.hid, b.hid));
  return new Map(ALLOCATED.map(([label]) => [label, nodes.filter((node) => node.label === label)]));
}

const worst = (findings: AssetFinding[]) =>
  (["ERROR", "WARNING", "INFO"] as const).find((severity) => findings.some((finding) => finding.severity === severity));
const SEVERITY_TONE = { ERROR: "error", WARNING: "warning", INFO: "info" } as const;

function FlagBadges({ names, inherited }: { names: string[]; inherited?: boolean }) {
  return (
    <span className="tk-inline">
      {names.map((name) => (
        <Badge key={name} outline={inherited} title={inherited ? "Inherited" : undefined}>
          {inherited ? `^${name}` : name}
        </Badge>
      ))}
    </span>
  );
}

export function AssetManagerTool(props: ToolProps) {
  if (!props.context.soiHID) return <EmptyState title="Select a System of Interest" />;
  return <AssetManager key={props.context.soiHID} {...props} />;
}

function AssetManager({ context, onOpenNode, onOpenTool }: ToolProps) {
  const { soiHID, focusNodeHID, focusNodeLabel } = context;
  const graph = useSoIGraph(soiHID);
  const goals = useGoalKeeperList(soiHID);
  const focusAsset = focusNodeLabel === "Asset" ? (focusNodeHID ?? null) : null;

  const [mode, setMode] = useState<Mode>(MODES.find((item) => item.value === context.launchMode)?.value ?? (focusAsset ? "detail" : "table"));
  const [selected, setSelected] = useState<string | null>(focusAsset);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [selectedRegime, setSelectedRegime] = useState<string | null>(null);
  const [associated, setAssociated] = useState(
    focusNodeHID && focusNodeLabel && ALLOCATED.some(([label]) => label === focusNodeLabel) ? focusNodeHID : null,
  );
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState("");
  const [criticality, setCriticality] = useState("");
  const [showHierarchy, setShowHierarchy] = useState(true);
  const [creating, setCreating] = useState<"asset" | "regime" | null>(null);

  const { deltas, edit, reset } = useNodeDeltas();
  const { review, dialog } = useCommitReview();
  const index = useMemo(() => indexGraph(graph.data?.nodes, graph.data?.relationships), [graph.data]);

  const rows = useMemo<AssetRow[]>(() => {
    const status = new Map<string, string[]>();
    for (const goal of goals.data ?? [])
      if (goal.asset) status.set(goal.asset.hid, [...(status.get(goal.asset.hid) ?? []), goal.status]);
    return index
      .list("Asset")
      .map((asset) => {
        const losses = index.targets(asset.hid, "HAS_LOSS").sort((a, b) => compareHid(a.hid, b.hid));
        const statuses = status.get(asset.hid) ?? [];
        return {
          asset,
          losses,
          regimes: index.targets(asset.hid, "HAS_REGIME"),
          goals: index.targets(asset.hid, "HAS_GOAL"),
          allocated: allocations(asset, losses, index),
          goalStatus: statuses.length === 0 ? "None" : statuses.every((value) => value === "Complete") ? "Complete" : "Incomplete",
          findings: assetFindings(asset, index),
        };
      })
      .sort((a, b) => compareHid(a.asset.hid, b.asset.hid));
  }, [index, goals.data]);

  const visible = useMemo(
    () =>
      rows.filter(
        ({ asset, allocated }) =>
          matches(search, asset.hid, asset.name, asset.shortDescription) &&
          (!kind || (kind === "derived") === isDerived(asset)) &&
          (!criticality || asset.properties[`${criticality}Critical`] === true) &&
          (!associated || [...allocated.values()].some((nodes) => nodes.some((node) => node.hid === associated))),
      ),
    [rows, search, kind, criticality, associated],
  );
  const row = rows.find((item) => item.asset.hid === selected) ?? null;

  const request = useMemo(() => buildRequest(soiHID, deltas, index), [soiHID, deltas, index]);
  const blocked = useStagedGuard(request);
  const readOnly = context.readOnly || blocked;
  const invalidName = Object.values(deltas).some((delta) => delta.Name !== undefined && !String(delta.Name).trim());

  const dock = useModelDock({ slug: "assets", context, staging: request !== null, selection: selected ? [selected] : [] });

  const commit = () => {
    if (!request) return;
    review(request, {
      items: Object.entries(deltas).flatMap(([hid, delta]) => Object.keys(delta).map((key) => `${hid} ${key} = ${delta[key] ?? "Null"}`)),
      warnings: flagRemovalWarnings(deltas, index),
      onCommitted: reset,
    });
  };

  const openDetail = (hid: string) => {
    setSelected(hid);
    setMode("detail");
  };

  let body;
  if (!graph.data) body = <Loading error={graph.error} />;
  else if (mode === "table")
    body = (
      <>
        <div className="tk-bar">
          <SearchField label="Search assets" value={search} onChange={setSearch} />
          <Select
            aria-label="Type"
            value={kind}
            options={[
              { value: "", label: "All types" },
              { value: "primary", label: "Primary" },
              { value: "derived", label: "Derived" },
            ]}
            onChange={(event) => setKind(event.target.value)}
          />
          <Select
            aria-label="Criticality"
            value={criticality}
            options={[
              { value: "", label: "All criticality" },
              ...CRITICALITY_KEYS.filter((key) => key.endsWith("Critical")).map((key) => ({ value: key.slice(0, -8), label: key.slice(0, -8) })),
            ]}
            onChange={(event) => setCriticality(event.target.value)}
          />
          {associated && (
            <Button size="sm" onClick={() => setAssociated(null)} title="Clear filter">
              Associated with {associated}
            </Button>
          )}
          <span className="ui-spacer" />
          <Checkbox label="Hierarchy" checked={showHierarchy} onChange={setShowHierarchy} />
        </div>
        <div className={showHierarchy && visible.length > 0 ? "tk-table-top" : "tk-main"}>
          <AssetTable
            rows={visible}
            deltas={deltas}
            selected={selected}
            expanded={expanded}
            empty={rows.length === 0 ? "No assets" : "No matching assets"}
            onSelect={(hid) => {
              setSelected(hid);
              setExpanded(expanded === hid ? null : hid);
            }}
            onDetail={openDetail}
            onOpenNode={onOpenNode}
          />
        </div>
        {showHierarchy && visible.length > 0 && (
          <div className="tk-diagram-fill">
            <AssetHierarchy assets={visible.map((item) => item.asset)} index={index} selected={selected} onSelect={setSelected} onOpen={onOpenNode} />
          </div>
        )}
      </>
    );
  else if (mode === "detail")
    body = row ? (
      <AssetDetail
        row={row}
        index={index}
        delta={deltas[row.asset.hid] ?? {}}
        readOnly={readOnly}
        onEdit={(values) => edit(row.asset, values)}
        onSelect={openDetail}
        onOpenNode={onOpenNode}
        onOpenTool={onOpenTool}
      />
    ) : (
      <EmptyState title={rows.length > 0 ? "Select an asset" : "No assets"} />
    );
  else if (mode === "regime")
    body = (
      <RegimeView
        index={index}
        deltas={deltas}
        selected={selectedRegime}
        readOnly={readOnly}
        onSelect={setSelectedRegime}
        onEdit={edit}
        onCreate={() => setCreating("regime")}
        onOpenNode={onOpenNode}
      />
    );
  else
    body = (
      <ValidationView
        findings={rows.flatMap((item) => item.findings)}
        readOnly={readOnly}
        onAsset={openDetail}
        onInherit={(asset) => {
          const parent = assetParent(asset, index);
          if (parent) edit(asset, inheritedCriticality(parent));
        }}
        onOpenNode={onOpenNode}
        onOpenTool={onOpenTool}
      />
    );

  const findingCount = rows.reduce((sum, item) => sum + item.findings.length, 0);
  const total = graph.data?.totalNodes ?? 0;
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
        commit: { onRun: commit, disabled: !request || invalidName, title: invalidName ? "Name is required" : undefined },
      }}
      toolbar={
        <Button size="sm" icon={Plus} disabled={readOnly || !graph.data} onClick={() => setCreating("asset")}>
          New Asset
        </Button>
      }
      error={goals.error ? `Goal status unavailable: ${goals.error.message}` : null}
      status={
        graph.data && (
          <>
            <span>{plural(rows.length, "asset")}</span>
            <span>{plural(rows.reduce((sum, item) => sum + item.losses.length, 0), "loss", "losses")}</span>
            <span>{plural(findingCount, "finding")}</span>
            {total > graph.data.nodes.length && (
              <Badge tone="warning">
                {graph.data.nodes.length} of {total} nodes loaded
              </Badge>
            )}
            {blocked && <Badge tone="warning">Changes staged elsewhere</Badge>}
          </>
        )
      }
      {...dock}
    >
      {mode === "detail" && rows.length > 0 && (
        <div className="tk-bar">
          <Select
            aria-label="Asset"
            value={selected ?? ""}
            options={[
              { value: "", label: "Select an asset", disabled: true },
              ...rows.map(({ asset }) => ({ value: asset.hid, label: `${asset.hid} ${asset.name}` })),
            ]}
            onChange={(event) => setSelected(event.target.value)}
          />
        </div>
      )}
      {body}
      {creating === "asset" && (
        <NewAssetDialog
          index={index}
          onClose={() => setCreating(null)}
          onSubmit={(values) => {
            setCreating(null);
            review(createAssetRequest(soiHID, values, index), {
              title: "Create asset?",
              onCommitted: (response) => {
                const created = response.createdNodes.find((item) => item.tempId === "$asset");
                if (created) openDetail(created.hid);
              },
            });
          }}
        />
      )}
      {creating === "regime" && (
        <NewRegimeDialog
          index={index}
          asset={selected}
          template={selectedRegime}
          onClose={() => setCreating(null)}
          onSubmit={(asset, properties) => {
            setCreating(null);
            review(
              {
                toolId: TOOL,
                soiHID,
                createNodes: [{ tempId: "$regime", label: "Regime", parentId: asset, parentRelType: "HAS_REGIME", properties }],
              },
              { title: "Create regime?", onCommitted: (response) => setSelectedRegime(response.createdNodes[0]?.hid ?? null) },
            );
          }}
        />
      )}
      {dialog}
    </ToolShell>
  );
}

/* ---------------------------------------------------------------- requests */

/**
 * Property edits plus the `DERIVES` connector that must follow `AssetParent`.
 * The Backend checks the property; the connector is what the model text shows.
 */
function buildRequest(soiHID: string, deltas: Record<string, PropertyDelta>, index: GraphIndex): CommitRequest | null {
  const createRelationships: CommitRequest["createRelationships"] = [];
  const deleteRelationships: CommitRequest["deleteRelationships"] = [];
  for (const [hid, delta] of Object.entries(deltas)) {
    if (!("AssetParent" in delta)) continue;
    const parent = delta.AssetParent as string | null;
    const existing = index.in(hid, "DERIVES");
    deleteRelationships.push(...existing.filter((r) => r.sourceHID !== parent).map(({ id }) => ({ id })));
    if (parent && !existing.some((r) => r.sourceHID === parent)) createRelationships.push({ sourceId: parent, targetId: hid, type: "DERIVES" });
  }
  return commitRequest(
    { toolId: TOOL, soiHID },
    {
      updateNodes: Object.entries(deltas).map(([id, properties]) => ({ id, properties })),
      createRelationships,
      deleteRelationships,
    },
  );
}

function createAssetRequest(soiHID: string, values: PropertyDelta, index: GraphIndex): CommitRequest {
  const parent = values.AssetType === "Derived" ? index.get(String(values.AssetParent)) : undefined;
  return {
    toolId: TOOL,
    soiHID,
    createNodes: [
      {
        tempId: "$asset",
        label: "Asset",
        parentId: soiHID,
        parentRelType: "HAS_ASSET",
        properties: { ...values, IsPrimary: !parent, ...(parent && inheritedCriticality(parent)) },
      },
    ],
    createRelationships: parent ? [{ sourceId: parent.hid, targetId: "$asset", type: "DERIVES" }] : [],
  };
}

/** Losses that a cleared Criticality or Assurance flag leaves unsupported (§6.5.7.9). */
function flagRemovalWarnings(deltas: Record<string, PropertyDelta>, index: GraphIndex): string[] {
  return Object.entries(deltas).flatMap(([hid, delta]) => {
    const cleared = Object.keys(delta).filter((key) => delta[key] === false && key !== "IsPrimary");
    return index
      .targets(hid, "HAS_LOSS")
      .filter((loss) => cleared.some((key) => loss.properties[key] === true))
      .map((loss) => `${loss.hid} ${loss.name} is no longer supported by ${hid}. It is kept.`);
  });
}

/* ------------------------------------------------------------------- table */

interface AssetTableProps {
  rows: AssetRow[];
  deltas: Record<string, PropertyDelta>;
  selected: string | null;
  expanded: string | null;
  empty: string;
  onSelect: (hid: string) => void;
  onDetail: (hid: string) => void;
  onOpenNode?: (hid: string) => void;
}

function AssetTable({ rows, deltas, selected, expanded, empty, onSelect, onDetail, onOpenNode }: AssetTableProps) {
  const columns: Column<AssetRow>[] = [
    { id: "hid", header: "HID", sort: (r) => r.asset.hid, cell: (r) => <HidLink hid={r.asset.hid} onOpen={onOpenNode} /> },
    { id: "name", header: "Name", sort: (r) => r.asset.name, cell: (r) => r.asset.name },
    {
      id: "type",
      header: "Asset Type",
      sort: (r) => `${isDerived(r.asset)} ${String(r.asset.properties.AssetType ?? "")}`,
      cell: (r) => (
        <span className="tk-inline">
          <Badge mono>{isDerived(r.asset) ? "DERIVED" : "PRIMARY"}</Badge>
          {r.asset.properties.AssetType ? String(r.asset.properties.AssetType) : null}
        </span>
      ),
    },
    {
      id: "criticality",
      header: "Criticality",
      sort: (r) => criticalitiesOf(r.asset.properties).join(),
      cell: (r) => <FlagBadges names={criticalitiesOf(r.asset.properties)} inherited={isDerived(r.asset)} />,
    },
    {
      id: "assurance",
      header: "Assurance",
      sort: (r) => assurancesOf(r.asset.properties).join(),
      cell: (r) => <FlagBadges names={assurancesOf(r.asset.properties).map(assuranceLabel)} />,
    },
    { id: "regimes", header: "Regimes", sort: (r) => r.regimes.map((n) => n.name).join(), cell: (r) => r.regimes.map((n) => n.name).join(", ") },
    {
      id: "allocated",
      header: "Allocated",
      numeric: true,
      sort: (r) => [...r.allocated.values()].reduce((sum, nodes) => sum + nodes.length, 0),
      cell: (r) => [...r.allocated.values()].reduce((sum, nodes) => sum + nodes.length, 0),
    },
    { id: "losses", header: "Losses", numeric: true, sort: (r) => r.losses.length, cell: (r) => r.losses.length },
    {
      id: "goal",
      header: "Goal",
      sort: (r) => r.goalStatus,
      cell: (r) => <Badge tone={r.goalStatus === "Complete" ? "success" : "neutral"}>{r.goalStatus}</Badge>,
    },
    {
      id: "validation",
      header: "Validation",
      sort: (r) => r.findings.length,
      cell: (r) => {
        const severity = worst(r.findings);
        return severity ? <Badge tone={SEVERITY_TONE[severity]}>{plural(r.findings.length, "finding")}</Badge> : <Badge tone="success">Valid</Badge>;
      },
    },
  ];
  return (
    <DataTable
      label="Assets"
      columns={columns}
      rows={rows}
      rowKey={(r) => r.asset.hid}
      rowClass={(r) => (deltas[r.asset.hid] ? "tk-staged" : undefined)}
      selectedKey={selected}
      onSelect={(r) => onSelect(r.asset.hid)}
      onOpen={(r) => onDetail(r.asset.hid)}
      empty={empty}
      detail={(r) => {
        if (r.asset.hid !== expanded) return null;
        const parent = r.asset.properties.AssetParent;
        return (
          <div className="tk-stack">
            {r.asset.shortDescription && <p className="tk-text">{r.asset.shortDescription}</p>}
            <dl className="ui-properties">
              {ALLOCATED.map(([label, title]) => {
                const nodes = r.allocated.get(label) ?? [];
                if (nodes.length === 0) return null;
                return (
                  <PropertyRow key={label} label={title}>
                    <span className="tk-inline">
                      {nodes.map((node) => (
                        <span key={node.hid} className="tk-inline">
                          <HidLink hid={node.hid} onOpen={onOpenNode} /> {node.name}
                        </span>
                      ))}
                    </span>
                  </PropertyRow>
                );
              })}
              {typeof parent === "string" && parent && (
                <PropertyRow label="Derived From">
                  <HidLink hid={parent} onOpen={onOpenNode} />
                </PropertyRow>
              )}
            </dl>
            <div>
              <Button size="sm" icon={Pencil} onClick={() => onDetail(r.asset.hid)}>
                Open Detail
              </Button>
            </div>
          </div>
        );
      }}
    />
  );
}

function PropertyRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

/* --------------------------------------------------------------- hierarchy */

interface AssetHierarchyProps {
  assets: CoreNode[];
  index: GraphIndex;
  selected: string | null;
  onSelect: (hid: string) => void;
  onOpen?: (hid: string) => void;
}

/** KerML 1.0 features joined by `Derives`, `HasLoss`, `HasGoal` and `HasRegime` connectors. */
function AssetHierarchy({ assets, index, selected, onSelect, onOpen }: AssetHierarchyProps) {
  const hids = assets.map((asset) => asset.hid).join("|");
  const scene = useMemo(() => {
    const nodes = new Map<string, SceneNode>();
    const edges = new Map<string, CoreRelationship>();
    const addNode = (node: CoreNode) => {
      if (nodes.has(node.hid)) return;
      const keys =
        node.label === "Asset"
          ? ["AssetType", ...CRITICALITY_KEYS.filter((key) => !key.endsWith("Description")), ...assurancesOf(node.properties)]
          : node.label === "Loss"
            ? ["AttackTreeStatus"]
            : [];
      const doc = node.label === "GsnGoal" ? String(node.properties.GoalStatement ?? "") : null;
      nodes.set(node.hid, { id: node.hid, spec: nodeSpec(node, { attributes: attributeRows(node.properties, keys), doc: doc || null }) });
    };
    const link = (relationship: CoreRelationship) => {
      const source = index.get(relationship.sourceHID);
      const target = index.get(relationship.targetHID);
      if (!source || !target) return;
      addNode(source);
      addNode(target);
      edges.set(relationship.id, relationship);
    };
    for (const hid of hids ? hids.split("|") : []) {
      const asset = index.get(hid);
      if (!asset) continue;
      addNode(asset);
      for (const type of ["DERIVES", "HAS_LOSS", "HAS_GOAL", "HAS_REGIME"]) index.out(hid, type).forEach(link);
      index.in(hid, "DERIVES").forEach(link);
      index.in(hid, "DERIVED_FROM").forEach(link);
    }
    return { nodes: [...nodes.values()], edges: [...edges.values()].map((relationship) => connectorEdge(relationship)) };
  }, [hids, index]);
  return (
    <ModelDiagram
      label="Asset hierarchy"
      nodes={scene.nodes}
      edges={scene.edges}
      selectedId={selected}
      onSelect={(id) => id && index.get(id)?.label === "Asset" && onSelect(id)}
      onOpen={onOpen}
    />
  );
}

/* ------------------------------------------------------------------ detail */

const TYPE_OPTIONS = [
  { value: "Organic", label: "Organic (Primary)" },
  { value: "Horizontal", label: "Horizontal (Primary)" },
  { value: "Derived", label: "Derived" },
];

interface OriginFieldsProps {
  type: string;
  parent: string;
  candidates: CoreNode[];
  disabled?: boolean;
  onChange: (values: PropertyDelta) => void;
}

/** Type and parent change together: a DERIVED Asset takes its Criticality from the parent. */
function OriginFields({ type, parent, candidates, disabled, onChange }: OriginFieldsProps) {
  const options = candidates.map((asset) => ({ value: asset.hid, label: `${asset.hid} ${asset.name}` }));
  return (
    <div className="tk-form">
      <Select
        label="Asset Type"
        value={type}
        disabled={disabled}
        options={[{ value: "", label: "Null (Primary)" }, ...TYPE_OPTIONS.map((option) => ({ ...option, disabled: option.value === "Derived" && candidates.length === 0 }))]}
        onChange={(event) => {
          const next = event.target.value || null;
          const first = candidates[0];
          onChange(
            next === "Derived" && first
              ? { AssetType: next, AssetParent: first.hid, IsPrimary: false, ...inheritedCriticality(first) }
              : { AssetType: next, AssetParent: null, IsPrimary: true },
          );
        }}
      />
      {type === "Derived" && (
        <Select
          label="Derived From"
          value={parent}
          disabled={disabled}
          options={options}
          onChange={(event) => {
            const asset = candidates.find((item) => item.hid === event.target.value);
            if (asset) onChange({ AssetParent: asset.hid, ...inheritedCriticality(asset) });
          }}
        />
      )}
    </div>
  );
}

interface AssetDetailProps extends Pick<ToolProps, "onOpenNode" | "onOpenTool"> {
  row: AssetRow;
  index: GraphIndex;
  delta: PropertyDelta;
  readOnly: boolean;
  onEdit: (values: PropertyDelta) => void;
  onSelect: (hid: string) => void;
}

function AssetDetail({ row, index, delta, readOnly, onEdit, onSelect, onOpenNode, onOpenTool }: AssetDetailProps) {
  const { asset } = row;
  const type = String(("AssetType" in delta ? delta.AssetType : asset.properties.AssetType) ?? "");
  const storedParent = assetParent(asset, index)?.hid ?? "";
  const parent = String(("AssetParent" in delta ? delta.AssetParent : storedParent) ?? "");
  const lossColumns: Column<CoreNode>[] = [
    { id: "hid", header: "HID", sort: (n) => n.hid, cell: (n) => <HidLink hid={n.hid} onOpen={onOpenNode} /> },
    { id: "name", header: "Name", sort: (n) => n.name, cell: (n) => n.name },
    { id: "criticality", header: "Criticality", cell: (n) => criticalitiesOf(n.properties).join(", ") },
    { id: "assurance", header: "Assurance", cell: (n) => assurancesOf(n.properties).map(assuranceLabel).join(", ") },
    {
      id: "environment",
      header: "Environment",
      cell: (n) => {
        const environment = index.targets(n.hid, "HAS_ENVIRONMENT")[0];
        return environment ? environment.name : <Badge tone="warning">Unassigned</Badge>;
      },
    },
    { id: "status", header: "Attack Tree", sort: (n) => String(n.properties.AttackTreeStatus), cell: (n) => <AttackTreeBadge loss={n} /> },
    { id: "valid", header: "Tree Valid", cell: (n) => (n.properties.TreeIsValid === true ? "Yes" : "No") },
    { id: "paths", header: "Paths", numeric: true, cell: (n) => String(n.properties.PathCount ?? "Null") },
    {
      id: "open",
      header: "",
      cell: (n) => (
        <Button size="sm" variant="ghost" onClick={() => onOpenTool?.("loss", n.hid)}>
          Open in Loss Tool
        </Button>
      ),
    },
  ];
  const goalColumns: Column<CoreNode>[] = [
    { id: "hid", header: "HID", cell: (n) => <HidLink hid={n.hid} onOpen={onOpenNode} /> },
    { id: "statement", header: "Statement", cell: (n) => String(n.properties.GoalStatement ?? n.name) },
    {
      id: "open",
      header: "",
      cell: (n) => (
        <Button size="sm" variant="ghost" onClick={() => onOpenTool?.("goalkeeper", n.hid)}>
          Open in Goal Keeper
        </Button>
      ),
    },
  ];
  return (
    <div className="tk-scroll">
      <Section title={`${asset.hid} ${asset.name}`} actions={onOpenNode && <Button size="sm" onClick={() => onOpenNode(asset.hid)}>Open Node</Button>}>
        <div className="tk-stack">
          <OriginFields
            type={type}
            parent={parent}
            candidates={index.list("Asset").filter((item) => item.hid !== asset.hid && !isDerived(item))}
            disabled={readOnly}
            onChange={onEdit}
          />
          <PropertyForm
            node={asset}
            delta={delta}
            readOnly={readOnly}
            groups={["ID", "Description", "Criticality", "Assurances"]}
            exclude={["uuid", "TypeName", "OwnerEmail", "CreatorEmail", "VersionID"]}
            onChange={(key, value) => onEdit({ [key]: value })}
          />
        </div>
      </Section>
      <Section title="Model">
        <div className="tk-diagram">
          <AssetHierarchy assets={[asset]} index={index} selected={asset.hid} onSelect={onSelect} onOpen={onOpenNode} />
        </div>
      </Section>
      <Section
        title="Losses"
        count={row.losses.length}
        actions={
          <Button size="sm" onClick={() => onOpenTool?.("context", asset.hid, "allocation")}>
            Launch Context Tool
          </Button>
        }
      >
        <DataTable label="Losses" columns={lossColumns} rows={row.losses} rowKey={(n) => n.hid} empty="No losses" />
      </Section>
      <Section title="Root Goals" count={row.goals.length} actions={<Badge>{row.goalStatus}</Badge>}>
        <DataTable label="Root Goals" columns={goalColumns} rows={row.goals} rowKey={(n) => n.hid} empty="No root goals" />
      </Section>
    </div>
  );
}

function NewAssetDialog({ index, onClose, onSubmit }: { index: GraphIndex; onClose: () => void; onSubmit: (values: PropertyDelta) => void }) {
  const candidates = index.list("Asset").filter((asset) => !isDerived(asset));
  return (
    <CreateNodeDialog
      label="Asset"
      title="New Asset"
      groups={["Criticality", "Assurances"]}
      initial={{ AssetType: "Organic" }}
      ready={(values) => values.AssetType !== "Derived" || Boolean(values.AssetParent)}
      onClose={onClose}
      onSubmit={onSubmit}
    >
      {(values, change) => (
        <OriginFields type={String(values.AssetType ?? "")} parent={String(values.AssetParent ?? "")} candidates={candidates} onChange={change} />
      )}
    </CreateNodeDialog>
  );
}

/* ------------------------------------------------------------------ regime */

const REGIME_GROUPS = ["Criticality", "Contact Info", "Authoritative Documentation"];

interface RegimeViewProps {
  index: GraphIndex;
  deltas: Record<string, PropertyDelta>;
  selected: string | null;
  readOnly: boolean;
  onSelect: (hid: string) => void;
  onEdit: (node: CoreNode, values: PropertyDelta) => void;
  onCreate: () => void;
  onOpenNode?: (hid: string) => void;
}

function RegimeView({ index, deltas, selected, readOnly, onSelect, onEdit, onCreate, onOpenNode }: RegimeViewProps) {
  const regimes = index.list("Regime");
  const regime = regimes.find((node) => node.hid === selected);
  const columns: Column<CoreNode>[] = [
    { id: "hid", header: "HID", sort: (n) => n.hid, cell: (n) => <HidLink hid={n.hid} onOpen={onOpenNode} /> },
    { id: "name", header: "Name", sort: (n) => n.name, cell: (n) => n.name },
    {
      id: "asset",
      header: "Asset",
      sort: (n) => index.sources(n.hid, "HAS_REGIME")[0]?.name ?? "",
      cell: (n) =>
        index.sources(n.hid, "HAS_REGIME").map((asset) => (
          <span key={asset.hid} className="tk-inline">
            <HidLink hid={asset.hid} onOpen={onOpenNode} /> {asset.name}
          </span>
        )),
    },
    { id: "criticality", header: "Criticality", cell: (n) => <FlagBadges names={criticalitiesOf(n.properties)} /> },
    { id: "authority", header: "Authority", sort: (n) => String(n.properties.AuthorityOrg ?? ""), cell: (n) => String(n.properties.AuthorityOrg ?? n.properties.AuthorityName ?? "") },
  ];
  return (
    <div className="tk-scroll">
      <Section
        title="Regimes"
        count={regimes.length}
        actions={
          <Button size="sm" icon={Plus} disabled={readOnly || index.list("Asset").length === 0} onClick={onCreate}>
            {regime ? "Clone Regime" : "New Regime"}
          </Button>
        }
      >
        <DataTable
          label="Regimes"
          columns={columns}
          rows={regimes}
          rowKey={(n) => n.hid}
          rowClass={(n) => (deltas[n.hid] ? "tk-staged" : undefined)}
          selectedKey={selected}
          onSelect={(n) => onSelect(n.hid)}
          empty="No regimes"
        />
      </Section>
      {regime && (
        <Section title={`${regime.hid} ${regime.name}`}>
          <PropertyForm
            node={regime}
            delta={deltas[regime.hid] ?? {}}
            readOnly={readOnly}
            groups={["ID", ...REGIME_GROUPS]}
            exclude={["HID", "uuid", "TypeName", "Owner", "OwnerEmail", "Creator", "CreatorEmail", "Created", "LastTouch", "VersionID"]}
            onChange={(key, value) => onEdit(regime, { [key]: value })}
          />
        </Section>
      )}
    </div>
  );
}

interface NewRegimeDialogProps {
  index: GraphIndex;
  asset: string | null;
  template: string | null;
  onClose: () => void;
  onSubmit: (asset: string, values: PropertyDelta) => void;
}

/** New Regime, optionally cloned from an existing one. The clone gets its own HID and uuid. */
function NewRegimeDialog({ index, asset, template, onClose, onSubmit }: NewRegimeDialogProps) {
  const assets = index.list("Asset");
  const [owner, setOwner] = useState(asset ?? assets[0]?.hid ?? "");
  const [source, setSource] = useState(template ?? "");
  const node = source ? index.get(source) : undefined;
  const copyable = [...CRITICALITY_KEYS, "AuthorityName", "AuthorityTitle", "AuthorityOrg", "AuthorityEmail", "SupInfo", "DomainGuidance"];
  const initial: PropertyDelta = node
    ? {
        Name: node.name,
        ...Object.fromEntries(
          copyable.flatMap((key) => {
            const value = node.properties[key];
            return value != null && value !== false && value !== "" ? [[key, value]] : [];
          }),
        ),
      }
    : {};
  return (
    <CreateNodeDialog
      key={source}
      label="Regime"
      title={node ? "Clone Regime" : "New Regime"}
      groups={REGIME_GROUPS}
      initial={initial}
      ready={() => Boolean(owner)}
      onClose={onClose}
      onSubmit={(values) => onSubmit(owner, values)}
    >
      {() => (
        <div className="tk-form">
          <Select label="Asset" value={owner} options={assets.map((item) => ({ value: item.hid, label: `${item.hid} ${item.name}` }))} onChange={(event) => setOwner(event.target.value)} />
          <Select
            label="Clone From"
            value={source}
            options={[{ value: "", label: "None" }, ...index.list("Regime").map((item) => ({ value: item.hid, label: `${item.hid} ${item.name}` }))]}
            onChange={(event) => setSource(event.target.value)}
          />
        </div>
      )}
    </CreateNodeDialog>
  );
}

/* -------------------------------------------------------------- validation */

interface ValidationViewProps extends Pick<ToolProps, "onOpenNode" | "onOpenTool"> {
  findings: AssetFinding[];
  readOnly: boolean;
  onAsset: (hid: string) => void;
  onInherit: (asset: CoreNode) => void;
}

function ValidationView({ findings, readOnly, onAsset, onInherit, onOpenNode, onOpenTool }: ValidationViewProps) {
  const environment = findings.filter((finding) => finding.kind === "LOSS_ENVIRONMENT" || finding.kind === "LOSS_MISSING");
  const invalidated = findings.filter((finding) => finding.kind === "LOSS_INVALIDATED");
  const other = findings.filter((finding) => !environment.includes(finding) && !invalidated.includes(finding));
  const columns = (action: (finding: AssetFinding) => React.ReactNode): Column<AssetFinding>[] => [
    { id: "severity", header: "Severity", sort: (f) => ["ERROR", "WARNING", "INFO"].indexOf(f.severity), cell: (f) => <Badge tone={SEVERITY_TONE[f.severity]}>{f.severity}</Badge> },
    { id: "asset", header: "Asset", sort: (f) => f.asset.hid, cell: (f) => <span className="tk-inline"><HidLink hid={f.asset.hid} onOpen={onOpenNode} /> {f.asset.name}</span> },
    { id: "finding", header: "Finding", sort: (f) => f.message, cell: (f) => f.message },
    { id: "action", header: "", cell: action },
  ];
  const key = (finding: AssetFinding) => [finding.asset.hid, finding.kind, finding.message].join("/");
  return (
    <div className="tk-scroll">
      <Section title="Losses without Environment" count={environment.length}>
        <DataTable
          label="Losses without Environment"
          rows={environment}
          rowKey={key}
          empty="None"
          columns={columns((f) => (
            <Button size="sm" variant="ghost" onClick={() => onOpenTool?.("context", f.loss?.hid ?? f.asset.hid, "allocation")}>
              Launch Context Tool
            </Button>
          ))}
        />
      </Section>
      <Section title="Invalidated Attack Trees" count={invalidated.length}>
        <DataTable
          label="Invalidated Attack Trees"
          rows={invalidated}
          rowKey={key}
          empty="None"
          columns={columns((f) => (
            <Button size="sm" variant="ghost" onClick={() => onOpenTool?.("loss", f.loss?.hid)}>
              Open in Loss Tool
            </Button>
          ))}
        />
      </Section>
      <Section title="Definition" count={other.length}>
        <DataTable
          label="Definition findings"
          rows={other}
          rowKey={key}
          empty="None"
          columns={columns((f) =>
            f.kind === "INHERITANCE" ? (
              <Button size="sm" variant="ghost" disabled={readOnly} onClick={() => onInherit(f.asset)}>
                Stage Inherited Values
              </Button>
            ) : f.kind === "NO_GOAL" ? (
              <Button size="sm" variant="ghost" onClick={() => onOpenTool?.("goalkeeper", f.asset.hid)}>
                Open in Goal Keeper
              </Button>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => onAsset(f.asset.hid)}>
                Open Detail
              </Button>
            ),
          )}
        />
      </Section>
    </div>
  );
}
