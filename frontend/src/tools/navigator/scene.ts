import type { DiagramNode } from "@/components/sysml";
import type { Scope } from "@/api/client";
import { relationshipRule } from "@/domain/schema";
import type { CoreNode, NodeLabel } from "@/types/models";
import { cardNode, linked, relationshipEdge, tierOf, type ModelGraph, type SceneEdge } from "./toolkit";

export interface LabelVisibility {
  hid: boolean;
  name: boolean;
  type: boolean;
}

export interface HierarchySceneOptions {
  scope: Scope;
  /** Deepest System tier shown; 0 for all. */
  depth: number;
  /** All relationships rather than containment and cross-SoI links. */
  allRelationships: boolean;
  /** Extra types shown regardless of scope, e.g. association targets. */
  include?: NodeLabel | null;
  labels: LabelVisibility;
  currentSoI: string;
  matches: ReadonlySet<string>;
}

const ROOTS: ReadonlySet<NodeLabel> = new Set(["Project", "Sandbox", "System"]);

function visibleNodes(graph: ModelGraph, { scope, depth, include }: HierarchySceneOptions): CoreNode[] {
  return graph.nodes.filter((node) => {
    if (depth > 0 && tierOf(node) > depth) return false;
    if (ROOTS.has(node.label) || node.label === include || scope === "full") return true;
    if (scope !== "primary") return false;
    return (graph.in.get(node.hid) ?? []).some((rel) => rel.sourceLabel === "System" && rel.sourceHID === node.soiHID);
  });
}

export function hierarchyScene(graph: ModelGraph, options: HierarchySceneOptions): { nodes: DiagramNode[]; edges: SceneEdge[]; core: CoreNode[] } {
  const core = visibleNodes(graph, options);
  const shown = new Set(core.map((node) => node.hid));
  const { labels, currentSoI, matches } = options;
  const nodes = core.map((node) =>
    cardNode(node, {
      hideHid: !labels.hid,
      hideName: !labels.name,
      hideType: !labels.type,
      emphasized: matches.has(node.hid),
      badges: node.hid === currentSoI ? [{ label: "SoI", tone: "accent" }] : undefined,
      maxWidth: 240,
    }),
  );

  const edges: SceneEdge[] = [];
  for (const rel of graph.relationships) {
    if (!shown.has(rel.sourceHID) || !shown.has(rel.targetHID)) continue;
    const rule = relationshipRule(rel.type, rel.sourceLabel, rel.targetLabel);
    if (options.allRelationships || rule?.stereotype === "«owning membership»" || rule?.crossSoI) edges.push(relationshipEdge(rel));
  }
  // With the Element hidden, its child SoI hangs from the owning System.
  for (const system of core) {
    if (system.label !== "System") continue;
    for (const { node: component } of linked(graph, system.hid, "PARENTS", "in"))
      if (!shown.has(component.hid) && shown.has(component.soiHID))
        edges.push({
          id: `via:${component.hid}`,
          sourceId: component.soiHID,
          targetId: system.hid,
          kind: "composition",
          label: labels.hid ? component.hid : undefined,
        });
  }
  // Anything still loose is attached to its containing System.
  const attached = new Set(edges.map((edge) => edge.targetId));
  for (const node of core)
    if (!ROOTS.has(node.label) && !attached.has(node.hid) && shown.has(node.soiHID))
      edges.push({ id: `in:${node.hid}`, sourceId: node.soiHID, targetId: node.hid, kind: "membership", muted: true });
  return { nodes, edges, core };
}
