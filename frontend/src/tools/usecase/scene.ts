import { measureDiagramNode, type DiagramNode, type NodeBadge, type Point, type Rect, type Size } from "@/components/sysml";
import type { CoreNode } from "@/types/models";
import {
  boundsOf,
  cardNode,
  frameTitle,
  isStaged,
  linked,
  readLayout,
  relationshipEdge,
  usablePositions,
  type ModelGraph,
  type Positions,
  type SceneEdge,
  type StoredLayout,
} from "../navigator/toolkit";
import { actorNodeId, completeness, membersOf, type Members } from "./model";

const PORT = 16;
const PAD = 40;
const TITLE = 36;
const ROW = 32;
const COLUMN = 110;
const FRAME = "boundary";

export interface UseCaseDisplay {
  requirements: boolean;
  markers: boolean;
}

function markers(graph: ModelGraph, useCase: CoreNode): NodeBadge[] {
  const status = useCase.properties.ValidationStatus;
  const open = completeness(graph, useCase).filter(({ severity }) => severity !== "pass").length;
  return [
    ...(open ? [{ label: "Incomplete", tone: "warning" as const }] : []),
    ...(status === "Invalid" ? [{ label: "Invalid", tone: "error" as const }] : []),
    ...(status === "Warning" ? [{ label: "Warning", tone: "warning" as const }] : []),
  ];
}

const sizeOf = (node: DiagramNode): Size => {
  const { width, height } = measureDiagramNode(node);
  return { width, height };
};
const stackHeight = (nodes: DiagramNode[], gap: number) =>
  nodes.reduce((sum, node) => sum + sizeOf(node).height, 0) + gap * Math.max(0, nodes.length - 1);
const widest = (nodes: DiagramNode[]) => Math.max(0, ...nodes.map((node) => sizeOf(node).width));

interface Parts {
  main: DiagramNode;
  above: DiagramNode[];
  below: DiagramNode[];
  functions: DiagramNode[];
  /** Requirements of Functions, then those only Interfaces bear. */
  requirements: DiagramNode[];
  interfaceRequirements: DiagramNode[];
  ports: DiagramNode[];
  actors: DiagramNode[];
}

function partsOf(graph: ModelGraph, useCase: CoreNode, members: Members, display: UseCaseDisplay): Parts {
  const oval = (node: CoreNode) => cardNode(node, { maxWidth: 240, badges: display.markers ? markers(graph, node) : undefined });
  const unique = (nodes: CoreNode[], seen: Set<string>) => nodes.filter(({ hid }) => !seen.has(hid) && seen.add(hid));
  const seen = new Set([useCase.hid]);
  const allocated = new Set(members.functions.flatMap(({ hid }) => linked(graph, hid, "HAS_REQUIREMENT").map(({ node }) => node.hid)));
  const statements = (ofFunctions: boolean) =>
    display.requirements ? members.requirements.filter(({ hid }) => allocated.has(hid) === ofFunctions).map((node) => cardNode(node, { doc: true })) : [];
  return {
    main: oval(useCase),
    above: unique(members.above, seen).map(oval),
    below: unique(members.below, seen).map(oval),
    functions: members.functions.map((node) => cardNode(node)),
    requirements: statements(true),
    interfaceRequirements: statements(false),
    ports: members.interfaces.map((node) => port(cardNode(node, { maxWidth: 200 }), "left")),
    actors: members.actors.map((actor) => ({
      id: actorNodeId(actor.ActorID),
      kind: "actor" as const,
      x: 0,
      y: 0,
      ariaLabel: `Actor ${actor.ActorName}`,
      spec: { name: actor.ActorName, stereotype: actor.ActorType === "Human" ? undefined : `«${actor.ActorType}»` },
    })),
  };
}

function port(node: DiagramNode, portSide: "left" | "right"): DiagramNode {
  return node.kind === "sysml" ? { ...node, spec: { ...node.spec, portSquare: true, portSide } } : node;
}

/**
 * Actors left of the boundary, Interfaces on it, then the Use Cases, Functions
 * and Requirements in columns: every association runs left to right.
 */
function defaultPositions({ main, above, below, functions, requirements, interfaceRequirements, ports, actors }: Parts): Positions {
  const at: Positions = {};
  const column = (nodes: DiagramNode[], x: number, gap: number, width?: number) => {
    let y = -stackHeight(nodes, gap) / 2;
    for (const node of nodes) {
      const size = sizeOf(node);
      at[node.id] = { x: width === undefined ? x : x + (width - size.width) / 2, y };
      y += size.height + gap;
    }
  };
  column(ports, 0, 56);
  const actorWidth = widest(actors);
  column(actors, -actorWidth - 120, ROW, actorWidth);

  const mainSize = sizeOf(main);
  const rowWidth = (nodes: DiagramNode[]) => nodes.reduce((sum, node) => sum + sizeOf(node).width + 30, -30);
  const width = Math.max(mainSize.width, rowWidth(above), rowWidth(below));
  const left = (ports.length ? widest(ports) : PORT) + COLUMN;
  at[main.id] = { x: left + (width - mainSize.width) / 2, y: -mainSize.height / 2 };
  const row = (nodes: DiagramNode[], place: (height: number) => number) => {
    let x = left + (width - rowWidth(nodes)) / 2;
    for (const node of nodes) {
      const size = sizeOf(node);
      at[node.id] = { x, y: place(size.height) };
      x += size.width + 30;
    }
  };
  row(above, (height) => -mainSize.height / 2 - 80 - height);
  row(below, () => mainSize.height / 2 + 80);

  const functionLeft = left + width + COLUMN + 30;
  column(functions, functionLeft, ROW);
  column(requirements, functionLeft + widest(functions) + COLUMN, 24);

  // Below everything, so their connectors do not run behind the Use Case.
  const inner = [main, ...above, ...below, ...functions, ...requirements, ...ports];
  const bottom = Math.max(...inner.map((node) => at[node.id].y + sizeOf(node).height)) + 60;
  let x = PORT + 60;
  for (const node of interfaceRequirements) {
    at[node.id] = { x, y: bottom };
    x += sizeOf(node).width + 30;
  }
  return at;
}

export interface UseCaseScene {
  nodes: DiagramNode[];
  edges: SceneEdge[];
  positions: Positions;
  sizes: Map<string, Size>;
  boundary: Rect;
  /** Stored positions could not be used as they were. */
  regenerated: boolean;
  members: Members;
}

/** Stored or dragged positions where they exist; defaults for the rest. */
export function useCaseScene(graph: ModelGraph, useCase: CoreNode, soi: CoreNode, display: UseCaseDisplay): UseCaseScene {
  const members = membersOf(graph, useCase);
  const parts = partsOf(graph, useCase, members, display);
  const inner = [parts.main, ...parts.above, ...parts.below, ...parts.functions, ...parts.requirements, ...parts.interfaceRequirements];
  const all = [...inner, ...parts.ports, ...parts.actors];
  const stored = storedPositions(useCase);
  const sizes = new Map(all.map((node) => [node.id, sizeOf(node)]));
  const defaults = defaultPositions(parts);

  const innerSizes = new Map(inner.map((node) => [node.id, sizeOf(node)]));
  const associations = [...members.functions, ...members.above, ...members.below].map(({ hid }) => ({
    id: hid,
    sourceId: useCase.hid,
    targetId: hid,
    kind: "connection" as const,
  }));
  const usable =
    stored[useCase.hid] !== undefined &&
    usablePositions(readLayout(useCase.properties.UseCaseDiagramJSON), innerSizes, associations) !== null;
  const origin = usable ? { x: stored[useCase.hid].x - defaults[useCase.hid].x, y: stored[useCase.hid].y - defaults[useCase.hid].y } : { x: 0, y: 0 };
  // Newcomers take their default place relative to the Use Case, below anything already there.
  const taken: Rect[] = usable ? all.flatMap((node) => (stored[node.id] ? [{ ...stored[node.id], ...sizes.get(node.id)! }] : [])) : [];
  const at = (node: DiagramNode): Point => {
    if (usable && stored[node.id]) return stored[node.id];
    const point = { x: defaults[node.id].x + origin.x, y: defaults[node.id].y + origin.y };
    const size = sizes.get(node.id)!;
    for (let clash = overlap(point, size, taken); clash; clash = overlap(point, size, taken)) point.y = clash.y + clash.height + 24;
    taken.push({ ...point, ...size });
    return point;
  };

  const inside = inner.map((node) => ({ ...node, ...at(node) }));
  const box = boundsOf(inside)!;
  const ports = parts.ports.map((node) => ({ node, point: at(node), size: sizes.get(node.id)! }));
  const labels = Math.max(0, ...ports.map(({ size }) => size.width));
  const title = frameTitle(soi);
  // The boundary is where the ports were left, but never cuts through its contents.
  const left = Math.min(box.x - PAD - labels, ...(usable ? [] : ports.map(({ point }) => point.x + PORT / 2)));
  const right = Math.max(
    left + Math.ceil(title.length * 8.2 + 32),
    box.x + box.width + PAD + (ports.some(({ point }) => point.x > box.x + box.width / 2) ? labels : 0),
  );
  const top = Math.min(box.y, ...ports.map(({ point }) => point.y)) - PAD - TITLE;
  const bottom = Math.max(box.y + box.height, ...ports.map(({ point, size }) => point.y + size.height)) + PAD;
  const boundary = { x: left, y: top, width: right - left, height: bottom - top };

  const straddling = ports.map(({ node, point, size }) => {
    const side = point.x > box.x + box.width / 2 ? "right" : "left";
    return { ...port(node, side), x: side === "left" ? left - PORT / 2 : right + PORT / 2 - size.width, y: point.y };
  });
  const outside = parts.actors.map((node) => {
    const point = at(node);
    const { width } = sizes.get(node.id)!;
    const x = point.x + width / 2 < left + boundary.width / 2 ? Math.min(point.x, left - 60 - width) : Math.max(point.x, right + 60);
    return { ...node, x, y: point.y };
  });

  const shown = new Set(all.map((node) => node.id));
  const drawn = ["INCLUDES", "INVOLVES", "EXTENDS", "INCLUDES_UC", ...(display.requirements ? ["HAS_REQUIREMENT"] : [])];
  const edges: SceneEdge[] = [
    ...members.actors.flatMap((actor) =>
      actor.InterfaceHIDs.filter((hid) => shown.has(hid)).map((hid) => ({
        id: `${actorNodeId(actor.ActorID)}|${hid}`,
        sourceId: actorNodeId(actor.ActorID),
        targetId: hid,
        kind: "connection" as const,
        ariaLabel: `${actor.ActorName} to ${hid}`,
      })),
    ),
    ...graph.relationships
      .filter(
        (rel) =>
          drawn.includes(rel.type) &&
          shown.has(rel.sourceHID) &&
          shown.has(rel.targetHID) &&
          (rel.type === "HAS_REQUIREMENT" || rel.sourceHID === useCase.hid || rel.targetHID === useCase.hid),
      )
      .map((rel) => {
        if (rel.type === "INVOLVES") return relationshipEdge(rel, { kind: "connection", stereotype: undefined });
        if (rel.type === "EXTENDS") {
          const point = typeof rel.properties.ExtensionPoint === "string" ? rel.properties.ExtensionPoint.trim() : "";
          return relationshipEdge(rel, point ? { label: point } : {});
        }
        return relationshipEdge(rel);
      }),
  ];
  const placed = [...inside, ...straddling, ...outside];
  const known = Object.keys(stored);
  return {
    nodes: [
      {
        id: FRAME,
        kind: "frame",
        ...boundary,
        draggable: false,
        ariaLabel: `System boundary ${soi.name}`,
        spec: { width: boundary.width, height: boundary.height, name: title, variant: "boundary" },
      },
      ...placed,
    ],
    edges,
    positions: Object.fromEntries(placed.map(({ id, x, y }) => [id, { x: Math.round(x), y: Math.round(y) }])),
    sizes,
    boundary,
    regenerated:
      known.length > 0 &&
      (!usable ||
        all.some((node) => !stored[node.id] && !node.id.startsWith("REQ_") && !isStaged(node.id)) ||
        known.some((id) => !id.startsWith("actor:") && !graph.byHid.has(id))),
    members,
  };
}

function overlap(point: Point, size: Size, taken: Rect[]) {
  return taken.find(
    (rect) =>
      point.x < rect.x + rect.width && rect.x < point.x + size.width && point.y < rect.y + rect.height && rect.y < point.y + size.height,
  );
}

function storedPositions(useCase: CoreNode): Positions {
  const layout = readLayout(useCase.properties.UseCaseDiagramJSON);
  const actors = Array.isArray(layout?.actors) ? (layout.actors as Array<{ actorId: string; x: number; y: number }>) : [];
  return {
    ...Object.fromEntries((layout?.nodes ?? []).map(({ hid, x, y }) => [hid, { x, y }])),
    ...Object.fromEntries(actors.map(({ actorId, x, y }) => [actorNodeId(actorId), { x, y }])),
  };
}

/** `UseCaseDiagramJSON` document for the current picture. */
export function useCaseLayout(
  graph: ModelGraph,
  useCase: CoreNode,
  soi: CoreNode,
  scene: UseCaseScene,
  moved: Positions = {},
  viewport?: StoredLayout["viewport"],
): StoredLayout {
  const { boundary, members } = scene;
  // Requirements keep their place while the overlay is off.
  const positions = { ...(scene.regenerated ? {} : storedPositions(useCase)), ...scene.positions, ...moved };
  const nodes = [useCase, ...members.interfaces, ...members.functions, ...members.above, ...members.below, ...members.requirements];
  return {
    schemaVersion: "7.0",
    layoutTimestamp: new Date().toISOString(),
    useCaseHID: useCase.hid,
    useCaseUUID: isStaged(useCase.hid) ? null : useCase.uuid,
    soiHID: soi.hid,
    soiName: soi.name,
    boundary: { label: soi.name, ...boundary },
    viewport: viewport ?? { centerX: boundary.x + boundary.width / 2, centerY: boundary.y + boundary.height / 2, zoom: 1 },
    actors: members.actors.map((actor) => ({
      actorId: actor.ActorID,
      label: actor.ActorName,
      ...positions[actorNodeId(actor.ActorID)],
    })),
    nodes: [...new Map(nodes.map((node) => [node.hid, node])).values()].flatMap((node) =>
      positions[node.hid] ? [{ hid: node.hid, label: node.name, ...positions[node.hid], ...scene.sizes.get(node.hid) }] : [],
    ),
    edges: [
      ...members.actors.flatMap((actor) =>
        actor.InterfaceHIDs.map((hid) => ({ sourceId: actor.ActorID, targetId: hid, type: "ACTOR_INTERFACE" })),
      ),
      ...graph.relationships
        .filter(
          (rel) =>
            ["INCLUDES", "INVOLVES", "EXTENDS", "INCLUDES_UC"].includes(rel.type) &&
            (rel.sourceHID === useCase.hid || rel.targetHID === useCase.hid),
        )
        .map((rel) => ({ sourceId: rel.sourceHID, targetId: rel.targetHID, type: rel.type })),
    ],
  };
}
