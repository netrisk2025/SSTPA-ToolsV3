import { measureDiagramNode, type DiagramNode } from "@/components/sysml";
import type { CoreNode, CoreRelationship } from "@/types/models";
import {
  cardNode,
  compareHid,
  frameTitle,
  linked,
  relationshipEdge,
  tierOf,
  type ModelGraph,
  type SceneEdge,
} from "../navigator/toolkit";
import { flowLabel, natureStyle } from "../flow/properties";

const PORT = 16;
const TITLE = 44;
const PITCH = 14;

export const CONNECTION_ATTRIBUTES = ["ConnectionType", "OSILayer", "Protocol", "Directionality", "TimingClass", "SecurityClass"];

export const ownerOf = (graph: ModelGraph, connection: CoreNode) => linked(graph, connection.hid, "HAS_CONNECTION", "in")[0]?.node;
export const participantsOf = (graph: ModelGraph, connection: CoreNode) =>
  linked(graph, connection.hid, "PARTICIPATES_IN", "in").sort((a, b) => compareHid(a.node.hid, b.node.hid));

export interface ConnectionFilter {
  tier: string;
  layer: string;
  directionality: string;
  security: string;
  type: string;
}
export const NO_FILTER: ConnectionFilter = { tier: "", layer: "", directionality: "", security: "", type: "" };
const FILTER_KEYS = { layer: "OSILayer", directionality: "Directionality", security: "SecurityClass", type: "ConnectionType" } as const;

const valueOf = (node: CoreNode, key: keyof ConnectionFilter) =>
  key === "tier" ? String(tierOf(node)) : String(node.properties[FILTER_KEYS[key]] ?? "");

export const matchesFilter = (node: CoreNode, filter: ConnectionFilter) =>
  (Object.keys(filter) as Array<keyof ConnectionFilter>).every((key) => !filter[key] || valueOf(node, key) === filter[key]);

/** Values present in the project, so a filter never offers an empty result. */
export const filterValues = (nodes: CoreNode[], key: keyof ConnectionFilter) =>
  [...new Set(nodes.map((node) => valueOf(node, key)))].filter(Boolean).sort(compareHid);

export interface ConnectionDisplay {
  attributes: boolean;
  ownership: boolean;
  properties: boolean;
}

/**
 * Systems as boundaries, their participating Interfaces as ports on them, and
 * each Connection between. Layout places Systems and Connections; the ports
 * then take the side that faces their Connections.
 */
export function connectionScene(graph: ModelGraph, connections: CoreNode[], display: ConnectionDisplay) {
  const systems = new Map<string, { system: CoreNode; ports: Map<string, CoreNode> }>();
  const links: CoreRelationship[] = [];
  const blocks: SceneEdge[] = [];
  const core = new Map<string, CoreNode>();
  for (const connection of connections) {
    core.set(connection.hid, connection);
    participantsOf(graph, connection).forEach(({ rel, node }, index) => {
      const system = graph.byHid.get(node.soiHID);
      if (!system) return;
      core.set(node.hid, node);
      const entry = systems.get(system.hid) ?? { system, ports: new Map<string, CoreNode>() };
      entry.ports.set(node.hid, node);
      systems.set(system.hid, entry);
      links.push(rel);
      // The first participant leads into the Connection and the others follow, so it sits between them.
      const [sourceId, targetId] = index ? [connection.hid, system.hid] : [system.hid, connection.hid];
      blocks.push({ id: rel.id, sourceId, targetId, kind: "connection" });
    });
    const owner = ownerOf(graph, connection);
    if (display.ownership && owner && !systems.has(owner.hid)) systems.set(owner.hid, { system: owner, ports: new Map() });
  }

  const ports = new Map<string, DiagramNode[]>();
  const nodes: DiagramNode[] = [...systems.values()].map(({ system, ports: members }) => {
    const squares = [...members.values()].map((node) => {
      const card = cardNode(node, { maxWidth: 200 });
      return card.kind === "sysml" ? { ...card, spec: { ...card.spec, portSquare: true } } : card;
    });
    ports.set(system.hid, squares);
    const sizes = squares.map((square) => measureDiagramNode(square));
    const name = frameTitle(system);
    const stereotype = "«part» #system";
    return {
      id: system.hid,
      kind: "frame",
      x: 0,
      y: 0,
      ariaLabel: `System ${system.hid} ${system.name}`,
      spec: {
        width: Math.max(200, Math.ceil((stereotype.length + 1 + name.length) * 8.2 + 32), ...sizes.map(({ width }) => width + 32)),
        height: TITLE + sizes.reduce((sum, { height }) => sum + height + PITCH, 0) + PITCH,
        stereotype,
        name,
        variant: "boundary",
      },
    };
  });
  for (const connection of connections)
    nodes.push(
      cardNode(connection, {
        attributes: display.attributes ? CONNECTION_ATTRIBUTES : undefined,
        badges: [{ label: `Tier ${tierOf(connection)}` }],
      }),
    );

  const edges: SceneEdge[] = links.map((rel) =>
    relationshipEdge(rel, { ...natureStyle(rel), label: display.properties ? flowLabel(rel) || undefined : undefined }),
  );
  if (display.ownership)
    for (const connection of connections)
      for (const { rel } of linked(graph, connection.hid, "HAS_CONNECTION", "in")) edges.push(relationshipEdge(rel));

  /** Ports for the placed frames. */
  const withPorts = (placed: DiagramNode[]): DiagramNode[] => {
    const at = new Map(placed.map((node) => [node.id, node]));
    const centre = (id: string) => {
      const node = at.get(id);
      return node ? node.x + measureDiagramNode(node).width / 2 : null;
    };
    const squares = placed.flatMap((frame) => {
      if (frame.kind !== "frame") return [];
      let y = frame.y + TITLE;
      return (ports.get(frame.id) ?? []).map((square) => {
        const far = links.filter((rel) => rel.sourceHID === square.id).flatMap((rel) => centre(rel.targetHID) ?? []);
        const middle = frame.x + frame.spec.width / 2;
        const onRight = !far.length || far.reduce((sum, x) => sum + x, 0) / far.length >= middle;
        const { width, height } = measureDiagramNode(square);
        const node: DiagramNode = {
          ...square,
          x: onRight ? frame.x + frame.spec.width + PORT / 2 - width : frame.x - PORT / 2,
          y,
          ...(square.kind === "sysml" && { spec: { ...square.spec, portSide: onRight ? "right" : "left" } }),
        } as DiagramNode;
        y += height + PITCH;
        return node;
      });
    });
    return [...placed, ...squares];
  };
  return { nodes, blocks, edges, core: [...core.values()], withPorts };
}

export interface ConnectionGroup {
  tier: number;
  systems: Array<{ system: CoreNode | undefined; connections: CoreNode[] }>;
}

/** Connections by Tier, then by owning System (§6.5.13.5). */
export function groupByTier(graph: ModelGraph, connections: CoreNode[]): ConnectionGroup[] {
  const tiers = new Map<number, Map<string, { system: CoreNode | undefined; connections: CoreNode[] }>>();
  for (const connection of connections) {
    const system = ownerOf(graph, connection);
    const tier = tierOf(connection);
    const systems = tiers.get(tier) ?? new Map();
    const entry = systems.get(system?.hid ?? "") ?? { system, connections: [] };
    entry.connections.push(connection);
    systems.set(system?.hid ?? "", entry);
    tiers.set(tier, systems);
  }
  return [...tiers]
    .sort(([a], [b]) => a - b)
    .map(([tier, systems]) => ({
      tier,
      systems: [...systems.values()].sort((a, b) => compareHid(a.system?.hid ?? "", b.system?.hid ?? "")),
    }));
}
