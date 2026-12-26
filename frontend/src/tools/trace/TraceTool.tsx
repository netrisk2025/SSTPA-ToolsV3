import { useMemo, useState } from "react";
import type { CommitRequest, CoreNode, NodeLabel, ToolLaunchContext } from "@/types/models";
import { api } from "@/api/client";
import { useSoIGraph, useTraceCommitMutation, useTraceCriticality, useTraceMatrix } from "@/api/queries";
import { getToolManifest } from "@/domain/manifests";
import { PRIMARY_SECTIONS } from "@/domain/schema";
import { downloadText } from "@/domain/sysmlFormat";
import { exportTraceMatrix, traceReadiness } from "@/domain/traceEngine";
import { ToolShell } from "@/components/shell/ToolShell";
import { Badge, Button, Checkbox, ContextMenu, EmptyState, Input, Select, Textarea, useAnchoredMenu } from "@/components/ui/Primitives";
import {
  commitRequest,
  CommitReview,
  compareHid,
  compareStates,
  DataTable,
  errorText,
  fileName,
  formatDate,
  HidLink,
  indexGraph,
  Loading,
  matches,
  plural,
  SearchField,
  Section,
  useAction,
  useCommitReview,
  useModelDock,
  useStagedGuard,
  type Column,
  type ToolProps,
} from "../assets/toolkit";
import { ENTITY_LABELS, entitiesOf, FINDING_CATEGORIES, flagNames, traceFindings, type TraceFinding } from "./findings";
import { assertedType, cellKey, storedCells, TraceMatrix, type RelType, type StagedCells } from "./TraceMatrix";
import { criticalityReport, criticalitySources, traceAnalysis, type CriticalitySource } from "./traceExports";

const manifest = getToolManifest("trace")!;
const TOOL = manifest.toolId;

const MODES = [
  { value: "entry", label: "Trace Entry" },
  { value: "validation", label: "Validation" },
  { value: "criticality", label: "Criticality Review" },
  { value: "entity", label: "New Entity" },
  { value: "export", label: "Export" },
] as const;
type Mode = (typeof MODES)[number]["value"];

const STATUS = {
  NEW_SESSION: ["NEW SESSION", "neutral"],
  PRIOR_TRACE_EXISTS: ["PRIOR TRACE EXISTS", "info"],
  CONTAINS_INVALIDATIONS: ["CONTAINS INVALIDATIONS", "warning"],
} as const;

const NO_CELLS: StagedCells = {};

export function TraceTool(props: ToolProps) {
  if (!props.context.soiHID) return <EmptyState title="Select a System of Interest" />;
  return <Trace key={props.context.soiHID} {...props} />;
}

function Trace({ context, onOpenNode, onOpenTool }: ToolProps) {
  const { soiHID, focusNodeHID, focusNodeLabel } = context;
  const graph = useSoIGraph(soiHID);
  const index = useMemo(() => indexGraph(graph.data?.nodes, graph.data?.relationships), [graph.data]);
  const [mode, setMode] = useState<Mode>(MODES.find((item) => item.value === context.launchMode)?.value ?? "entry");
  const [assetHID, setAssetHID] = useState<string | null>(focusNodeLabel === "Asset" ? (focusNodeHID ?? null) : null);
  const [focus, setFocus] = useState<{ entity: string | null; state: string | null }>({
    entity: ENTITY_LABELS.some((label) => label === focusNodeLabel) ? (focusNodeHID ?? null) : null,
    state: focusNodeLabel === "State" ? (focusNodeHID ?? null) : null,
  });
  const query = useTraceMatrix(soiHID, assetHID);
  const criticality = useTraceCriticality(soiHID);
  const [staged, setStaged] = useState(NO_CELLS);
  const [selected, setSelected] = useState<string | null>(null);
  const [compact, setCompact] = useState(false);
  const [showReadiness, setShowReadiness] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const traceCommit = useTraceCommitMutation();
  const { review, dialog } = useCommitReview();
  const lossMenu = useAnchoredMenu(true);

  const matrix = useMemo(() => {
    if (!query.data) return null;
    const { data } = query;
    return {
      ...data,
      states: [...data.states].sort(compareStates),
      entities: ENTITY_LABELS.flatMap((label) => data.entities.filter((entity) => entity.label === label).sort((a, b) => compareHid(a.hid, b.hid))),
    };
  }, [query.data]);
  const stored = useMemo(() => storedCells(matrix?.cells ?? []), [matrix]);
  const stagedKeys = Object.keys(staged);

  const edits = useMemo(() => (assetHID ? stagedEdits(soiHID, assetHID, staged, stored) : null), [soiHID, assetHID, staged, stored]);
  const blocked = useStagedGuard(edits);
  const readOnly = context.readOnly || blocked;
  const dock = useModelDock({
    slug: "trace",
    context,
    staging: edits !== null,
    selection: [assetHID, selected?.split("/")[0]].filter((hid): hid is string => Boolean(hid)),
  });

  const stage = (key: string, relType: RelType, traceNote?: string | null) =>
    setStaged((current) => {
      const cell = stored.get(key);
      const storedNote = cell?.status === "CURRENT" ? (cell.traceNote || null) : null;
      const note = relType ? (traceNote === undefined ? (current[key]?.traceNote ?? storedNote) : traceNote || null) : null;
      const { [key]: _previous, ...rest } = current;
      return relType === assertedType(cell) && note === storedNote ? rest : { ...rest, [key]: { relType, traceNote: note } };
    });
  const chooseAsset = (hid: string | null) => {
    setAssetHID(hid);
    setSelected(null);
  };

  const assets = useMemo(() => [...index.list("Asset")].sort((a, b) => compareHid(a.hid, b.hid)), [index]);
  const findings = useMemo(() => traceFindings(index), [index]);
  const readiness = matrix && traceReadiness(matrix);
  const buildable = assetHID
    ? index.targets(assetHID, "HAS_LOSS").filter((loss) => ["NOT_BUILT", "INVALIDATED"].includes(String(loss.properties.AttackTreeStatus ?? "NOT_BUILT")))
    : [];
  const launchLoss = () => (buildable.length === 1 ? onOpenTool?.("loss", buildable[0].hid) : lossMenu.triggerProps.onClick());

  const goTo = (finding: TraceFinding) => {
    if (finding.asset) chooseAsset(finding.asset.hid);
    if (ENTITY_LABELS.some((label) => label === finding.node.label)) setFocus({ entity: finding.node.hid, state: null });
    setMode("entry");
  };

  const cleared = stagedKeys.filter((key) => !staged[key].relType).length;
  const replaced = stagedKeys.filter((key) => staged[key].relType && assertedType(stored.get(key))).length;

  let body;
  if (!graph.data) body = <Loading error={graph.error} />;
  else if (mode === "validation")
    body = <ValidationMode findings={findings} staged={edits !== null} readOnly={context.readOnly} onTrace={goTo} onOpenNode={onOpenNode} onOpenTool={onOpenTool} />;
  else if (mode === "criticality")
    body = criticality.data ? <CriticalityMode rows={criticality.data} onOpenNode={onOpenNode} /> : <Loading error={criticality.error} />;
  else if (mode === "entity")
    body = (
      <NewEntityMode
        nodes={[...entitiesOf(index), ...index.list("State")]}
        readOnly={readOnly}
        onOpenNode={onOpenNode}
        onCreate={(label, relType, properties, done) =>
          review(
            { toolId: TOOL, soiHID, createNodes: [{ tempId: "$entity", label, parentId: soiHID, parentRelType: relType, properties }] },
            { title: "Create entity?", onCommitted: done },
          )
        }
      />
    );
  else if (!assetHID)
    body = <AssetPicker assets={assets} onSelect={chooseAsset} onOpenNode={onOpenNode} onOpenManager={() => onOpenTool?.("assets")} />;
  else if (!matrix) body = <Loading error={query.error} />;
  else if (mode === "export")
    body = <ExportMode context={context} matrix={matrix} findings={findings} rows={criticality.data ?? []} staged={edits !== null} />;
  else
    body = (
      <TraceMatrix
        key={assetHID}
        matrix={matrix}
        stored={stored}
        staged={staged}
        readOnly={readOnly}
        compact={compact}
        showReadiness={showReadiness}
        selected={selected}
        focusEntity={focus.entity}
        focusState={focus.state}
        onSelect={setSelected}
        onSet={stage}
        onOpenNode={onOpenNode}
        onOpenState={(hid) => onOpenTool?.("context", hid, "matrix")}
      />
    );

  const entry = mode === "entry" && matrix !== null;
  return (
    <ToolShell
      manifest={manifest}
      context={context}
      modes={[...MODES]}
      mode={mode}
      onModeChange={setMode}
      stagedCount={edits ? stagedKeys.length : 0}
      actions={{
        revert: { onRun: () => setStaged(NO_CELLS), disabled: !edits },
        commit: { onRun: () => setConfirming(true), disabled: !edits },
      }}
      toolbar={
        <>
          <Button
            ref={lossMenu.trigger}
            size="sm"
            disabled={buildable.length === 0}
            title={buildable.length === 0 ? "No Loss needs an Attack Tree build" : undefined}
            onClick={launchLoss}
          >
            Launch Loss Tool
          </Button>
          <ContextMenu
            label="Loss"
            items={buildable.map((loss) => ({ id: loss.hid, label: `${loss.hid} ${loss.name}`, onSelect: () => onOpenTool?.("loss", loss.hid) }))}
            {...lossMenu.menuProps}
          />
        </>
      }
      inspector={
        entry && (
          <Inspector
            asset={matrix.asset}
            selected={selected}
            staged={staged}
            stored={stored}
            index={index}
            sources={criticality.data?.find((row) => row.entity.hid === selected?.split("/")[0])?.sources ?? []}
            readOnly={readOnly}
            onSet={stage}
            onOpenNode={onOpenNode}
          />
        )
      }
      inspectorOpen={inspectorOpen}
      onInspectorOpenChange={setInspectorOpen}
      {...dock}
    >
      <div className="tk-bar">
        <Select
          aria-label="Asset"
          value={assetHID ?? ""}
          disabled={edits !== null}
          title={edits ? "Commit or revert staged changes first" : undefined}
          options={[{ value: "", label: "Select an asset" }, ...assets.map((asset) => ({ value: asset.hid, label: `${asset.hid} ${asset.name}` }))]}
          onChange={(event) => chooseAsset(event.target.value || null)}
        />
        {matrix && <Badge tone={STATUS[matrix.status][1]}>{STATUS[matrix.status][0]}</Badge>}
        {readiness && (
          <span className="tk-inline" aria-label="Loss Tool Readiness">
            <Badge tone="success">{readiness.ready} Ready</Badge>
            <Badge tone="warning">{readiness.partial} Partial</Badge>
            <Badge>{readiness.notTraced} Not Traced</Badge>
          </span>
        )}
        {blocked && <Badge tone="warning">Changes staged elsewhere</Badge>}
        {graph.data && (graph.data.totalNodes ?? 0) > graph.data.nodes.length && (
          <Badge tone="warning">
            {graph.data.nodes.length} of {graph.data.totalNodes} nodes checked
          </Badge>
        )}
        <span className="ui-spacer" />
        {entry && (
          <>
            <Checkbox label="Compact" checked={compact} onChange={setCompact} />
            <Checkbox label="Readiness" checked={showReadiness} onChange={setShowReadiness} />
          </>
        )}
      </div>
      {body}
      <CommitReview
        open={confirming && assetHID !== null}
        title="Commit trace?"
        run={(dryRun) =>
          traceCommit.mutateAsync({
            soiHID,
            assetHID: assetHID!,
            dryRun,
            cells: stagedKeys.map((key) => {
              const [entityHID, stateHID] = key.split("/");
              return { entityHID, stateHID, ...staged[key] };
            }),
          })
        }
        items={stagedKeys.map((key) => {
          const [entity, state] = key.split("/");
          return `${entity} ${staged[key].relType ?? "cleared"} ${assetHID} in ${state}`;
        })}
        warnings={[
          ...(cleared ? [`${plural(cleared, "connector")} cleared. Protection Requirements they support become orphaned.`] : []),
          ...(replaced ? [`${plural(replaced, "connector")} superseded and replaced.`] : []),
        ]}
        onClose={() => setConfirming(false)}
        onCommitted={() => {
          setConfirming(false);
          setStaged(NO_CELLS);
        }}
      />
      {dialog}
    </ToolShell>
  );
}

/** The staged cells as a Core delta, so the workspace can guard and preview them. */
function stagedEdits(soiHID: string, asset: string, staged: StagedCells, stored: ReturnType<typeof storedCells>): CommitRequest | null {
  const cells = Object.entries(staged);
  return commitRequest(
    { toolId: TOOL, soiHID },
    {
      createRelationships: cells.flatMap(([key, { relType, traceNote }]) => {
        const [entity, state] = key.split("/");
        return relType ? [{ sourceId: entity, targetId: asset, type: relType, properties: { TraceStateHID: state, TraceNote: traceNote } }] : [];
      }),
      deleteRelationships: cells.flatMap(([key, { relType }]) => {
        const id = stored.get(key)?.relationshipId;
        return !relType && id ? [{ id }] : [];
      }),
    },
  );
}

/* --------------------------------------------------------------- inspector */

interface InspectorProps {
  asset: CoreNode;
  selected: string | null;
  staged: StagedCells;
  stored: ReturnType<typeof storedCells>;
  index: ReturnType<typeof indexGraph>;
  sources: CoreNode[];
  readOnly: boolean;
  onSet: (key: string, type: RelType, note?: string | null) => void;
  onOpenNode?: (hid: string) => void;
}

function Inspector({ asset, selected, staged, stored, index, sources, readOnly, onSet, onOpenNode }: InspectorProps) {
  const [entityHID, stateHID] = selected?.split("/") ?? [];
  const cell = selected ? stored.get(selected) : undefined;
  const draft = selected ? staged[selected] : undefined;
  const type = draft ? draft.relType : assertedType(cell);
  const stagedKeys = Object.keys(staged);
  return (
    <>
      <Section title="Cell">
        {selected ? (
          <div className="tk-stack">
            <dl className="ui-properties">
              <dt>Entity</dt>
              <dd>
                <HidLink hid={entityHID} onOpen={onOpenNode} /> {index.get(entityHID)?.name}
              </dd>
              <dt>State</dt>
              <dd>
                <HidLink hid={stateHID} onOpen={onOpenNode} /> {index.get(stateHID)?.name}
              </dd>
              {cell && (
                <>
                  <dt>Stored</dt>
                  <dd>{cell.relType}</dd>
                  <dt>TraceStatus</dt>
                  <dd>
                    {cell.status}
                    {cell.acknowledgedInvalidation && ", acknowledged"}
                  </dd>
                  <dt>TraceVersion</dt>
                  <dd>{cell.traceVersion ?? "Null"}</dd>
                  <dt>TraceDate</dt>
                  <dd>{formatDate(cell.traceDate) || "Null"}</dd>
                </>
              )}
            </dl>
            <Select
              label={draft ? "Connector (staged)" : "Connector"}
              value={type ?? ""}
              disabled={readOnly}
              options={[{ value: "", label: "None" }, ...["HOLDS", "TRANSPORTS", "USES"].map((value) => ({ value, label: value }))]}
              onChange={(event) => onSet(selected, (event.target.value || null) as RelType)}
            />
            <Textarea
              label="TraceNote"
              rows={3}
              placeholder="Null"
              disabled={readOnly || !type}
              value={(draft ? draft.traceNote : cell?.status === "CURRENT" ? cell.traceNote : null) ?? ""}
              onChange={(event) => onSet(selected, type, event.target.value || null)}
            />
          </div>
        ) : (
          <EmptyState title="Select a cell" />
        )}
      </Section>
      <Section title="Asset">
        <dl className="ui-properties">
          <dt>HID</dt>
          <dd>
            <HidLink hid={asset.hid} onOpen={onOpenNode} />
          </dd>
          <dt>Name</dt>
          <dd>{asset.name}</dd>
          <dt>Flags</dt>
          <dd>{flagNames(asset).join(", ") || "None"}</dd>
        </dl>
      </Section>
      {entityHID && (
        <Section title="Criticality Sources" count={sources.length}>
          {sources.length === 0 ? (
            <EmptyState title="None" />
          ) : (
            <dl className="ui-properties">
              {sources.map((source) => (
                <div key={source.hid} style={{ display: "contents" }}>
                  <dt>
                    <HidLink hid={source.hid} onOpen={onOpenNode} />
                  </dt>
                  <dd>{flagNames(source).join(", ")}</dd>
                </div>
              ))}
            </dl>
          )}
        </Section>
      )}
      {stagedKeys.length > 0 && (
        <Section title="Staged" count={stagedKeys.length}>
          <ul className="commit-items">
            {stagedKeys.map((key) => (
              <li key={key}>
                <span className="ui-mono">{key.replace("/", " ")}</span> {staged[key].relType ?? "cleared"}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}

interface AssetPickerProps {
  assets: CoreNode[];
  onSelect: (hid: string) => void;
  onOpenNode?: (hid: string) => void;
  onOpenManager: () => void;
}

function AssetPicker({ assets, onSelect, onOpenNode, onOpenManager }: AssetPickerProps) {
  const [search, setSearch] = useState("");
  if (assets.length === 0)
    return (
      <EmptyState
        title="No assets"
        action={
          <Button size="sm" onClick={onOpenManager}>
            Open Asset Manager
          </Button>
        }
      />
    );
  const columns: Column<CoreNode>[] = [
    { id: "hid", header: "HID", sort: (n) => n.hid, cell: (n) => <HidLink hid={n.hid} onOpen={onOpenNode} /> },
    { id: "name", header: "Asset", sort: (n) => n.name, cell: (n) => n.name },
    { id: "flags", header: "Criticality and Assurance", cell: (n) => flagNames(n).join(", ") },
  ];
  return (
    <div className="tk-scroll">
      <Section title="Select an asset" actions={<SearchField label="Search assets" value={search} onChange={setSearch} />}>
        <DataTable
          label="Assets"
          columns={columns}
          rows={assets.filter((asset) => matches(search, asset.hid, asset.name))}
          rowKey={(asset) => asset.hid}
          onSelect={(asset) => onSelect(asset.hid)}
          empty="No matching assets"
        />
      </Section>
    </div>
  );
}

/* -------------------------------------------------------------- validation */

const TONE = { ERROR: "error", WARNING: "warning", INFO: "info" } as const;

interface ValidationModeProps extends Pick<ToolProps, "onOpenNode" | "onOpenTool"> {
  findings: TraceFinding[];
  /** Jumping to another Asset would drop the staged cells. */
  staged: boolean;
  readOnly: boolean;
  onTrace: (finding: TraceFinding) => void;
}

function ValidationMode({ findings, staged, readOnly, onTrace, onOpenNode, onOpenTool }: ValidationModeProps) {
  const acknowledge = useAction(api.trace.acknowledge);
  const action = (finding: TraceFinding) => {
    const { category, node, asset, relationship } = finding;
    const fix = (label: string) => (
      <Button size="sm" variant="ghost" disabled={staged} title={staged ? "Commit or revert staged changes first" : undefined} onClick={() => onTrace(finding)}>
        {label}
      </Button>
    );
    switch (category) {
      case "Invalidated Relationships":
        return (
          <span className="tk-inline tk-nowrap">
            {relationship?.properties.TraceStatus === "INVALIDATED" && (
              <Button size="sm" variant="ghost" disabled={readOnly || acknowledge.isPending} onClick={() => acknowledge.mutate(relationship.id)}>
                Acknowledge
              </Button>
            )}
            {asset && fix("Trace Again")}
          </span>
        );
      case "Superseded Relationships":
      case "Unassigned Entities":
        return fix("Open in Trace Entry");
      case "Loss Trees With No Trace Data":
      case "Loss Trees With Partial Trace Data":
        return (
          <span className="tk-inline tk-nowrap">
            {fix("Fix in Trace Entry")}
            <Button size="sm" variant="ghost" onClick={() => onOpenTool?.("loss", node.hid)}>
              Open in Loss Tool
            </Button>
          </span>
        );
      case "States Not Assigned to Any Environment":
        return (
          <Button size="sm" variant="ghost" onClick={() => onOpenTool?.("context", node.hid, "matrix")}>
            Fix in Context Tool
          </Button>
        );
      case "Criticality Inconsistency":
        return null;
      default:
        return (
          <Button size="sm" variant="ghost" onClick={() => onOpenTool?.("requirements", node.hid)}>
            Open in Requirements Tool
          </Button>
        );
    }
  };
  const columns: Column<TraceFinding>[] = [
    { id: "severity", header: "Severity", cell: (f) => <Badge tone={TONE[f.severity]}>{f.severity}</Badge> },
    { id: "hid", header: "HID", sort: (f) => f.node.hid, cell: (f) => <HidLink hid={f.node.hid} onOpen={onOpenNode} /> },
    { id: "name", header: "Name", sort: (f) => f.node.name, cell: (f) => f.node.name },
    { id: "finding", header: "Finding", sort: (f) => f.message, cell: (f) => f.message },
    { id: "action", header: "", cell: action },
  ];
  return (
    <>
      {acknowledge.error && (
        <div className="tool-error" role="alert">
          {errorText(acknowledge.error)}
        </div>
      )}
      <div className="tk-scroll">
        {FINDING_CATEGORIES.map((category) => {
          const rows = findings.filter((finding) => finding.category === category);
          return (
            <Section key={category} title={category} count={rows.length}>
              {rows.length > 0 && (
                <DataTable label={category} columns={columns} rows={rows} rowKey={(f) => [f.node.hid, f.asset?.hid, f.relationship?.id, f.message].join("/")} empty="None" />
              )}
            </Section>
          );
        })}
      </div>
    </>
  );
}

/* ------------------------------------------------------ criticality review */

function CriticalityMode({ rows, onOpenNode }: { rows: Parameters<typeof criticalitySources>[0]; onOpenNode?: (hid: string) => void }) {
  const [search, setSearch] = useState("");
  const [all, setAll] = useState(false);
  const visible = useMemo(
    () => criticalitySources(rows).filter((row) => (all || row.value || row.sources.length > 0) && matches(search, row.entity.hid, row.entity.name, row.flag)),
    [rows, all, search],
  );
  const columns: Column<CriticalitySource>[] = [
    { id: "hid", header: "HID", sort: (r) => r.entity.hid, cell: (r) => <HidLink hid={r.entity.hid} onOpen={onOpenNode} /> },
    { id: "entity", header: "Entity", sort: (r) => r.entity.name, cell: (r) => r.entity.name },
    { id: "type", header: "Type", sort: (r) => r.entity.label, cell: (r) => r.entity.label },
    { id: "flag", header: "Flag", sort: (r) => r.flag, cell: (r) => <span className="ui-mono">{r.flag}</span> },
    {
      id: "value",
      header: "Value",
      sort: (r) => String(r.value),
      cell: (r) => <Badge tone={r.value === (r.sources.length > 0) ? "neutral" : "error"}>{r.value ? "True" : "False"}</Badge>,
    },
    { id: "level", header: "Level", numeric: true, sort: (r) => Number(r.level ?? -1), cell: (r) => String(r.level ?? "Null") },
    {
      id: "sources",
      header: "Source Assets",
      sort: (r) => r.sources.length,
      cell: (r) => (
        <span className="tk-inline">
          {r.sources.map((asset) => (
            <span key={asset.hid}>
              <HidLink hid={asset.hid} onOpen={onOpenNode} /> {asset.name}
            </span>
          ))}
        </span>
      ),
    },
    { id: "impact", header: "Removal Impact", sort: (r) => r.impact, cell: (r) => r.impact },
  ];
  return (
    <>
      <div className="tk-bar">
        <SearchField label="Search entities" value={search} onChange={setSearch} />
        <Checkbox label="Show unset flags" checked={all} onChange={setAll} />
      </div>
      <DataTable label="Criticality Review" columns={columns} rows={visible} rowKey={(r) => `${r.entity.hid}/${r.flag}`} empty="No criticality set" />
    </>
  );
}

/* -------------------------------------------------------------- new entity */

const CREATABLE = PRIMARY_SECTIONS.filter((section) => ["Interface", "SystemFunction", "Component", "State"].includes(section.label));

interface NewEntityModeProps {
  nodes: CoreNode[];
  readOnly: boolean;
  onOpenNode?: (hid: string) => void;
  onCreate: (label: NodeLabel, relType: string, properties: Record<string, unknown>, done: () => void) => void;
}

function NewEntityMode({ nodes, readOnly, onOpenNode, onCreate }: NewEntityModeProps) {
  const [label, setLabel] = useState<NodeLabel>(CREATABLE[0].label);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const section = CREATABLE.find((item) => item.label === label)!;
  const existing = nodes.filter((node) => node.label === label);
  const duplicate = existing.some((node) => node.name === name.trim());
  const columns: Column<CoreNode>[] = [
    { id: "hid", header: "HID", sort: (n) => n.hid, cell: (n) => <HidLink hid={n.hid} onOpen={onOpenNode} /> },
    { id: "name", header: "Name", sort: (n) => n.name, cell: (n) => n.name },
    { id: "description", header: "Description", cell: (n) => n.shortDescription },
  ];
  return (
    <div className="tk-scroll">
      <Section title="New Entity">
        <form
          className="tk-stack"
          onSubmit={(event) => {
            event.preventDefault();
            onCreate(label, section.relType, { Name: name.trim(), ShortDescription: description || null }, () => {
              setName("");
              setDescription("");
            });
          }}
        >
          <div className="tk-form">
            <Select
              label="Type"
              value={label}
              disabled={readOnly}
              options={CREATABLE.map((item) => ({ value: item.label, label: item.name }))}
              onChange={(event) => setLabel(event.target.value as NodeLabel)}
            />
            <Input label="Name" value={name} disabled={readOnly} hint={duplicate ? "Name already in use" : undefined} onChange={(event) => setName(event.target.value)} />
          </div>
          <Textarea label="ShortDescription" rows={2} value={description} disabled={readOnly} onChange={(event) => setDescription(event.target.value)} />
          <div>
            <Button type="submit" variant="primary" disabled={readOnly || !name.trim()}>
              Create
            </Button>
          </div>
        </form>
      </Section>
      <Section title={section.name} count={existing.length}>
        <DataTable label={section.name} columns={columns} rows={existing} rowKey={(n) => n.hid} empty="None" />
      </Section>
    </div>
  );
}

/* ------------------------------------------------------------------ export */

interface ExportModeProps {
  context: ToolLaunchContext;
  matrix: Parameters<typeof exportTraceMatrix>[0];
  findings: TraceFinding[];
  rows: Parameters<typeof criticalityReport>[1];
  staged: boolean;
}

const MIME = { csv: "text/csv", md: "text/markdown", json: "application/json" } as const;
const FORMAT = { csv: "CSV", md: "Markdown", json: "JSON" } as const;

function ExportMode({ context, matrix, findings, rows, staged }: ExportModeProps) {
  const { soiHID } = context;
  const exports = [
    { id: "matrix", name: "Trace Matrix", formats: ["csv", "md", "json"] as const, build: (format: keyof typeof MIME) => exportTraceMatrix(matrix, format) },
    { id: "analysis", name: "Trace Analysis Report", formats: ["md", "json"] as const, build: (format: keyof typeof MIME) => traceAnalysis(matrix, findings, format as "md" | "json") },
    { id: "criticality", name: "Criticality Source Report", formats: ["csv", "md"] as const, build: (format: keyof typeof MIME) => criticalityReport(soiHID, rows, format as "csv" | "md") },
  ];
  const [preview, setPreview] = useState<{ id: string; format: keyof typeof MIME }>({ id: "matrix", format: "md" });
  const current = exports.find((item) => item.id === preview.id)!;
  const text = useMemo(() => current.build(preview.format), [preview, matrix, findings, rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const scope = preview.id === "criticality" ? soiHID : matrix.asset.hid;
  return (
    <>
      <div className="tk-bar">
        <Select
          aria-label="Report"
          value={preview.id}
          options={exports.map((item) => ({ value: item.id, label: item.name }))}
          onChange={(event) => setPreview({ id: event.target.value, format: "md" })}
        />
        <Select
          aria-label="Format"
          value={preview.format}
          options={current.formats.map((format) => ({ value: format, label: FORMAT[format] }))}
          onChange={(event) => setPreview({ ...preview, format: event.target.value as keyof typeof MIME })}
        />
        <Button size="sm" onClick={() => downloadText(text, fileName(scope, current.id, preview.format), MIME[preview.format])}>
          Download
        </Button>
        {staged && <span className="ui-muted">Staged changes are not included</span>}
      </div>
      <pre className="tk-preview" tabIndex={0} aria-label={current.name}>
        {text}
      </pre>
    </>
  );
}
