import { useMemo, type Ref } from "react";
import type { CoreNode, LogicOperator } from "@/types/models";
import {
  SysMLDiagramCanvas,
  type DiagramCanvasHandle,
  type DiagramContextMenuEvent,
  type DiagramEdge,
  type DiagramNode,
  type NodeBadge,
  type SysMLFeatureRow,
  type Viewport,
} from "@/components/sysml";
import { EmptyState } from "@/components/ui/Primitives";
import { applyRollupVisibility } from "@/domain/lossEngine";
import { cardSpec } from "./support/nodeSpec";
import { placeScene, useElkLayout, type LayoutPadding } from "./support/toolSupport";
import { isTailored, isTerminal, type LossView, type TreeModel } from "./lossDraft";

/** Keeps gate badges clear of neighboring cards in RIGHT layout. */
const GATE_ROOM = 24;
/** Reserves top, bottom and side clearance in DOWN layout so long/skip-level gate pills never touch adjacent cards. */
const DOWN_GATE_PADDING: LayoutPadding = { top: 16, right: 24, bottom: 24, left: 24 };

export type Selection = { type: "node" | "edge"; id: string } | null;

/** Residual vulnerability state of a terminal Attack across its active connectors. */
export function residualStatus(model: TreeModel, node: CoreNode): "RV" | "RV✓" | null {
  if (node.label !== "Attack" || !isTerminal(model.edges, node.hid)) return null;
  const active = model.in(node.hid).filter((edge) => !isTailored(edge));
  if (active.length === 0) return null;
  return active.every((edge) => edge.properties.AllowedRV === true) ? "RV✓" : "RV";
}

export function TreeCanvas({
  model,
  view,
  metrics,
  selection,
  path,
  invalid,
  sceneKey,
  initialViewport,
  svgRef,
  handleRef,
  onSelect,
  onOpen,
  onMove,
  onGate,
  onContextMenu,
  onViewport,
}: {
  model: TreeModel;
  view: LossView;
  metrics: Map<string, Record<string, number>> | null;
  selection: Selection;
  /** Node HIDs of the highlighted path, root first. */
  path?: string[] | null;
  /** HIDs with ERROR findings. */
  invalid: Set<string>;
  sceneKey: string;
  initialViewport: Viewport | null;
  svgRef: Ref<SVGSVGElement>;
  handleRef?: Ref<DiagramCanvasHandle>;
  onSelect: (selection: Selection) => void;
  onOpen?: (hid: string) => void;
  onMove?: (hid: string, position: { x: number; y: number }) => void;
  onGate?: (edgeId: string) => void;
  onContextMenu?: (event: DiagramContextMenuEvent) => void;
  onViewport?: (viewport: Viewport) => void;
}) {
  const { collapsedNodeIds, visibleNodeProps, visibleMetricProps, typeColors } = view;
  const { nodes, edges } = useMemo(() => {
    const { visible, visibleEdges, hiddenCounts } = applyRollupVisibility(model.graph, collapsedNodeIds);
    const nodes: DiagramNode[] = model.nodes
      .filter((node) => visible.has(node.hid))
      .map((node) => {
        const badges: NodeBadge[] = [];
        const residual = residualStatus(model, node);
        if (residual) badges.push({ label: residual, tone: residual === "RV" ? "error" : "warning" });
        if (node.label === "Countermeasure" && model.in(node.hid).some((edge) => edge.properties.CompleteBlock === true))
          badges.push({ label: "CompleteBlock", tone: "success" });
        if (invalid.has(node.hid)) badges.push({ label: "Invalid", tone: "error" });
        const values = metrics?.get(node.hid) ?? {};
        const rows: SysMLFeatureRow[] = visibleMetricProps
          .filter((name) => Object.hasOwn(values, name))
          .map((name) => ({ name, value: Number(values[name].toPrecision(8)) }));
        return {
          id: node.hid,
          kind: "sysml" as const,
          x: 0,
          y: 0,
          spec: cardSpec(node, visibleNodeProps, {
            badges,
            metrics: rows.length > 0 ? rows : undefined,
            ordinal: node.label === "State" ? ((node.properties.StateSequence as number | null) ?? null) : null,
            foldedCount: hiddenCounts.get(node.hid) || undefined,
            colors: typeColors[node.label],
            maxWidth: 280,
          }),
        };
      });
    const edges: DiagramEdge[] = model.edges
      .filter((edge) => visibleEdges.has(edge.id))
      .map((edge) => ({
        id: edge.id,
        sourceId: edge.sourceHID,
        targetId: edge.targetHID,
        kind: "directed",
        operator: edge.properties.LogicOperator as LogicOperator,
        sequence: (edge.properties.SANDSequence as number | null | undefined) ?? null,
        muted: isTailored(edge),
      }));
    return { nodes, edges };
  }, [model, metrics, invalid, collapsedNodeIds, visibleNodeProps, visibleMetricProps, typeColors]);

  const { layout, error } = useElkLayout(nodes, edges, view.direction, view.direction === "DOWN" ? DOWN_GATE_PADDING : GATE_ROOM);
  const scene = useMemo(() => placeScene(nodes, edges, layout, view.positions), [nodes, edges, layout, view.positions]);
  const highlight = useMemo(() => {
    if (!path) return null;
    const steps = new Set(path.slice(1).map((hid, at) => `${path[at]} ${hid}`));
    return {
      nodes: new Set(path),
      edges: new Set(edges.filter((edge) => steps.has(`${edge.sourceId} ${edge.targetId}`)).map((edge) => edge.id)),
    };
  }, [path, edges]);

  if (error)
    return (
      <div className="tool-error" role="alert">
        {error}
      </div>
    );
  return (
    <SysMLDiagramCanvas
      label={`Attack Tree ${model.loss.hid}`}
      nodes={scene.nodes}
      edges={scene.edges}
      sceneKey={sceneKey}
      initialViewport={initialViewport}
      onViewportChange={onViewport}
      selectedId={selection?.id ?? null}
      onSelect={(target) => onSelect(target.type === "canvas" ? null : target)}
      onNodeOpen={onOpen}
      onNodeMove={onMove}
      onEdgeLabelClick={onGate}
      onContextMenu={onContextMenu}
      highlightedNodeIds={highlight?.nodes}
      highlightedEdgeIds={highlight?.edges}
      showMinimap
      svgRef={svgRef}
      handleRef={handleRef}
      empty={<EmptyState title="Arranging" />}
    />
  );
}
