import type { DiagramNode, NodeBadge } from "@/components/sysml";
import type { CoreNode, NodeLabel } from "@/types/models";
import { cardNode, hidIndex, linked, relationshipEdge, tierOf, type ModelGraph, type SceneEdge } from "../navigator/toolkit";

/** Types that may own a Requirement through HAS_REQUIREMENT. */
export const BEARERS: NodeLabel[] = [
  "Project",
  "Purpose",
  "Connection",
  "Component",
  "Interface",
  "SystemFunction",
  "Constraint",
  "Countermeasure",
  "SecurityControl",
];

export interface RequirementDisplay {
  hid: boolean;
  name: boolean;
  statement: boolean;
  verification: boolean;
  bearers: boolean;
}

/** Nodes within `depth` PARENTS hops of the roots; a negative depth is unlimited. */
function lineage(graph: ModelGraph, roots: string[], direction: "in" | "out", depth: number) {
  const found = new Set(roots);
  let level = roots;
  for (let hop = 0; level.length && (depth < 0 || hop < depth); hop += 1) {
    level = level
      .flatMap((hid) => linked(graph, hid, "PARENTS", direction).filter(({ node }) => node.label === "Requirement"))
      .map(({ node }) => node.hid)
      .filter((hid) => !found.has(hid) && found.add(hid));
  }
  return found;
}

function badges(node: CoreNode): NodeBadge[] {
  return [
    { label: `Tier ${tierOf(node)}` },
    ...(node.properties.Orphan === true ? [{ label: "Orphan", tone: "warning" as const }] : []),
    ...(node.properties.Barren === true ? [{ label: "Barren", tone: "warning" as const }] : []),
  ];
}

export function requirementCard(node: CoreNode, display: RequirementDisplay): DiagramNode {
  return cardNode(node, {
    hideHid: !display.hid,
    hideName: !display.name,
    doc: display.statement,
    attributes: ["VMethod"],
    badges: badges(node),
    maxWidth: 300,
  });
}

function assemble(graph: ModelGraph, requirements: Set<string>, bearers: Set<string>, display: RequirementDisplay) {
  const shown = new Set([...requirements, ...bearers]);
  if (display.verification)
    for (const hid of requirements) for (const { node } of linked(graph, hid, "VERIFIED_BY")) shown.add(node.hid);
  const nodes: DiagramNode[] = [];
  const core: CoreNode[] = [];
  for (const hid of shown) {
    const node = graph.byHid.get(hid);
    if (!node) continue;
    core.push(node);
    nodes.push(
      node.label === "Requirement"
        ? requirementCard(node, display)
        : cardNode(node, { hideHid: !display.hid, hideName: !display.name, attributes: ["VStatus"] }),
    );
  }
  const edges: SceneEdge[] = graph.relationships
    .filter(
      (rel) =>
        shown.has(rel.sourceHID) &&
        shown.has(rel.targetHID) &&
        ["PARENTS", "VERIFIED_BY", "HAS_REQUIREMENT"].includes(rel.type),
    )
    .map((rel) => relationshipEdge(rel, rel.type === "HAS_REQUIREMENT" ? { label: "requirement" } : {}));
  return { nodes, edges, core };
}

export function hierarchyRequirements(graph: ModelGraph, roots: string[], up: number, down: number, display: RequirementDisplay) {
  const requirements = new Set([...lineage(graph, roots, "in", up), ...lineage(graph, roots, "out", down)]);
  const bearers = new Set<string>();
  if (display.bearers)
    for (const hid of requirements) for (const { node } of linked(graph, hid, "HAS_REQUIREMENT", "in")) bearers.add(node.hid);
  return assemble(graph, requirements, bearers, display);
}

export function allocationRequirements(graph: ModelGraph, bearers: string[], display: RequirementDisplay) {
  const requirements = new Set(bearers.flatMap((hid) => linked(graph, hid, "HAS_REQUIREMENT").map(({ node }) => node.hid)));
  return assemble(graph, requirements, new Set(bearers), display);
}

/**
 * Cross-SoI parentage (§6.5.2.6): the SoIs' lowest common ancestor must sit
 * above both, so a Requirement never parents one in an ancestor of its own SoI.
 */
export function mayParent(parent: CoreNode, child: CoreNode) {
  if (parent.hid === child.hid) return false;
  const upper = tierOf(parent) ? hidIndex(parent.soiHID || parent.hid) : "";
  const lower = tierOf(child) ? hidIndex(child.soiHID || child.hid) : "";
  if (upper === lower) return true;
  if (lower === "") return false;
  return !upper.startsWith(`${lower}.`);
}
