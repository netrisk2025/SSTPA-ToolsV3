import { Plus } from "lucide-react";
import { Fragment, useMemo, useRef, useState } from "react";
import { useHierarchy } from "@/api/queries";
import { ToolShell } from "@/components/shell/ToolShell";
import { SysMLDiagramCanvas, type DiagramCanvasHandle, type Point } from "@/components/sysml";
import { Badge, Button, Checkbox, ConfirmDialog, EmptyState, Input, Select } from "@/components/ui/Primitives";
import type { CoreNode } from "@/types/models";
import {
  applyDraft,
  chain,
  createNode,
  createRel,
  deleteNode,
  deleteRel,
  diagramExports,
  errorText,
  fileName,
  isStaged,
  labelLegend,
  labelOfHid,
  Legend,
  linked,
  ListPane,
  manifestFor,
  newTempId,
  NodeHeader,
  NodeRow,
  NodeSelect,
  nodesOf,
  nodeTitle,
  PropertyEditor,
  RelationSection,
  Section,
  StageDialog,
  StatusList,
  updateRel,
  useAutoLayout,
  useCommitFlow,
  useFilter,
  useLocalPositions,
  useModelPanel,
  useStaging,
  useToolHost,
  type ModelGraph,
  type Staging,
  type ToolProps,
} from "../navigator/toolkit";
import { DIRECTIONALITY, FlowFields, flowProperties, NATURE_LEGEND, storedFlow } from "../flow/properties";
import {
  connectionScene,
  filterValues,
  groupByTier,
  matchesFilter,
  NO_FILTER,
  ownerOf,
  participantsOf,
  type ConnectionDisplay,
  type ConnectionFilter,
} from "./scene";

type Mode = "selection" | "filtering" | "display";
const MODES: Array<{ value: Mode; label: string }> = [
  { value: "selection", label: "Selection" },
  { value: "filtering", label: "Filtering" },
  { value: "display", label: "Display" },
];
/** Editable on a Connection; criticality and assurance are inherited by the backend. */
const OWN_KEYS = [
  "Connection_Description",
  "ConnectionType",
  "OSILayer",
  "Protocol",
  "Directionality",
  "TimingClass",
  "SecurityClass",
  "PayloadDescription",
];
const INHERITED_KEYS = [
  "SafetyCritical",
  "MissionCritical",
  "FlightCritical",
  "SecurityCritical",
  "Confidentiality",
  "Availability",
  "Authenticity",
  "NonRepudiation",
  "Certifiable",
  "Privacy",
  "Trustworthy",
];
const CONNECTION_KEYS = ["Name", ...OWN_KEYS, ...INHERITED_KEYS];
const REQUIREMENT_KEYS = ["Name", "RStatement", "VMethod", "VStatement", "Orphan", "Barren"];
const OSI_LAYERS = [{ value: "", label: "Null" }, ...[1, 2, 3, 4, 5, 6, 7].map((layer) => ({ value: String(layer), label: String(layer) }))];

const searchText = (node: CoreNode) =>
  [node.hid, node.name, ...["ConnectionType", "Protocol", "SecurityClass"].map((key) => node.properties[key] ?? "")].join(" ");

function NewConnection({
  graph,
  owner: initial,
  staging,
  onClose,
  onCreated,
}: {
  graph: ModelGraph;
  owner: string;
  staging: Staging;
  onClose: () => void;
  onCreated: (hid: string) => void;
}) {
  const [name, setName] = useState("");
  const [owner, setOwner] = useState(initial);
  const [type, setType] = useState("");
  const [layer, setLayer] = useState("");
  const [directionality, setDirectionality] = useState("Unidirectional");
  const [ends, setEnds] = useState<string[]>([]);
  const interfaces = nodesOf(graph, "", "Interface");
  const { matches, input } = useFilter(interfaces, (node) => `${node.hid} ${node.name}`);
  return (
    <StageDialog
      title="New Connection"
      open
      disabled={!name.trim() || !owner || ends.length < 2}
      onClose={onClose}
      onStage={() => {
        const tempId = newTempId();
        const staged = staging.stage(
          chain(
            createNode({
              tempId,
              label: "Connection",
              parentId: owner,
              parentRelType: "HAS_CONNECTION",
              properties: {
                Name: name.trim(),
                ConnectionType: type.trim() || null,
                OSILayer: layer ? Number(layer) : null,
                Directionality: directionality,
              },
            }),
            ...ends.map((hid) =>
              createRel({ type: "PARTICIPATES_IN", sourceId: hid, targetId: tempId, properties: { FlowDirectionality: directionality } }),
            ),
          ),
        );
        if (staged) onCreated(tempId);
        return staged;
      }}
    >
      <Input label="Name" value={name} data-autofocus onChange={(event) => setName(event.target.value)} />
      <NodeSelect label="Owning System" nodes={nodesOf(graph, "", "System")} value={owner} onChange={setOwner} />
      <Input label="ConnectionType" value={type} onChange={(event) => setType(event.target.value)} />
      <Select label="OSILayer" options={OSI_LAYERS} value={layer} onChange={(event) => setLayer(event.target.value)} />
      <Select label="Directionality" options={DIRECTIONALITY} value={directionality} onChange={(event) => setDirectionality(event.target.value)} />
      <Section title="Participating Interfaces" count={ends.length}>
        {input}
        <div className="nv-checks">
          {matches.map((node) => (
            <Checkbox
              key={node.hid}
              label={nodeTitle(node)}
              checked={ends.includes(node.hid)}
              onChange={(checked) => setEnds(checked ? [...ends, node.hid] : ends.filter((hid) => hid !== node.hid))}
            />
          ))}
        </div>
      </Section>
    </StageDialog>
  );
}

function NewInterface({
  systems,
  connection,
  staging,
  onClose,
}: {
  systems: CoreNode[];
  connection: CoreNode;
  staging: Staging;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [system, setSystem] = useState("");
  return (
    <StageDialog
      title={`New Interface on ${nodeTitle(connection)}`}
      open
      disabled={!name.trim() || !system}
      onClose={onClose}
      onStage={() => {
        const tempId = newTempId();
        return staging.stage(
          chain(
            createNode({ tempId, label: "Interface", parentId: system, parentRelType: "HAS_INTERFACE", properties: { Name: name.trim() } }),
            createRel({ type: "PARTICIPATES_IN", sourceId: tempId, targetId: connection.hid }),
          ),
        );
      }}
    >
      <Input label="Name" value={name} data-autofocus onChange={(event) => setName(event.target.value)} />
      <NodeSelect label="System" nodes={systems} value={system} onChange={setSystem} />
    </StageDialog>
  );
}

/**
 * A HID encodes its SoI, so a Connection moves by being recreated under the
 * new System with the same properties and participants.
 */
function Reassign({
  graph,
  connection,
  staging,
  onClose,
  onMoved,
}: {
  graph: ModelGraph;
  connection: CoreNode;
  staging: Staging;
  onClose: () => void;
  onMoved: (hid: string) => void;
}) {
  const [system, setSystem] = useState("");
  const owner = ownerOf(graph, connection);
  const participants = participantsOf(graph, connection);
  const lost = [
    ...linked(graph, connection.hid, "HAS_REQUIREMENT").map(({ node }) => node),
    ...linked(graph, connection.hid, "CONTAINS", "in").map(({ node }) => node),
  ];
  return (
    <StageDialog
      title={`Reassign ${nodeTitle(connection)}`}
      open
      disabled={!system}
      onClose={onClose}
      onStage={() => {
        if (isStaged(connection.hid))
          return staging.stage((draft) => ({
            ...draft,
            createNodes: draft.createNodes?.map((node) => (node.tempId === connection.hid ? { ...node, parentId: system } : node)),
          }));
        const tempId = newTempId();
        const properties: Record<string, unknown> = {
          ...Object.fromEntries(OWN_KEYS.map((key) => [key, connection.properties[key] ?? null])),
          Name: connection.properties.Name ?? connection.name,
          ShortDescription: connection.properties.ShortDescription ?? connection.shortDescription,
          LongDescription: connection.properties.LongDescription ?? connection.longDescription,
        };
        const staged = staging.stage(
          chain(
            createNode({ tempId, label: "Connection", parentId: system, parentRelType: "HAS_CONNECTION", properties }),
            ...participants.map(({ rel, node }) =>
              createRel({ type: "PARTICIPATES_IN", sourceId: node.hid, targetId: tempId, properties: storedFlow(flowProperties(rel)) }),
            ),
            deleteNode(connection.hid),
          ),
        );
        if (staged) onMoved(tempId);
        return staged;
      }}
    >
      <NodeSelect
        label="Owning System"
        nodes={nodesOf(graph, "", "System").filter((node) => node.hid !== owner?.hid)}
        value={system}
        onChange={setSystem}
      />
      {!isStaged(connection.hid) && (
        <div className="ui-notice ui-tone-warning">
          <strong>{connection.hid} is replaced by a new HID in the selected System.</strong>
          {lost.length > 0 && (
            <>
              <p>These stay in {connection.soiHID} and lose the Connection:</p>
              <ul>
                {lost.map((node) => (
                  <li key={node.hid}>{nodeTitle(node)}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </StageDialog>
  );
}

const NO_NODES: CoreNode[] = [];

function ConnectionView(props: ToolProps) {
  const { context } = props;
  const host = useToolHost(props);
  const focusHid = context.focusNodeHID ?? null;
  const focusLabel = context.focusNodeLabel ?? labelOfHid(focusHid);
  const focused = focusLabel === "Connection" || focusLabel === "Interface";
  const [mode, setMode] = useState<Mode>(MODES.find(({ value }) => value === context.launchMode)?.value ?? (focused ? "display" : "selection"));
  /** Connections chosen for Display; null until chosen, then every Connection. */
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const [selected, setSelected] = useState<string | null>(focused ? focusHid : null);
  const [filter, setFilter] = useState<ConnectionFilter>(NO_FILTER);
  const [display, setDisplay] = useState<ConnectionDisplay>({ attributes: true, ownership: false, properties: false });
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [creating, setCreating] = useState<"connection" | "interface" | "reassign" | null>(null);
  const [removing, setRemoving] = useState<CoreNode | null>(null);
  const canvas = useRef<DiagramCanvasHandle>(null);
  const svg = useRef<SVGSVGElement>(null);

  const query = useHierarchy("full");
  const staging = useStaging({ slug: "connection", context });
  const graph = useMemo(
    () => applyDraft(query.data?.nodes ?? [], query.data?.relationships ?? [], staging.draft, context.user.userName),
    [query.data, staging.draft, context.user.userName],
  );
  const connections = useMemo(() => nodesOf(graph, "", "Connection"), [graph]);
  const launched = useMemo(() => {
    if (focusLabel === "Connection" && focusHid) return new Set([focusHid]);
    if (focusLabel === "Interface" && focusHid) return new Set(linked(graph, focusHid, "PARTICIPATES_IN").map(({ node }) => node.hid));
    return null;
  }, [graph, focusHid, focusLabel]);
  const chosen = picked ?? launched;

  const blockers = useMemo(() => {
    const before = new Map<string, number>();
    for (const rel of graph.baseRels.values())
      if (rel.type === "PARTICIPATES_IN") before.set(rel.targetHID, (before.get(rel.targetHID) ?? 0) + 1);
    return connections
      .filter((node) => participantsOf(graph, node).length < 2 && (isStaged(node.hid) || (before.get(node.hid) ?? 0) >= 2))
      .map((node) => `${nodeTitle(node)}: at least 2 Interfaces required`);
  }, [graph, connections]);
  const { actions, modal, error } = useCommitFlow({
    slug: "connection",
    context,
    staging,
    nodes: graph.byHid,
    blockers,
    onCommitted: ({ createdNodes }) => {
      const hidOf = (id: string) => createdNodes.find(({ tempId }) => tempId === id)?.hid ?? id;
      setSelected((id) => (!id || id.startsWith("~") ? null : hidOf(id)));
      setPicked((current) => current && new Set([...current].map(hidOf)));
    },
  });

  /* ---- scene ---- */
  const shown = useMemo(() => {
    if (mode === "filtering") return connections.filter((node) => matchesFilter(node, filter));
    if (mode === "display") return chosen?.size ? connections.filter((node) => chosen.has(node.hid)) : connections;
    return NO_NODES;
  }, [mode, connections, filter, chosen]);
  const scene = useMemo(() => connectionScene(graph, shown, display), [graph, shown, display]);
  const sceneKey = [mode, mode === "filtering" ? Object.values(filter) : [...(chosen ?? [])], display.ownership].join("|");
  const local = useLocalPositions(sceneKey);
  const layout = useAutoLayout({
    nodes: scene.nodes,
    edges: scene.blocks,
    direction: "RIGHT",
    gap: display.properties ? 140 : 80,
    sceneKey,
    pinned: local.positions,
  });
  const nodes = useMemo(() => scene.withPorts(layout.nodes), [scene, layout.nodes]);

  /** A boundary cannot be grabbed itself, so dragging one of its ports moves the System. */
  const move = (id: string, point: Point) => {
    const port = nodes.find((item) => item.id === id);
    const system = graph.byHid.get(id)?.label === "Interface" ? nodes.find((item) => item.id === graph.byHid.get(id)?.soiHID) : undefined;
    if (port && system) local.move(system.id, { x: system.x + point.x - port.x, y: system.y + point.y - port.y });
    else local.move(id, point);
  };

  /* ---- selection ---- */
  const participation = selected ? graph.relationships.find((rel) => rel.id === selected && rel.type === "PARTICIPATES_IN") : undefined;
  const node = selected ? graph.byHid.get(selected) : undefined;
  const select = (id: string) => {
    setSelected(id);
    setInspectorOpen(true);
    canvas.current?.centerOn(id);
  };
  const show = (hids: string[], next: string | null = hids[0] ?? null) => {
    setPicked(new Set(hids));
    setSelected(next);
    setMode("display");
  };
  const connection = node?.label === "Connection" ? node : undefined;
  const model = useModelPanel({
    slug: "connection",
    context,
    soiHID: (connection ?? node)?.soiHID || undefined,
    selection: node ? [node.hid] : participation ? [participation.targetHID] : shown.map(({ hid }) => hid),
    canvasStaged: staging.count > 0,
    onSelectHid: select,
  });

  const { matches, input } = useFilter(mode === "filtering" ? shown : connections, searchText);
  const groups = groupByTier(graph, matches);
  const everyPicked = matches.length > 0 && matches.every((item) => picked?.has(item.hid));
  const togglePick = (hids: string[], checked: boolean) => {
    const next = new Set(picked);
    for (const hid of hids) if (checked) next.add(hid);
      else next.delete(hid);
    setPicked(next.size ? next : null);
  };

  /* ---- inspector ---- */
  const section = node && { subject: node, graph, staging, onSelect: select };
  const owner = connection && ownerOf(graph, connection);
  const nodeInspector = node && section && (
    <>
      <NodeHeader node={node} soiHID={node.soiHID} host={host} />
      {node.label !== "System" && (
        <PropertyEditor
          node={node}
          graph={graph}
          staging={staging}
          keys={connection ? CONNECTION_KEYS : node.label === "Requirement" ? REQUIREMENT_KEYS : ["Name"]}
        />
      )}
      {connection && (
        <>
          <Section
            title="Owning System"
            actions={
              staging.canEdit && (
                <Button size="sm" variant="ghost" onClick={() => setCreating("reassign")}>
                  Reassign
                </Button>
              )
            }
          >
            <ul className="nv-list">{owner && <NodeRow node={owner} onSelect={() => select(owner.hid)} />}</ul>
          </Section>
          <RelationSection {...section} title="Interfaces" type="PARTICIPATES_IN" label="Interface" direction="in" />
          {staging.canEdit && (
            <Button size="sm" icon={Plus} onClick={() => setCreating("interface")}>
              Interface
            </Button>
          )}
          <Section title="Participation">
            <ul className="nv-list">
              {participantsOf(graph, connection).map(({ rel, node: end }) => (
                <li key={rel.id} className="nv-item">
                  <button type="button" onClick={() => setSelected(rel.id)}>
                    <span className="ui-mono nv-hid">{isStaged(end.hid) ? "staged" : end.hid}</span>
                    <span className="nv-item-note">
                      {flowProperties(rel).RelationshipNature} · {flowProperties(rel).FlowDirectionality}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Section>
          <RelationSection {...section} title="Requirements" type="HAS_REQUIREMENT" label="Requirement" create={{}} />
          {staging.canEdit && (
            <div className="nv-actions">
              <Button size="sm" variant="danger" onClick={() => setRemoving(connection)}>
                Delete
              </Button>
            </div>
          )}
        </>
      )}
      {node.label === "Interface" && (
        <RelationSection {...section} title="Connections" type="PARTICIPATES_IN" label="Connection" />
      )}
      {node.label === "System" && (
        <Section title="Connections">
          <ul className="nv-list">
            {linked(graph, node.hid, "HAS_CONNECTION").map(({ node: item }) => (
              <NodeRow key={item.hid} node={item} onSelect={() => select(item.hid)} />
            ))}
          </ul>
        </Section>
      )}
    </>
  );
  const participationInspector = participation && (
    <>
      <header className="nv-node">
        <span className="ui-mono nv-stereotype">«end»</span>
        <h2>PARTICIPATES_IN</h2>
      </header>
      <div className="nv-fields">
        <FlowFields
          value={flowProperties(participation)}
          disabled={!staging.canEdit}
          onChange={(change) => staging.stage(updateRel(participation.id, storedFlow(change), graph.baseRels.get(participation.id)))}
        />
      </div>
      <Section title="Ends">
        <ul className="nv-list">
          {[participation.sourceHID, participation.targetHID].flatMap((hid) => graph.byHid.get(hid) ?? []).map((end) => (
            <NodeRow key={end.hid} node={end} onSelect={() => select(end.hid)} />
          ))}
        </ul>
      </Section>
      {staging.canEdit && (
        <div className="nv-actions">
          <Button
            size="sm"
            variant="danger"
            onClick={() => {
              if (staging.stage(deleteRel(participation.id))) setSelected(participation.targetHID);
            }}
          >
            Remove participation
          </Button>
        </div>
      )}
    </>
  );
  const inspector = participationInspector || nodeInspector || <EmptyState title="No selection" />;

  /* ---- views ---- */
  const table = (
    <div className="nv-page">
      {groups.length ? (
        <table className="ui-table">
          <thead>
            <tr>
              <th>
                <Checkbox
                  label=""
                  aria-label="Select all"
                  checked={everyPicked}
                  indeterminate={!everyPicked && Boolean(picked?.size)}
                  onChange={(checked) => togglePick(matches.map(({ hid }) => hid), checked)}
                />
              </th>
              <th>HID</th>
              <th>Name</th>
              <th>ConnectionType</th>
              <th className="ui-numeric">OSILayer</th>
              <th>Protocol</th>
              <th>Directionality</th>
              <th>SecurityClass</th>
              <th className="ui-numeric">Interfaces</th>
            </tr>
          </thead>
          <tbody>
            {groups.map(({ tier, systems }) =>
              systems.map(({ system, connections: owned }) => (
                <Fragment key={`${tier}|${system?.hid}`}>
                  <tr>
                    <th colSpan={9} scope="colgroup">
                      Tier {tier} · {system ? nodeTitle(system) : "No owning System"}
                    </th>
                  </tr>
                  {owned.map((item) => (
                    <tr key={item.hid} aria-selected={Boolean(picked?.has(item.hid))} onDoubleClick={() => show([item.hid])}>
                      <td>
                        <Checkbox
                          label=""
                          aria-label={`Select ${nodeTitle(item)}`}
                          checked={Boolean(picked?.has(item.hid))}
                          onChange={(checked) => togglePick([item.hid], checked)}
                        />
                      </td>
                      <td className="ui-mono">{isStaged(item.hid) ? "staged" : item.hid}</td>
                      <td>
                        <Button size="sm" variant="ghost" onClick={() => show([item.hid])}>
                          {item.name}
                        </Button>
                      </td>
                      <td>{String(item.properties.ConnectionType ?? "")}</td>
                      <td className="ui-numeric">{String(item.properties.OSILayer ?? "")}</td>
                      <td>{String(item.properties.Protocol ?? "")}</td>
                      <td>{String(item.properties.Directionality ?? "")}</td>
                      <td>{String(item.properties.SecurityClass ?? "")}</td>
                      <td className="ui-numeric">{participantsOf(graph, item).length}</td>
                    </tr>
                  ))}
                </Fragment>
              )),
            )}
          </tbody>
        </table>
      ) : (
        <EmptyState title={query.isPending ? "Loading" : connections.length ? "No matches" : "No Connections"} />
      )}
    </div>
  );
  const criterion = (key: keyof ConnectionFilter, label: string) => (
    <Select
      label={label}
      value={filter[key]}
      options={[{ value: "", label: "All" }, ...filterValues(connections, key).map((value) => ({ value, label: value }))]}
      onChange={(event) => setFilter({ ...filter, [key]: event.target.value })}
    />
  );
  const toggle = (key: keyof ConnectionDisplay, label: string) => (
    <Checkbox label={label} checked={display[key]} onChange={(checked) => setDisplay({ ...display, [key]: checked })} />
  );

  return (
    <ToolShell
      manifest={manifestFor("connection")}
      context={context}
      modes={MODES}
      mode={mode}
      onModeChange={setMode}
      toolbar={
        <Button size="sm" icon={Plus} disabled={!staging.canEdit} title={staging.locked ?? undefined} onClick={() => setCreating("connection")}>
          Connection
        </Button>
      }
      actions={{
        ...actions,
        exports: diagramExports(svg, fileName("Connections", chosen?.size === 1 ? [...chosen][0] : ""), mode !== "selection" && nodes.length > 0),
      }}
      stagedCount={staging.count}
      error={error ?? layout.error ?? (query.error ? errorText(query.error) : null)}
      status={
        <div className="nv-status">
          {mode === "selection" && (
            <>
              {input}
              <Button size="sm" disabled={!picked?.size} onClick={() => show([...(picked ?? [])], null)}>
                Display selected
              </Button>
              {picked?.size ? <Badge tone="accent">{picked.size} selected</Badge> : null}
            </>
          )}
          {mode === "filtering" && (
            <>
              {criterion("tier", "Tier")}
              {criterion("layer", "OSILayer")}
              {criterion("directionality", "Directionality")}
              {criterion("security", "SecurityClass")}
              {criterion("type", "ConnectionType")}
              <Badge>
                {shown.length}/{connections.length}
              </Badge>
              <Button size="sm" variant="ghost" disabled={Object.values(filter).every((value) => !value)} onClick={() => setFilter(NO_FILTER)}>
                Reset
              </Button>
            </>
          )}
          {mode !== "selection" && (
            <>
              {toggle("attributes", "Attributes")}
              {toggle("ownership", "Ownership")}
              {toggle("properties", "Flow properties")}
              {local.positions && Object.keys(local.positions).length > 0 && (
                <Button size="sm" onClick={local.reset}>
                  Re-layout
                </Button>
              )}
            </>
          )}
          {mode === "display" && Boolean(chosen?.size) && (
            <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>
              Show all
            </Button>
          )}
          <StatusList blockers={blockers} />
        </div>
      }
      inspector={mode === "selection" ? undefined : inspector}
      inspectorOpen={inspectorOpen}
      onInspectorOpenChange={setInspectorOpen}
      {...model}
    >
      {mode === "selection" ? (
        table
      ) : (
        <div className="nv-split">
          <ListPane title="Connections" filter={input}>
            {groups.map(({ tier, systems }) =>
              systems.map(({ system, connections: owned }) => (
                <Fragment key={`${tier}|${system?.hid}`}>
                  <div className="nv-group">
                    Tier {tier} · {system ? nodeTitle(system) : "No owning System"}
                  </div>
                  <ul className="nv-list">
                    {owned.map((item) => (
                      <NodeRow
                        key={item.hid}
                        node={item}
                        selected={item.hid === selected}
                        onSelect={() => (shown.includes(item) ? select(item.hid) : show([...(chosen ?? []), item.hid], item.hid))}
                        detail={mode === "display" && !shown.includes(item) ? <Badge outline>not in view</Badge> : undefined}
                      />
                    ))}
                  </ul>
                </Fragment>
              )),
            )}
          </ListPane>
          <div className="nv-stage">
            <SysMLDiagramCanvas
              nodes={nodes}
              edges={layout.nodes.length ? scene.edges : []}
              sceneKey={layout.sceneKey}
              label="Connection diagram"
              selectedId={selected}
              onSelect={(target) => setSelected(target.type === "canvas" ? null : target.id)}
              onNodeOpen={select}
              onNodeMove={move}
              handleRef={canvas}
              svgRef={svg}
              showMinimap
              empty={<EmptyState title={query.isPending || layout.busy ? "Loading" : "No Connections"} />}
            >
              {nodes.length > 0 && <Legend items={[...labelLegend(scene.core), ...NATURE_LEGEND]} />}
            </SysMLDiagramCanvas>
          </div>
        </div>
      )}
      {modal}
      {creating === "connection" && (
        <NewConnection
          graph={graph}
          owner={context.soiHID}
          staging={staging}
          onClose={() => setCreating(null)}
          onCreated={(hid) => show([...(chosen ?? []), hid], hid)}
        />
      )}
      {creating === "interface" && connection && (
        <NewInterface systems={nodesOf(graph, "", "System")} connection={connection} staging={staging} onClose={() => setCreating(null)} />
      )}
      {creating === "reassign" && connection && (
        <Reassign
          graph={graph}
          connection={connection}
          staging={staging}
          onClose={() => setCreating(null)}
          onMoved={(hid) => show([...[...(chosen ?? [])].filter((item) => item !== connection.hid), hid], hid)}
        />
      )}
      <ConfirmDialog
        open={removing !== null}
        danger
        title={`Delete ${removing ? nodeTitle(removing) : ""}?`}
        confirmLabel="Stage deletion"
        message={
          removing && (
            <ul className="nv-list ui-mono">
              {[...(graph.in.get(removing.hid) ?? []), ...(graph.out.get(removing.hid) ?? [])].map((rel) => (
                <li key={rel.id}>{`${rel.sourceHID} ${rel.type} ${rel.targetHID}`}</li>
              ))}
            </ul>
          )
        }
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing && staging.stage(deleteNode(removing.hid))) setSelected(null);
          setRemoving(null);
        }}
      />
    </ToolShell>
  );
}

export function ConnectionTool(props: ToolProps) {
  const { soiHID, focusNodeHID, launchMode } = props.context;
  return <ConnectionView key={[soiHID, focusNodeHID, launchMode].join("|")} {...props} />;
}
export default ConnectionTool;
