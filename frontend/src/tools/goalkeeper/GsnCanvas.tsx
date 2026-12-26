import { useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import type { CoreRelationship } from "@/types/models";
import { createLayoutRunner } from "@/domain/elkLayout";
import {
  measureDiagramNode,
  SysMLDiagramCanvas,
  type DiagramCanvasHandle,
  type DiagramContextMenuEvent,
  type DiagramEdge,
  type DiagramNode,
  type DiagramTarget,
  type GsnNodeSpec,
  type Point,
  type Size,
  type Viewport,
} from "@/components/sysml";
import { EmptyState } from "@/components/ui/Primitives";
import { connectorStereotype, errorText, notationOf } from "../assets/toolkit/graph";
import { EVIDENCE_LABELS, isStaged, statementOf, visibleIds, type Argument, type TypeColors } from "./argumentDraft";

const GAP = 40;
const STACK = 16;

export function gsnSpecs(argument: Argument, typeColors: Record<string, TypeColors>): Map<string, GsnNodeSpec> {
  const ids = visibleIds(argument.nodes);
  const evidence = new Map(argument.evidence.map((node) => [node.hid, node]));
  const supported = new Set(argument.edges.flatMap((edge) => (edge.type === "SUPPORTED_BY" ? [edge.sourceHID] : [])));
  return new Map(
    argument.nodes.map((node) => [
      node.hid,
      {
        notation: notationOf(node.label),
        gsnId: ids.get(node.hid)!,
        statement: statementOf(node) || node.name,
        ellipseBadge: node.label === "GsnAssumption" ? "A" : node.label === "GsnJustification" ? "J" : undefined,
        undeveloped: (node.label === "GsnGoal" || node.label === "GsnStrategy") && !supported.has(node.hid),
        evidence:
          node.label === "GsnSolution"
            ? argument.edges
                .filter((edge) => edge.sourceHID === node.hid && EVIDENCE_LABELS.some((label) => label === edge.targetLabel))
                .map((edge) => ({
                  id: edge.id,
                  hid: edge.targetHID,
                  stereotype: notationOf(edge.targetLabel).stereotype,
                  name: evidence.get(edge.targetHID)?.name,
                }))
            : undefined,
        staged: isStaged(node.hid),
        colors: typeColors[node.label],
      } satisfies GsnNodeSpec,
    ]),
  );
}

interface Cluster {
  size: Size;
  /** Members relative to the cluster's corner. */
  members: Record<string, Point>;
}

/**
 * Groups each Goal and Strategy with its own Context, Assumption and
 * Justification symbols beside it, so the layered layout only orders support.
 */
function clusters(argument: Argument, sizes: Map<string, Size>): Map<string, Cluster> {
  const beside = new Map<string, { left: string[]; right: string[] }>();
  const owned = new Set<string>();
  const label = new Map(argument.nodes.map((node) => [node.hid, node.label]));
  for (const { type, sourceHID, targetHID } of argument.edges) {
    if (type !== "IN_CONTEXT_OF" || owned.has(targetHID) || !label.has(targetHID)) continue;
    owned.add(targetHID);
    const sides = beside.get(sourceHID) ?? { left: [], right: [] };
    (label.get(targetHID) === "GsnContext" ? sides.left : sides.right).push(targetHID);
    beside.set(sourceHID, sides);
  }
  const result = new Map<string, Cluster>();
  for (const { hid } of argument.nodes) {
    if (owned.has(hid)) continue;
    const own = sizes.get(hid)!;
    const { left, right } = beside.get(hid) ?? { left: [], right: [] };
    const column = (hids: string[]) => ({
      width: Math.max(0, ...hids.map((id) => sizes.get(id)!.width)),
      height: hids.reduce((sum, id) => sum + sizes.get(id)!.height + STACK, -STACK),
    });
    const [leftSize, rightSize] = [column(left), column(right)];
    const height = Math.max(own.height, leftSize.height, rightSize.height);
    const start = left.length > 0 ? leftSize.width + GAP : 0;
    const members: Record<string, Point> = { [hid]: { x: start, y: (height - own.height) / 2 } };
    const stack = (hids: string[], total: number, x: (width: number) => number) => {
      let y = (height - total) / 2;
      for (const id of hids) {
        const size = sizes.get(id)!;
        members[id] = { x: x(size.width), y };
        y += size.height + STACK;
      }
    };
    stack(left, leftSize.height, (width) => leftSize.width - width);
    stack(right, rightSize.height, () => start + own.width + GAP);
    result.set(hid, { size: { width: start + own.width + (right.length > 0 ? GAP + rightSize.width : 0), height }, members });
  }
  return result;
}

/** Top-down ELK arrangement of the argument. Null until the first result; late results are dropped. */
export function useArgumentLayout(argument: Argument | null) {
  const [layout, setLayout] = useState<{ root: string; positions: Record<string, Point> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const runner = useRef<ReturnType<typeof createLayoutRunner> | null>(null);
  useEffect(() => {
    const own = createLayoutRunner();
    runner.current = own;
    return () => {
      own.dispose();
      runner.current = null;
    };
  }, []);

  const sizes = useMemo(() => {
    if (!argument) return null;
    return new Map([...gsnSpecs(argument, {})].map(([hid, spec]) => {
      const { width, height } = measureDiagramNode({ kind: "gsn", spec });
      return [hid, { width, height }];
    }));
  }, [argument]);
  // Only content that moves symbols triggers a new arrangement.
  const signature = argument && sizes ? JSON.stringify([[...sizes].map(([hid, { width, height }]) => [hid, width, height]), argument.edges.map((edge) => edge.id)]) : null;

  useEffect(() => {
    if (!argument || !sizes) return;
    let live = true;
    const root = argument.rootGoal.hid;
    const groups = clusters(argument, sizes);
    const support = argument.edges.filter((edge) => edge.type === "SUPPORTED_BY" && groups.has(edge.sourceHID) && groups.has(edge.targetHID));
    runner.current
      ?.run(
        [...groups].map(([id, { size }]) => ({ id, ...size })),
        support.map(({ id, sourceHID, targetHID }) => ({ id, sourceId: sourceHID, targetId: targetHID })),
        "DOWN",
      )
      .then(
        (result) => {
          if (!live || !result) return;
          setError(null);
          setLayout({
            root,
            positions: Object.fromEntries(
              [...groups].flatMap(([id, { members }]) =>
                Object.entries(members).map(([hid, at]) => [hid, { x: result.positions[id].x + at.x, y: result.positions[id].y + at.y }]),
              ),
            ),
          });
        },
        (reason) => live && setError(errorText(reason)),
      );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);
  return { positions: argument && layout?.root === argument.rootGoal.hid ? layout.positions : null, error };
}

/** Saved positions first; a node without one keeps its arranged offset from its parent. */
export function resolvePositions(argument: Argument, saved: Record<string, Point>, arranged: Record<string, Point>): Record<string, Point> {
  if (Object.keys(saved).length === 0) return arranged;
  const placed: Record<string, Point> = {};
  const root = argument.rootGoal.hid;
  const queue = [root, ...argument.nodes.map((node) => node.hid)];
  const parentOf = new Map<string, string>();
  for (const { type, sourceHID, targetHID } of argument.edges)
    if ((type === "SUPPORTED_BY" || type === "IN_CONTEXT_OF") && !parentOf.has(targetHID)) parentOf.set(targetHID, sourceHID);
  const place = (hid: string, visiting: Set<string>): Point | undefined => {
    if (placed[hid]) return placed[hid];
    const own = arranged[hid];
    if (saved[hid]) return (placed[hid] = saved[hid]);
    if (!own) return undefined;
    const parent = parentOf.get(hid);
    if (!parent || visiting.has(parent)) return (placed[hid] = own);
    const at = place(parent, new Set([...visiting, hid]));
    const from = arranged[parent];
    return (placed[hid] = at && from ? { x: at.x + own.x - from.x, y: at.y + own.y - from.y } : own);
  };
  for (const hid of queue) place(hid, new Set([hid]));
  return placed;
}

const edgeOf = ({ id, type, sourceHID, targetHID, sourceLabel, targetLabel }: CoreRelationship): DiagramEdge => ({
  id,
  sourceId: sourceHID,
  targetId: targetHID,
  kind: type === "SUPPORTED_BY" ? "gsn-support" : "gsn-context",
  ariaLabel: `${sourceHID} ${connectorStereotype(type, sourceLabel, targetLabel)} ${targetHID}`,
});

export interface GsnCanvasProps {
  argument: Argument;
  positions: Record<string, Point> | null;
  typeColors: Record<string, TypeColors>;
  selectedId?: string | null;
  highlighted?: ReadonlySet<string> | null;
  viewport?: Viewport | null;
  onSelect?: (target: DiagramTarget) => void;
  onOpen?: (hid: string) => void;
  onMove?: (hid: string, position: Point) => void;
  onContextMenu?: (event: DiagramContextMenuEvent) => void;
  svgRef?: Ref<SVGSVGElement>;
  handleRef?: Ref<DiagramCanvasHandle>;
  children?: ReactNode;
}

/** GSN Community Standard v3 canvas. Support arrows are filled, context arrows hollow. */
export function GsnCanvas({ argument, positions, typeColors, selectedId, highlighted, viewport, onSelect, onOpen, onMove, onContextMenu, svgRef, handleRef, children }: GsnCanvasProps) {
  const specs = useMemo(() => gsnSpecs(argument, typeColors), [argument, typeColors]);
  const nodes = useMemo(
    () =>
      [...specs].flatMap<DiagramNode>(([id, spec]) => {
        const at = positions?.[id];
        return at ? [{ id, kind: "gsn", spec, x: at.x, y: at.y }] : [];
      }),
    [specs, positions],
  );
  const edges = useMemo(() => {
    const present = new Set(nodes.map((node) => node.id));
    return argument.edges
      .filter((edge) => (edge.type === "SUPPORTED_BY" || edge.type === "IN_CONTEXT_OF") && present.has(edge.sourceHID) && present.has(edge.targetHID))
      .map(edgeOf);
  }, [argument.edges, nodes]);
  const highlightedEdgeIds = useMemo(
    () => (highlighted ? new Set(edges.filter((edge) => highlighted.has(edge.sourceId) && highlighted.has(edge.targetId)).map((edge) => edge.id)) : null),
    [edges, highlighted],
  );
  return (
    <SysMLDiagramCanvas
      label={`Goal structure ${argument.rootGoal.hid}`}
      nodes={nodes}
      edges={edges}
      sceneKey={positions ? argument.rootGoal.hid : undefined}
      initialViewport={viewport}
      selectedId={selectedId}
      highlightedNodeIds={highlighted}
      highlightedEdgeIds={highlightedEdgeIds}
      onSelect={onSelect}
      onNodeOpen={onOpen}
      onNodeMove={onMove}
      onContextMenu={onContextMenu}
      svgRef={svgRef}
      handleRef={handleRef}
      empty={<EmptyState title="Arranging" />}
    >
      {children}
    </SysMLDiagramCanvas>
  );
}
