import { useMemo, useState, type Ref } from "react";
import type { CoreNode } from "@/types/models";
import {
  measureDiagramNode,
  SysMLDiagramCanvas,
  type DiagramEdge,
  type DiagramNode,
  type Point,
} from "@/components/sysml";
import { EmptyState } from "@/components/ui/Primitives";
import { REL_SCHEMA } from "@/domain/schema";
import type { GraphIndex } from "../loss/support/graph";
import { cardSpec } from "../loss/support/nodeSpec";
import { placeScene, useElkLayout } from "../loss/support/toolSupport";

const CONNECTOR = REL_SCHEMA.find((rule) => rule.type === "SUBORDINATE_TO")!.stereotype;
export const ATTACK_FEATURES = ["AttackLevel", "AttackEventKind", "IsRVCandidate"];

/** Attacks from Strategy down, linked by SubordinateTo. Dropping a card on another proposes a new parent. */
export function AttackHierarchy({
  view,
  attacks,
  sceneKey,
  selected,
  readOnly,
  svgRef,
  onSelect,
  onOpen,
  onReparent,
}: {
  view: GraphIndex;
  attacks: CoreNode[];
  sceneKey: string;
  selected: string | null;
  readOnly: boolean;
  svgRef: Ref<SVGSVGElement>;
  onSelect: (hid: string | null) => void;
  onOpen?: (hid: string) => void;
  onReparent: (child: string, parent: string) => void;
}) {
  const [moved, setMoved] = useState<Record<string, Point>>({});
  const { nodes, edges, flow } = useMemo(() => {
    const shown = new Set(attacks.map((attack) => attack.hid));
    const nodes: DiagramNode[] = attacks.map((attack) => ({
      id: attack.hid,
      kind: "sysml",
      x: 0,
      y: 0,
      spec: cardSpec(attack, ATTACK_FEATURES),
    }));
    const links = attacks
      .flatMap((attack) => view.out(attack.hid, "SUBORDINATE_TO"))
      .filter((edge) => shown.has(edge.targetHID));
    const edges: DiagramEdge[] = links.map((edge) => ({
      id: edge.id,
      sourceId: edge.sourceHID,
      targetId: edge.targetHID,
      kind: "directed",
      stereotype: CONNECTOR,
    }));
    // Layout runs parent to child so that Strategy sits on top.
    return { nodes, edges, flow: links.map((edge) => ({ id: edge.id, sourceId: edge.targetHID, targetId: edge.sourceHID })) };
  }, [view, attacks]);
  const { layout, error } = useElkLayout(nodes, flow, "DOWN");
  const scene = useMemo(() => placeScene(nodes, edges, layout, moved, true), [nodes, edges, layout, moved]);

  const drop = (hid: string, position: Point) => {
    const card = scene.nodes.find((node) => node.id === hid);
    if (!card) return;
    const size = measureDiagramNode(card);
    const x = position.x + size.width / 2;
    const y = position.y + size.height / 2;
    const over = scene.nodes.find((node) => {
      if (node.id === hid) return false;
      const box = measureDiagramNode(node);
      return x >= node.x && x <= node.x + box.width && y >= node.y && y <= node.y + box.height;
    });
    if (over) onReparent(hid, over.id);
    else setMoved((current) => ({ ...current, [hid]: position }));
  };

  if (error)
    return (
      <div className="tool-error" role="alert">
        {error}
      </div>
    );
  return (
    <SysMLDiagramCanvas
      label="Attack hierarchy"
      nodes={scene.nodes}
      edges={scene.edges}
      sceneKey={sceneKey}
      selectedId={selected}
      onSelect={(target) => target.type !== "edge" && onSelect(target.type === "node" ? target.id : null)}
      onNodeOpen={onOpen}
      onNodeMove={readOnly ? undefined : drop}
      showMinimap
      svgRef={svgRef}
      empty={attacks.length === 0 ? <EmptyState title="No attacks match the filters" /> : <EmptyState title="Arranging" />}
    />
  );
}
