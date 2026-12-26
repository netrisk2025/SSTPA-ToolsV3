import { Plus } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useHierarchy } from "@/api/queries";
import { ToolShell } from "@/components/shell/ToolShell";
import { SysMLDiagramCanvas, type DiagramCanvasHandle, type Point, type Viewport } from "@/components/sysml";
import { Badge, Button, Checkbox, ConfirmDialog, EmptyState, Input, Select } from "@/components/ui/Primitives";
import { NODE_SCHEMA, relationshipRule } from "@/domain/schema";
import type { CoreNode, CoreRelationship, NodeLabel } from "@/types/models";
import {
  applyDraft,
  chain,
  completePositions,
  createNode,
  createRel,
  deleteNode,
  deleteRel,
  diagramExports,
  errorText,
  fileName,
  isOwnershipOfStaged,
  isStaged,
  labelLegend,
  labelOfHid,
  Legend,
  linked,
  ListPane,
  manifestFor,
  newTempId,
  NO_SOI,
  NodeHeader,
  NodeRow,
  NodeSelect,
  nodesOf,
  nodeTitle,
  PropertyEditor,
  readLayout,
  RelationSection,
  routeKey,
  Section,
  StageDialog,
  StatusList,
  storedRoutes,
  storedViewport,
  updateNode,
  updateRel,
  usablePositions,
  useAutoLayout,
  useCenterOnce,
  useCommitFlow,
  useFilter,
  useLocalPositions,
  useModelPanel,
  useStaging,
  useToolHost,
  type Draft,
  type Positions,
  type StageStep,
  type ToolProps,
} from "../navigator/toolkit";
import { DEFAULT_FLOW, FlowFields, flowProperties, NATURE_LEGEND, storedFlow } from "./properties";
import {
  CASTABLE,
  controlScene,
  FLOW_TYPES,
  flowLayout,
  flowTypeOf,
  frameOf,
  functionalScene,
  LOOP_TYPES,
  loopPositions,
  mayCast,
  ROLE_OWNERSHIP,
  ROLES,
  rolesOf,
  sizesOf,
  type FlowDisplay,
} from "./scene";

type Mode = "functional" | "stpa";
const MODES: Array<{ value: Mode; label: string }> = [
  { value: "functional", label: "Functional Flow" },
  { value: "stpa", label: "STPA Control Flow" },
];
const REQUIREMENT_KEYS = ["Name", "RStatement", "VMethod", "VStatement", "Orphan", "Barren"];
const EXPOSABLE: NodeLabel[] = ["SystemFunction", "Interface", "Component"];
const NO_POSITIONS: Positions = {};

function NewNode({
  labels,
  onClose,
  onCreate,
}: {
  labels: readonly NodeLabel[];
  onClose: () => void;
  onCreate: (label: NodeLabel, name: string) => boolean;
}) {
  const [label, setLabel] = useState<NodeLabel>(labels[0]);
  const [name, setName] = useState("");
  return (
    <StageDialog title="New Node" open disabled={!name.trim()} onClose={onClose} onStage={() => onCreate(label, name.trim())}>
      <Select
        label="Type"
        options={labels.map((value) => ({ value, label: `${NODE_SCHEMA[value].stereotype} ${NODE_SCHEMA[value].displayName}` }))}
        value={label}
        onChange={(event) => setLabel(event.target.value as NodeLabel)}
      />
      <Input label="Name" value={name} data-autofocus onChange={(event) => setName(event.target.value)} />
    </StageDialog>
  );
}

function NewFlow({
  nodes,
  types,
  existing,
  source: initial,
  onClose,
  onCreate,
}: {
  nodes: CoreNode[];
  types: readonly string[];
  existing: CoreRelationship[];
  source: string;
  onClose: () => void;
  onCreate: (type: string, sourceId: string, targetId: string, properties?: Record<string, unknown>) => boolean;
}) {
  const [source, setSource] = useState(initial);
  const [target, setTarget] = useState("");
  const [value, setValue] = useState(DEFAULT_FLOW);
  const from = nodes.find((node) => node.hid === source);
  const to = nodes.find((node) => node.hid === target);
  const targets = from ? nodes.filter((node) => node.hid !== source && flowTypeOf(from, node, types)) : [];
  const type = from && to && flowTypeOf(from, to, types);
  const duplicate = existing.some((rel) => rel.type === type && rel.sourceHID === source && rel.targetHID === target);
  const characterised = type !== undefined && FLOW_TYPES.includes(type);
  return (
    <StageDialog
      title="New Flow"
      open
      disabled={!type || duplicate}
      onClose={onClose}
      onStage={() => type !== undefined && onCreate(type, source, target, characterised ? storedFlow(value) : undefined)}
    >
      <NodeSelect
        label="Source"
        nodes={nodes.filter((node) => nodes.some((other) => other !== node && flowTypeOf(node, other, types)))}
        value={source}
        onChange={(hid) => {
          setSource(hid);
          setTarget("");
        }}
      />
      <NodeSelect label="Target" nodes={targets} value={target} onChange={setTarget} />
      {type && (
        <div>
          <Badge mono>{type}</Badge>
        </div>
      )}
      {duplicate && <div className="ui-notice ui-tone-warning">Relationship exists</div>}
      {characterised && <FlowFields value={value} onChange={(change) => setValue({ ...value, ...change })} />}
    </StageDialog>
  );
}

function FlowView(props: ToolProps) {
  const { context } = props;
  const soiHID = context.soiHID || NO_SOI;
  const host = useToolHost(props);
  const focusHid = context.focusNodeHID ?? null;
  const focusLabel = context.focusNodeLabel ?? labelOfHid(focusHid);
  const stpaFocus = focusLabel === "ControlStructure" || (ROLES as readonly (NodeLabel | null)[]).includes(focusLabel);
  const [mode, setMode] = useState<Mode>(MODES.find(({ value }) => value === context.launchMode)?.value ?? (stpaFocus ? "stpa" : "functional"));
  /** Chosen container per mode; undefined until the User picks one, "" for the whole SoI. */
  const [chosen, setChosen] = useState<Partial<Record<Mode, string>>>({});
  const containerFocus = focusLabel === "FunctionalFlow" || focusLabel === "ControlStructure";
  const [selected, setSelected] = useState<string | null>(containerFocus ? null : focusHid);
  const [display, setDisplay] = useState<FlowDisplay>({
    connections: true,
    elements: false,
    countermeasures: false,
    feedback: false,
    properties: false,
  });
  const [impactedOnly, setImpactedOnly] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [creating, setCreating] = useState<"container" | "node" | "flow" | null>(null);
  const [removing, setRemoving] = useState<CoreNode | null>(null);
  const canvas = useRef<DiagramCanvasHandle>(null);
  const svg = useRef<SVGSVGElement>(null);
  const viewport = useRef<Viewport | null>(null);

  // Interfaces join Connections owned by other SoIs, so the project graph is needed.
  const query = useHierarchy("full");
  const staging = useStaging({ slug: "flow", context });
  const graph = useMemo(
    () => applyDraft(query.data?.nodes ?? [], query.data?.relationships ?? [], staging.draft, context.user.userName),
    [query.data, staging.draft, context.user.userName],
  );
  const functional = mode === "functional";
  const layoutKey = functional ? "FunctionalFlowJSON" : "ControlStructureJSON";
  const purpose = nodesOf(graph, soiHID, "Purpose")[0];
  const security = nodesOf(graph, soiHID, "Security")[0];
  const containers = nodesOf(graph, soiHID, functional ? "FunctionalFlow" : "ControlStructure");
  const focusContainer = focusHid
    ? containers.find(
        ({ hid }) => hid === focusHid || linked(graph, hid, ["CONTAINS", ...Object.values(ROLE_OWNERSHIP)]).some(({ node }) => node.hid === focusHid),
      )?.hid
    : undefined;
  // One candidate opens directly; several are offered for selection (§6.5.6.3).
  const fallback =
    focusContainer ??
    (containers.length === 1 ? containers[0].hid : functional && (!containers.length || focusLabel === "SystemFunction" || focusLabel === "Interface") ? "" : undefined);
  const containerId = chosen[mode] ?? fallback;
  const container = (containerId && graph.byHid.get(containerId)) || null;
  const choosing = containerId === undefined || (!container && containerId !== "");

  /* ---- scene and layout ---- */
  const scene = useMemo(() => {
    if (choosing || !context.soiHID) return { core: [], rels: [], nodes: [], edges: [] };
    if (functional) return functionalScene(graph, context.soiHID, container, display);
    return container ? controlScene(graph, container, display) : { core: [], rels: [], nodes: [], edges: [] };
  }, [choosing, functional, graph, container, display, context.soiHID]);
  const sizes = useMemo(() => sizesOf(scene.nodes), [scene.nodes]);
  const storedText = container?.properties[layoutKey];
  const document = useMemo(() => readLayout(storedText), [storedText]);
  const stored = useMemo(() => usablePositions(document, sizes, scene.edges), [document, sizes, scene.edges]);
  const sceneKey = [mode, containerId, display.connections, display.elements, display.countermeasures, display.feedback].join("|");
  // The whole-SoI view has no node to hold a layout.
  const local = useLocalPositions(sceneKey);
  const pinned = useMemo<Positions | undefined>(() => {
    if (!container) return local.positions;
    if (stored) return completePositions(stored, sizes);
    return functional ? undefined : loopPositions(graph, scene, sizes);
  }, [container, local.positions, stored, sizes, functional, graph, scene]);
  const edges = useMemo(() => {
    if (!stored) return scene.edges;
    const routes = storedRoutes(document, sizes);
    return scene.edges.map((edge, index) => {
      const { sourceHID, targetHID, type } = scene.rels[index];
      const points = routes.get(routeKey(sourceHID, targetHID, type));
      return points ? { ...edge, points } : edge;
    });
  }, [stored, document, sizes, scene]);
  const layout = useAutoLayout({
    nodes: scene.nodes,
    edges,
    direction: "RIGHT",
    gap: display.properties ? 120 : 60,
    lane: display.properties ? 60 : 0,
    sceneKey,
    pinned,
  });
  useCenterOnce(canvas, containerFocus ? null : focusHid, layout.nodes);
  const frame = useMemo(() => (container ? frameOf(container, layout.nodes) : null), [container, layout.nodes]);
  const regenerated = Boolean(document?.nodes.length) && layout.nodes.length > 0 && !stored;

  const layoutStep = (moved: Positions = NO_POSITIONS): StageStep => {
    if (!container || !layout.nodes.length) return (draft) => draft;
    const positions = {
      ...stored,
      ...Object.fromEntries(layout.nodes.map(({ id, x, y }) => [id, { x, y }])),
      ...moved,
    };
    const routes = new Map(
      layout.edges.flatMap((edge) => (edge.points && !moved[edge.sourceId] && !moved[edge.targetId] ? [[edge.id, edge.points]] : [])),
    );
    const box = frame?.kind === "frame" ? { x: frame.x, y: frame.y, width: frame.spec.width, height: frame.spec.height } : null;
    const next = flowLayout(scene, positions, sizes, routes, storedViewport(svg.current, viewport.current, box));
    return updateNode(container.hid, { [layoutKey]: JSON.stringify(next) }, graph.base.get(container.hid));
  };
  const move = (id: string, point: Point) => {
    if (container) staging.stage(layoutStep({ [id]: point }));
    else local.move(id, point);
  };

  const { actions, modal, error } = useCommitFlow({
    slug: "flow",
    context,
    staging,
    nodes: graph.byHid,
    prepare: (draft: Draft) => layoutStep()(draft),
    onCommitted: ({ createdNodes }) => {
      const hidOf = (id: string) => createdNodes.find(({ tempId }) => tempId === id)?.hid ?? id;
      setSelected((id) => (!id || id.startsWith("~") ? null : hidOf(id)));
      setChosen((current) => Object.fromEntries(Object.entries(current).map(([key, id]) => [key, hidOf(id)])));
    },
  });

  /* ---- selection ---- */
  const flow = selected ? scene.rels.find((rel) => rel.id === selected) : undefined;
  const node = (selected && graph.byHid.get(selected)) || (flow ? undefined : container) || undefined;
  const select = (id: string) => {
    setSelected(id);
    setInspectorOpen(true);
    canvas.current?.centerOn(id);
  };
  const model = useModelPanel({
    slug: "flow",
    context,
    selection: node
      ? [node.hid, ...(node === container ? scene.core.map(({ hid }) => hid) : [])]
      : flow
        ? [flow.sourceHID, flow.targetHID]
        : scene.core.map(({ hid }) => hid),
    canvasStaged: staging.count > 0,
    language: functional ? "SYSML" : "KERML",
    onSelectHid: select,
  });
  const impacted = useMemo(() => {
    if (!display.countermeasures || !impactedOnly) return null;
    const measured = new Set(
      scene.core.filter((item) => linked(graph, item.hid, ["APPLIES_TO_FUNCTION", "APPLIES_TO_INTERFACE", "APPLIES_TO_FEEDBACK"], "in").length).map(({ hid }) => hid),
    );
    const edges = scene.rels.filter((rel) => measured.has(rel.sourceHID) || measured.has(rel.targetHID));
    return {
      nodes: new Set([...measured, ...edges.flatMap((rel) => [rel.sourceHID, rel.targetHID])]),
      edges: new Set(edges.map(({ id }) => id)),
    };
  }, [display.countermeasures, impactedOnly, scene, graph]);

  /* ---- edits ---- */
  const expose = (hid: string): StageStep[] =>
    functional && container ? [createRel({ type: "CONTAINS", sourceId: container.hid, targetId: hid })] : [];
  /** A Function or Interface fills one role, so casting it again replaces the earlier role. */
  const cast = (hid: string, role: string) =>
    staging.stage(
      chain(
        ...linked(graph, hid, "IMPLEMENTS").map(({ rel }) => deleteRel(rel.id)),
        createRel({ type: "IMPLEMENTS", sourceId: hid, targetId: role }),
      ),
    );
  const roles = nodesOf(graph, soiHID, ...CASTABLE);
  const createChild = (label: NodeLabel, name: string) => {
    const tempId = newTempId();
    const role = ROLES.find((item) => item === label);
    const parent = role ? container?.hid : context.soiHID;
    if (!parent) return false;
    const staged = staging.stage(
      chain(
        createNode({
          tempId,
          label,
          parentId: parent,
          parentRelType: role ? ROLE_OWNERSHIP[role] : label === "Interface" ? "HAS_INTERFACE" : "HAS_FUNCTION",
          properties: { Name: name },
        }),
        ...(role ? [] : expose(tempId)),
      ),
    );
    if (staged) setSelected(tempId);
    return staged;
  };

  /* ---- inspector ---- */
  const section = node && { subject: node, graph, staging, onSelect: select };
  const newCountermeasure = { owner: security ? { hid: security.hid, type: "HAS_COUNTERMEASURE" } : null };
  const flows = (hid: string, direction: "out" | "in") =>
    linked(graph, hid, [...FLOW_TYPES, ...LOOP_TYPES], direction).map(({ rel, node: far }) => (
      <li key={rel.id} className="nv-item">
        <button type="button" onClick={() => setSelected(rel.id)}>
          <span className="ui-mono nv-hid">{isStaged(far.hid) ? "staged" : far.hid}</span>
          <span className="nv-name">{far.name}</span>
          <span className="nv-item-note ui-mono">{rel.type}</span>
        </button>
      </li>
    ));
  const membership = node && container ? linked(graph, container.hid, "CONTAINS").find((item) => item.node.hid === node.hid)?.rel : undefined;
  const owned = node && node.soiHID === context.soiHID;
  const nodeInspector = node && section && (
    <>
      <NodeHeader node={node} soiHID={context.soiHID} host={host} />
      <PropertyEditor
        node={node}
        graph={graph}
        staging={staging}
        soiHID={context.soiHID}
        keys={node.label === "Requirement" ? REQUIREMENT_KEYS : ["Name"]}
      />
      {node.label === "FunctionalFlow" &&
        [...EXPOSABLE, "Connection" as const].map((label) => (
          <RelationSection key={label} {...section} title={NODE_SCHEMA[label].displayName} type="CONTAINS" label={label} />
        ))}
      {(node.label === "SystemFunction" || node.label === "Interface" || (ROLES as readonly NodeLabel[]).includes(node.label)) && (
        <Section
          title="Flows"
          actions={
            staging.canEdit &&
            owned && (
              <Button size="sm" variant="ghost" icon={Plus} onClick={() => setCreating("flow")}>
                Flow
              </Button>
            )
          }
        >
          <ul className="nv-list" aria-label="Outgoing">
            {flows(node.hid, "out")}
          </ul>
          <div className="nv-group">Incoming</div>
          <ul className="nv-list" aria-label="Incoming">
            {flows(node.hid, "in")}
          </ul>
        </Section>
      )}
      {node.label === "Interface" && (
        <RelationSection {...section} title="Connections" type="PARTICIPATES_IN" label="Connection" />
      )}
      {(node.label === "SystemFunction" || node.label === "Interface") && owned && (
        <>
          <Section title="STPA Role">
            <ul className="nv-list">
              {linked(graph, node.hid, "IMPLEMENTS").map(({ rel, node: role }) => (
                <NodeRow
                  key={rel.id}
                  node={role}
                  detail={<span className="nv-item-note ui-mono">{NODE_SCHEMA[role.label].stereotype}</span>}
                  onSelect={() => select(role.hid)}
                  onRemove={staging.canEdit ? () => staging.stage(deleteRel(rel.id)) : undefined}
                />
              ))}
            </ul>
            {staging.canEdit && roles.some((role) => mayCast(node, role)) && (
              <NodeSelect
                placeholder="Cast as"
                nodes={roles.filter((role) => mayCast(node, role) && !linked(graph, node.hid, "IMPLEMENTS").some((item) => item.node === role))}
                value=""
                onChange={(role) => role && cast(node.hid, role)}
              />
            )}
          </Section>
          <RelationSection {...section} title="Requirements" type="HAS_REQUIREMENT" label="Requirement" create={{}} />
          <RelationSection
            {...section}
            title="Countermeasures"
            type={node.label === "Interface" ? "APPLIES_TO_INTERFACE" : "APPLIES_TO_FUNCTION"}
            label="Countermeasure"
            direction="in"
            create={newCountermeasure}
          />
        </>
      )}
      {CASTABLE.includes(node.label) && (
        <Section title="Implements">
          <ul className="nv-list">
            {linked(graph, node.hid, "IMPLEMENTS", "in").map(({ rel, node: implementer }) => (
              <NodeRow
                key={rel.id}
                node={implementer}
                onSelect={() => select(implementer.hid)}
                onRemove={staging.canEdit ? () => staging.stage(deleteRel(rel.id)) : undefined}
              />
            ))}
          </ul>
          {staging.canEdit && (
            <NodeSelect
              placeholder={node.label === "ProcessModel" ? "Cast Function" : "Cast Function or Interface"}
              nodes={nodesOf(graph, soiHID, "SystemFunction", "Interface").filter(
                (item) => mayCast(item, node) && !linked(graph, item.hid, "IMPLEMENTS").some((link) => link.node.hid === node.hid),
              )}
              value=""
              onChange={(hid) => hid && cast(hid, node.hid)}
            />
          )}
        </Section>
      )}
      {node.label === "ControlAction" && <RelationSection {...section} title="Hazards" type="CAUSES" label="Hazard" />}
      {node.label === "Feedback" && (
        <RelationSection
          {...section}
          title="Countermeasures"
          type="APPLIES_TO_FEEDBACK"
          label="Countermeasure"
          direction="in"
          create={newCountermeasure}
        />
      )}
      {node.label === "Countermeasure" && (
        <RelationSection {...section} title="Requirements" type="HAS_REQUIREMENT" label="Requirement" create={{}} />
      )}
      {staging.canEdit && owned && (
        <div className="nv-actions">
          {functional && container && node !== container && EXPOSABLE.includes(node.label) && (
            <Button
              size="sm"
              disabled={membership !== undefined && isOwnershipOfStaged(membership)}
              onClick={() => staging.stage(membership ? deleteRel(membership.id) : expose(node.hid)[0])}
            >
              {membership ? "Remove from view" : "Add to view"}
            </Button>
          )}
          <Button size="sm" variant="danger" onClick={() => setRemoving(node)}>
            Delete
          </Button>
        </div>
      )}
    </>
  );
  const flowStereotype = flow && relationshipRule(flow.type, flow.sourceLabel, flow.targetLabel)?.stereotype;
  const flowInspector = flow && (
    <>
      <header className="nv-node">
        <span className="ui-mono nv-stereotype">{flowStereotype || flow.type}</span>
        {flowStereotype && <h2>{flow.type}</h2>}
      </header>
      {FLOW_TYPES.includes(flow.type) && (
        <div className="nv-fields">
          <FlowFields
            value={flowProperties(flow)}
            disabled={!staging.canEdit || graph.byHid.get(flow.sourceHID)?.soiHID !== context.soiHID}
            onChange={(change) => staging.stage(updateRel(flow.id, storedFlow(change), graph.baseRels.get(flow.id)))}
          />
        </div>
      )}
      <Section title="Ends">
        <ul className="nv-list">
          {[flow.sourceHID, flow.targetHID].flatMap((hid) => graph.byHid.get(hid) ?? []).map((end) => (
            <NodeRow key={end.hid} node={end} onSelect={() => select(end.hid)} />
          ))}
        </ul>
      </Section>
      {staging.canEdit && !isOwnershipOfStaged(flow) && (
        <div className="nv-actions">
          <Button
            size="sm"
            variant="danger"
            onClick={() => {
              if (staging.stage(deleteRel(flow.id))) setSelected(null);
            }}
          >
            Delete Relationship
          </Button>
        </div>
      )}
    </>
  );
  const inspector = flowInspector || nodeInspector || <EmptyState title="No selection" />;

  /* ---- list ---- */
  const palette = functional
    ? nodesOf(graph, soiHID, "SystemFunction", "Interface")
    : container
      ? [...rolesOf(graph, container), ...nodesOf(graph, soiHID, "SystemFunction", "Interface")]
      : [];
  const { matches, input } = useFilter(palette, (item) => `${item.hid} ${item.name}`);
  const drawn = new Set(scene.core.map(({ hid }) => hid));
  const flowEnds = functional
    ? [...nodesOf(graph, soiHID, "SystemFunction", "Interface"), ...nodesOf(graph, "", "Connection")]
    : container
      ? rolesOf(graph, container)
      : [];
  const containerName = functional ? "Functional Flow" : "Control Structure";
  const toggle = (key: keyof FlowDisplay, label: string) => (
    <Checkbox label={label} checked={display[key]} onChange={(checked) => setDisplay({ ...display, [key]: checked })} />
  );
  const openContainer = (hid: string) => {
    setChosen({ ...chosen, [mode]: hid });
    setSelected(null);
  };

  return (
    <ToolShell
      manifest={manifestFor("flow")}
      context={context}
      modes={MODES}
      mode={mode}
      onModeChange={(next) => {
        setMode(next);
        setSelected(null);
      }}
      toolbar={
        <>
          <Button size="sm" icon={Plus} disabled={!staging.canEdit || !purpose} title={staging.locked ?? undefined} onClick={() => setCreating("container")}>
            {containerName}
          </Button>
          <Button
            size="sm"
            icon={Plus}
            disabled={!staging.canEdit || !context.soiHID || choosing || (!functional && !container)}
            title={staging.locked ?? undefined}
            onClick={() => setCreating("node")}
          >
            Node
          </Button>
          <Button size="sm" icon={Plus} disabled={!staging.canEdit || flowEnds.length < 2} title={staging.locked ?? undefined} onClick={() => setCreating("flow")}>
            Flow
          </Button>
        </>
      }
      actions={{ ...actions, exports: diagramExports(svg, fileName("Flow", mode, container?.name ?? context.soiHID), layout.nodes.length > 0) }}
      stagedCount={staging.count}
      error={error ?? layout.error ?? (query.error ? errorText(query.error) : null)}
      status={
        <div className="nv-status">
          <Select
            label={containerName}
            value={container?.hid ?? ""}
            options={[
              ...(functional ? [{ value: "", label: "All Functions and Interfaces" }] : [{ value: "", label: "Select" }]),
              ...containers.map((item) => ({ value: item.hid, label: nodeTitle(item) })),
            ]}
            onChange={(event) => openContainer(event.target.value)}
          />
          {functional && (
            <>
              {toggle("connections", "Connections")}
              {toggle("elements", "Elements")}
              {toggle("feedback", "Feedback")}
              {toggle("properties", "Flow properties")}
            </>
          )}
          {toggle("countermeasures", "Countermeasures")}
          {display.countermeasures && <Checkbox label="Impacted flows" checked={impactedOnly} onChange={setImpactedOnly} />}
          {(container ? stored : Object.keys(local.positions ?? {}).length > 0) && (
            <Button
              size="sm"
              disabled={container !== null && !staging.canEdit}
              onClick={() =>
                container ? staging.stage(updateNode(container.hid, { [layoutKey]: null }, graph.base.get(container.hid))) : local.reset()
              }
            >
              Re-layout
            </Button>
          )}
          <StatusList blockers={[]} warnings={regenerated ? ["Layout regenerated"] : []} />
        </div>
      }
      inspector={inspector}
      inspectorOpen={inspectorOpen}
      onInspectorOpenChange={setInspectorOpen}
      {...model}
    >
      <div className="nv-split">
        <ListPane title={choosing ? containerName : functional ? "Functions / Interfaces" : "Roles / Implementers"} filter={choosing ? undefined : input}>
          <ul className="nv-list">
            {(choosing ? containers : matches).map((item) => (
              <NodeRow
                key={item.hid}
                node={item}
                selected={item.hid === selected}
                onSelect={() => (choosing ? openContainer(item.hid) : select(item.hid))}
                detail={!choosing && !drawn.has(item.hid) ? <Badge outline>not in view</Badge> : undefined}
              />
            ))}
          </ul>
        </ListPane>
        <div className="nv-stage">
          <SysMLDiagramCanvas
            nodes={frame ? [frame, ...layout.nodes] : layout.nodes}
            edges={layout.edges}
            sceneKey={layout.sceneKey}
            label={`${containerName} diagram`}
            selectedId={selected}
            onSelect={(target) => setSelected(target.type === "canvas" ? null : target.id)}
            onNodeOpen={select}
            onNodeMove={container && !staging.canEdit ? undefined : move}
            onViewportChange={(next) => {
              viewport.current = next;
            }}
            highlightedNodeIds={impacted?.nodes}
            highlightedEdgeIds={impacted?.edges}
            handleRef={canvas}
            svgRef={svg}
            showMinimap
            empty={
              <EmptyState
                title={
                  !context.soiHID
                    ? "Select a System of Interest"
                    : query.isPending || layout.busy
                      ? "Loading"
                      : choosing
                        ? containers.length
                          ? `Select a ${containerName}`
                          : `No ${containerName}`
                        : "Empty view"
                }
              />
            }
          >
            {layout.nodes.length > 0 && <Legend items={[...labelLegend(scene.core), ...(functional ? NATURE_LEGEND : [])]} />}
          </SysMLDiagramCanvas>
        </div>
      </div>
      {modal}
      {creating === "container" && purpose && (
        <NewNode
          labels={[functional ? "FunctionalFlow" : "ControlStructure"]}
          onClose={() => setCreating(null)}
          onCreate={(label, name) => {
            const tempId = newTempId();
            const staged = staging.stage(
              createNode({
                tempId,
                label,
                parentId: purpose.hid,
                parentRelType: functional ? "HAS_FUNCTIONAL_FLOW" : "HAS_CONTROL_STRUCTURE",
                properties: { Name: name },
              }),
            );
            if (staged) openContainer(tempId);
            return staged;
          }}
        />
      )}
      {creating === "node" && (
        <NewNode labels={functional ? ["SystemFunction", "Interface"] : ROLES} onClose={() => setCreating(null)} onCreate={createChild} />
      )}
      {creating === "flow" && (
        <NewFlow
          nodes={flowEnds}
          types={functional ? FLOW_TYPES : LOOP_TYPES}
          existing={graph.relationships}
          source={node && flowEnds.some(({ hid }) => hid === node.hid) ? node.hid : ""}
          onClose={() => setCreating(null)}
          onCreate={(type, sourceId, targetId, properties) => {
            // Ends the view does not expose yet join it with their flow.
            const joining = functional
              ? [sourceId, targetId].filter((hid) => !drawn.has(hid) && graph.byHid.get(hid)?.label !== "Connection").flatMap(expose)
              : [];
            return staging.stage(chain(...joining, createRel({ type, sourceId, targetId, properties })));
          }}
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
          if (removing && staging.stage(deleteNode(removing.hid))) {
            setSelected(null);
            if (removing.hid === containerId) setChosen({ ...chosen, [mode]: undefined });
          }
          setRemoving(null);
        }}
      />
    </ToolShell>
  );
}

export function FlowTool(props: ToolProps) {
  const { soiHID, focusNodeHID, launchMode } = props.context;
  return <FlowView key={[soiHID, focusNodeHID, launchMode].join("|")} {...props} />;
}
export default FlowTool;
