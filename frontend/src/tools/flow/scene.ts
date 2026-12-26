import { measureDiagramNode, type DiagramNode, type Point, type Size } from "@/components/sysml";
import { relationshipRule } from "@/domain/schema";
import type { CoreNode, CoreRelationship, NodeLabel } from "@/types/models";
import {
  boundsOf,
  cardNode,
  frameTitle,
  linked,
  nodesOf,
  relationshipEdge,
  type ModelGraph,
  type Positions,
  type SceneEdge,
  type StoredLayout,
} from "../navigator/toolkit";
import { flowLabel, natureStyle } from "./properties";

export const FLOW_TYPES = ["FLOWS_TO_FUNCTION", "FLOWS_TO_INTERFACE", "CONNECTS", "PARTICIPATES_IN"];
export const LOOP_TYPES = ["GENERATES", "COMMANDS", "PRODUCES", "INFORMS", "TUNES"];
export const ROLES = ["ControlAlgorithm", "ControlAction", "ControlledProcess", "Feedback", "ProcessModel"] as const satisfies readonly NodeLabel[];
export const CASTABLE: readonly NodeLabel[] = ["ControlAlgorithm", "ControlledProcess", "ProcessModel"];
/** ControlStructure ownership of each role. */
export const ROLE_OWNERSHIP: Record<(typeof ROLES)[number], string> = {
  ControlAlgorithm: "HAS_CONTROL_ALGORITHM",
  ControlAction: "HAS_CONTROL_ACTION",
  ControlledProcess: "HAS_CONTROLLED_PROCESS",
  Feedback: "HAS_FEEDBACK",
  ProcessModel: "HAS_PROCESS_MODEL",
};

/** The one relationship type a flow between two nodes can have. */
export function flowTypeOf(source: CoreNode, target: CoreNode, types: readonly string[]) {
  return types.find((type) => relationshipRule(type, source.label, target.label, source.soiHID !== target.soiHID));
}

/** §6.5.6.13: an Interface cannot be a ProcessModel. */
export const mayCast = (node: CoreNode, role: CoreNode) =>
  node.soiHID === role.soiHID && Boolean(relationshipRule("IMPLEMENTS", node.label, role.label));

export interface FlowDisplay {
  connections: boolean;
  elements: boolean;
  countermeasures: boolean;
  feedback: boolean;
  properties: boolean;
}

export interface FlowScene {
  core: CoreNode[];
  rels: CoreRelationship[];
  nodes: DiagramNode[];
  edges: SceneEdge[];
}

function assemble(graph: ModelGraph, shown: Map<string, CoreNode>, types: string[], showProperties: boolean): FlowScene {
  const rels = graph.relationships.filter((rel) => types.includes(rel.type) && shown.has(rel.sourceHID) && shown.has(rel.targetHID));
  return {
    core: [...shown.values()],
    rels,
    nodes: [...shown.values()].map((node) => cardNode(node, { maxWidth: 220 })),
    edges: rels.map((rel) =>
      relationshipEdge(
        rel,
        FLOW_TYPES.includes(rel.type) ? { ...natureStyle(rel), label: showProperties ? flowLabel(rel) || undefined : undefined } : {},
      ),
    ),
  };
}

const collect = (nodes: CoreNode[]) => new Map(nodes.map((node) => [node.hid, node]));
const APPLIES = ["APPLIES_TO_FUNCTION", "APPLIES_TO_INTERFACE", "APPLIES_TO_FEEDBACK"];

function addCountermeasures(graph: ModelGraph, shown: Map<string, CoreNode>) {
  for (const hid of [...shown.keys()]) for (const { node } of linked(graph, hid, APPLIES, "in")) shown.set(node.hid, node);
}

/** Members a FunctionalFlow exposes, or every Function and Interface of the SoI. */
export function functionalScene(graph: ModelGraph, soi: string, flow: CoreNode | null, display: FlowDisplay): FlowScene {
  const exposed = flow ? linked(graph, flow.hid, "CONTAINS").map(({ node }) => node) : nodesOf(graph, soi, "SystemFunction", "Interface", "Component");
  const shown = collect(exposed.filter((node) => node.label === "SystemFunction" || node.label === "Interface"));
  const members = [...shown.keys()];
  if (display.connections) for (const hid of members) for (const { node } of linked(graph, hid, "PARTICIPATES_IN")) shown.set(node.hid, node);
  if (display.elements) for (const node of exposed) if (node.label === "Component") shown.set(node.hid, node);
  if (display.feedback)
    for (const hid of members)
      for (const { node: role } of linked(graph, hid, "IMPLEMENTS")) {
        const loop =
          role.label === "ControlledProcess"
            ? linked(graph, role.hid, "PRODUCES")
            : role.label === "ProcessModel"
              ? linked(graph, role.hid, "INFORMS", "in")
              : [];
        if (loop.length) shown.set(role.hid, role);
        for (const { node } of loop) shown.set(node.hid, node);
      }
  if (display.countermeasures) addCountermeasures(graph, shown);
  return assemble(
    graph,
    shown,
    [
      ...FLOW_TYPES,
      ...(display.elements ? ["ALLOCATED_TO"] : []),
      ...(display.feedback ? ["IMPLEMENTS", "PRODUCES", "INFORMS"] : []),
      ...(display.countermeasures ? APPLIES : []),
    ],
    display.properties,
  );
}

export function rolesOf(graph: ModelGraph, structure: CoreNode) {
  return linked(graph, structure.hid, Object.values(ROLE_OWNERSHIP)).map(({ node }) => node);
}

export function controlScene(graph: ModelGraph, structure: CoreNode, display: FlowDisplay): FlowScene {
  const roles = rolesOf(graph, structure);
  const shown = collect(roles);
  for (const role of roles) {
    for (const { node } of linked(graph, role.hid, "IMPLEMENTS", "in")) shown.set(node.hid, node);
    for (const { node } of linked(graph, role.hid, "CAUSES")) shown.set(node.hid, node);
  }
  if (display.countermeasures) addCountermeasures(graph, shown);
  return assemble(graph, shown, [...LOOP_TYPES, "IMPLEMENTS", "CAUSES", ...(display.countermeasures ? APPLIES : [])], false);
}

export const sizesOf = (nodes: DiagramNode[]): Map<string, Size> =>
  new Map(
    nodes.map((node) => {
      const { width, height } = measureDiagramNode(node);
      return [node.id, { width, height }];
    }),
  );

/**
 * The control loop drawn as a loop: the controller above, its action down the
 * left, the process below, feedback up the right. Implementers, Hazards and
 * Countermeasures stand outside the role they relate to.
 */
export function loopPositions(graph: ModelGraph, scene: FlowScene, sizes: Map<string, Size>): Positions {
  type Cell = [column: number, row: number];
  const cells = new Map<string, CoreNode[]>();
  const put = ([column, row]: Cell, node: CoreNode) => {
    const key = `${column},${row}`;
    cells.set(key, [...(cells.get(key) ?? []), node]);
  };
  const HOME: Partial<Record<NodeLabel, Cell>> = {
    ControlAlgorithm: [1, 0],
    ProcessModel: [2, 0],
    ControlAction: [1, 1],
    Feedback: [2, 1],
    ControlledProcess: [1, 2],
  };
  const OUTSIDE: Partial<Record<NodeLabel, Cell>> = {
    ControlAlgorithm: [0, 0],
    ProcessModel: [3, 0],
    ControlAction: [0, 1],
    Feedback: [3, 1],
    ControlledProcess: [0, 2],
  };
  for (const node of scene.core) {
    const home = HOME[node.label];
    if (home) {
      put(home, node);
      continue;
    }
    const near = [...(graph.out.get(node.hid) ?? []), ...(graph.in.get(node.hid) ?? [])]
      .flatMap((rel) => [rel.sourceLabel, rel.targetLabel])
      .find((label) => OUTSIDE[label]);
    put((near && OUTSIDE[near]) ?? [3, 2], node);
  }
  const size = (node: CoreNode) => sizes.get(node.hid) ?? { width: 0, height: 0 };
  const inCell = (column: number, row: number) => cells.get(`${column},${row}`) ?? [];
  const range = (count: number) => Array.from({ length: count }, (_, index) => index);
  const stack = (nodes: CoreNode[]) => nodes.reduce((sum, node) => sum + size(node).height + 28, -28);
  // Actions and Feedback have connectors above and below, so several step sideways as they go down.
  const stepped = (column: number, row: number) => row === 1 && (column === 1 || column === 2);
  const widthOf = (column: number, row: number) => {
    const extents = inCell(column, row).map((node) => size(node).width);
    return stepped(column, row) ? extents.reduce((sum, width) => sum + width + 28, -28) : Math.max(0, ...extents);
  };
  const widths = range(4).map((column) => Math.max(0, ...range(3).map((row) => widthOf(column, row))));
  const heights = range(3).map((row) => Math.max(0, ...range(4).map((column) => stack(inCell(column, row)))));
  const offsets = (extents: number[], gap: number) =>
    extents.map((_, index) => extents.slice(0, index).reduce((sum, extent) => sum + (extent ? extent + gap : 0), 0));
  const xs = offsets(widths, 150);
  const ys = offsets(heights, 100);
  const positions: Positions = {};
  for (const [key, nodes] of cells) {
    const [column, row] = key.split(",").map(Number);
    const steps = stepped(column, row);
    let x = xs[column] + (widths[column] - widthOf(column, row)) / 2;
    let y = ys[row] + (heights[row] - stack(nodes)) / 2;
    for (const node of nodes) {
      const { width, height } = size(node);
      positions[node.hid] = { x: steps ? x : xs[column] + (widths[column] - width) / 2, y };
      x += width + 28;
      y += height + 28;
    }
  }
  return positions;
}

/** Frame around the placed members: `«view»` or KerML package. */
export function frameOf(container: CoreNode, nodes: DiagramNode[]): DiagramNode | null {
  const box = boundsOf(nodes);
  if (!box) return null;
  const view = container.label === "FunctionalFlow";
  const stereotype = view ? "«view»" : "package";
  const name = frameTitle(container);
  const titleWidth = Math.ceil((stereotype.length + 1 + name.length) * 8.2 + 40);
  const width = Math.max(box.width + 80, titleWidth);
  const height = box.height + 116;
  return {
    id: container.hid,
    kind: "frame",
    x: box.x - 40,
    y: box.y - 76,
    draggable: false,
    ariaLabel: `${container.label} ${container.name}`,
    spec: { width, height, stereotype, name, variant: view ? "view" : "package" },
  };
}

/** `FunctionalFlowJSON` / `ControlStructureJSON` document. */
export function flowLayout(
  scene: FlowScene,
  positions: Positions,
  sizes: Map<string, Size>,
  routes: Map<string, Point[]>,
  viewport: StoredLayout["viewport"],
): StoredLayout {
  return {
    schemaVersion: "7.0",
    layoutTimestamp: new Date().toISOString(),
    viewport,
    nodes: scene.core.flatMap((node) => {
      const point = positions[node.hid];
      return point ? [{ hid: node.hid, label: node.name, x: Math.round(point.x), y: Math.round(point.y), ...sizes.get(node.hid) }] : [];
    }),
    edges: scene.rels.map((rel) => ({ sourceId: rel.sourceHID, targetId: rel.targetHID, type: rel.type, points: routes.get(rel.id) })),
  };
}
