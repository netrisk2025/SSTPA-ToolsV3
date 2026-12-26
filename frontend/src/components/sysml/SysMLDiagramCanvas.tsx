import { Maximize, Minus, Plus } from "lucide-react";
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
} from "react";
import type {
  DiagramContextMenuEvent,
  DiagramEdge,
  DiagramNode,
  DiagramTarget,
  Point,
  Rect,
  Size,
  Viewport,
} from "./diagramTypes";
import { DiagramSymbol, measureDiagramNode, type DiagramNodeMeasure } from "./DiagramShapes";
import { directRoute, EDGE_NOTATION, polylineRoute, selfLoopRoute, type EdgeRoute } from "./edgeGeometry";
import { fontStyle } from "./NodeParts";
import { markerKey, SysMLMarkers } from "./SysMLMarkers";
import { FONT_MONO, FONT_UI, measureText, wrapText, type TextStyle } from "./textLayout";

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 4;
const DRAG_THRESHOLD = 4;
const DEFAULT_EDGE_COLOR = "var(--diagram-edge)";
const DIMMED = 0.2;

export interface DiagramCanvasHandle {
  fit: () => void;
  zoomTo: (zoom: number) => void;
  centerOn: (nodeId: string) => void;
  getViewport: () => Viewport;
  setViewport: (viewport: Viewport) => void;
}

export interface SysMLDiagramCanvasProps {
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  /** Accessible name of the diagram. */
  label: string;
  /** A new key marks a different scene and refits the view. */
  sceneKey?: string;
  initialViewport?: Viewport | null;
  onViewportChange?: (viewport: Viewport) => void;
  selectedId?: string | null;
  onSelect?: (target: DiagramTarget) => void;
  onNodeOpen?: (nodeId: string) => void;
  /** Enables dragging. Positions are top-left scene coordinates. */
  onNodeMove?: (nodeId: string, position: Point) => void;
  /** Label or operator pill click, e.g. to cycle AND/OR/SAND. */
  onEdgeLabelClick?: (edgeId: string) => void;
  onContextMenu?: (event: DiagramContextMenuEvent) => void;
  /** When set, everything else dims to 20%. */
  highlightedNodeIds?: ReadonlySet<string> | null;
  highlightedEdgeIds?: ReadonlySet<string> | null;
  showMinimap?: boolean;
  showGrid?: boolean;
  empty?: ReactNode;
  /** Overlaid controls, e.g. a legend. */
  children?: ReactNode;
  svgRef?: Ref<SVGSVGElement>;
  handleRef?: Ref<DiagramCanvasHandle>;
}

interface PlacedNode {
  node: DiagramNode;
  measure: DiagramNodeMeasure;
  x: number;
  y: number;
}

const clampZoom = (zoom: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

function sceneBounds(placed: PlacedNode[], edges: DiagramEdge[]): Rect | null {
  if (placed.length === 0) return null;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  const include = (x: number, y: number) => {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  };
  for (const { x, y, measure } of placed) {
    include(x, y);
    include(x + measure.width, y + measure.height);
  }
  for (const edge of edges) for (const point of edge.points ?? []) include(point.x, point.y);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function nodeLabel(node: DiagramNode): string {
  if (node.ariaLabel) return node.ariaLabel;
  switch (node.kind) {
    case "sysml":
      return [node.spec.notation.displayName, node.spec.hid, node.spec.name].filter(Boolean).join(" ");
    case "gsn":
      return [node.spec.notation.displayName, node.spec.gsnId, node.spec.statement].filter(Boolean).join(" ");
    case "control":
      return node.spec.control;
    default:
      return node.spec.name;
  }
}

/* ------------------------------------------------------------------ nodes */

interface NodeItemProps {
  placed: PlacedNode;
  selected: boolean;
  dimmed: boolean;
  movable: boolean;
  onPointerDown: (event: ReactPointerEvent<SVGGElement>, id: string) => void;
  onActivate: (id: string) => void;
  onOpen: (id: string) => void;
  onNudge: (id: string, dx: number, dy: number) => void;
}

const NUDGE: Record<string, [number, number]> = {
  ArrowLeft: [-10, 0],
  ArrowRight: [10, 0],
  ArrowUp: [0, -10],
  ArrowDown: [0, 10],
};

const NodeItem = memo(
  function NodeItem({ placed, selected, dimmed, movable, onPointerDown, onActivate, onOpen, onNudge }: NodeItemProps) {
    const { node, x, y } = placed;
    const handleKey = (event: ReactKeyboardEvent<SVGGElement>) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        event.stopPropagation();
        onActivate(node.id);
      } else if (event.altKey && movable && NUDGE[event.key]) {
        event.preventDefault();
        event.stopPropagation();
        onNudge(node.id, ...NUDGE[event.key]);
      }
    };
    return (
      <g
        className="diagram-node"
        data-node-id={node.id}
        data-movable={movable || undefined}
        transform={`translate(${x} ${y})`}
        role="button"
        aria-label={nodeLabel(node)}
        aria-pressed={selected}
        tabIndex={0}
        style={{ opacity: dimmed ? DIMMED : 1 }}
        onPointerDown={(event) => onPointerDown(event, node.id)}
        onClick={(event) => {
          event.stopPropagation();
          onActivate(node.id);
        }}
        onDoubleClick={() => onOpen(node.id)}
        onKeyDown={handleKey}
      >
        <DiagramSymbol node={node} selected={selected} emphasized={node.emphasized} muted={node.muted} />
      </g>
    );
  },
  (previous, next) =>
    previous.placed.node === next.placed.node &&
    previous.placed.x === next.placed.x &&
    previous.placed.y === next.placed.y &&
    previous.selected === next.selected &&
    previous.dimmed === next.dimmed &&
    previous.movable === next.movable,
);

/* ------------------------------------------------------------------ edges */

const LABEL_STYLE: TextStyle = { family: FONT_UI, size: 11, weight: 400, lineHeight: 15 };
const STEREOTYPE_STYLE: TextStyle = { family: FONT_MONO, size: 10.5, weight: 400, lineHeight: 15 };
const OPERATOR_STYLE: TextStyle = { family: FONT_MONO, size: 10.5, weight: 600, lineHeight: 18 };

interface EdgeItemProps {
  edge: DiagramEdge;
  route: EdgeRoute;
  color: string;
  colorIndex: number;
  markerPrefix: string;
  selected: boolean;
  dimmed: boolean;
  onActivate: (id: string) => void;
}

const EdgeItem = memo(function EdgeItem({ edge, route, color, colorIndex, markerPrefix, selected, dimmed, onActivate }: EdgeItemProps) {
  const notation = EDGE_NOTATION[edge.kind];
  const marker = (id: typeof notation.start) => (id ? `url(#${markerKey(markerPrefix, id, colorIndex)})` : undefined);
  return (
    <g
      data-edge-id={edge.id}
      style={{ opacity: dimmed ? DIMMED : edge.muted ? 0.5 : 1 }}
      onClick={(event) => {
        event.stopPropagation();
        onActivate(edge.id);
      }}
    >
      <path data-export="omit" d={route.d} style={{ fill: "none", stroke: "transparent", strokeWidth: 12 }} />
      {selected && (
        <path data-export="omit" d={route.d} style={{ fill: "none", stroke: "var(--accent-soft)", strokeWidth: 8 }} />
      )}
      <path
        d={route.d}
        markerStart={marker(notation.start)}
        markerEnd={marker(notation.end)}
        style={{
          fill: "none",
          stroke: color,
          strokeWidth: edge.strokeWidth ?? (selected ? 2 : 1.25),
          strokeDasharray: notation.dashed ? "6 4" : edge.muted ? "2 4" : undefined,
        }}
      />
    </g>
  );
});

interface EdgeLabelProps {
  edge: DiagramEdge;
  route: EdgeRoute;
  dimmed: boolean;
  interactive: boolean;
  onActivate: (id: string) => void;
}

const EdgeLabel = memo(function EdgeLabel({ edge, route, dimmed, interactive, onActivate }: EdgeLabelProps) {
  const operator = edge.operator
    ? edge.operator === "SAND" && edge.sequence !== null && edge.sequence !== undefined
      ? `SAND ${edge.sequence}`
      : edge.operator
    : null;
  const lines = [
    ...(edge.kind === "binding" && edge.label !== "=" ? [{ text: "=", style: STEREOTYPE_STYLE }] : []),
    ...(edge.stereotype
      ? wrapText(edge.stereotype, STEREOTYPE_STYLE, route.labelWidth).map((text) => ({ text, style: STEREOTYPE_STYLE }))
      : []),
    ...(edge.label ? wrapText(edge.label, LABEL_STYLE, route.labelWidth).map((text) => ({ text, style: LABEL_STYLE })) : []),
  ];
  if (!operator && lines.length === 0) return null;

  const operatorWidth = operator ? measureText(operator, OPERATOR_STYLE) + 14 : 0;
  const textWidth = lines.reduce((max, line) => Math.max(max, measureText(line.text, line.style)), 0) + 8;
  const textHeight = lines.length * 15 + (lines.length ? 2 : 0);
  const height = (operator ? 18 : 0) + textHeight;
  const top = route.mid.y - height / 2;
  const textTop = top + (operator ? 18 : 0);

  return (
    <g
      className={interactive ? "diagram-edge-label" : undefined}
      data-edge-id={edge.id}
      role={interactive ? "button" : undefined}
      tabIndex={interactive ? 0 : undefined}
      aria-label={interactive ? (edge.ariaLabel ?? [operator, edge.stereotype, edge.label].filter(Boolean).join(" ")) : undefined}
      style={{ opacity: dimmed ? DIMMED : edge.muted ? 0.6 : 1 }}
      onClick={(event) => {
        event.stopPropagation();
        onActivate(edge.id);
      }}
      onKeyDown={(event) => {
        if (!interactive || (event.key !== "Enter" && event.key !== " ")) return;
        event.preventDefault();
        event.stopPropagation();
        onActivate(edge.id);
      }}
    >
      {operator && (
        <>
          <rect
            x={route.mid.x - operatorWidth / 2}
            y={top}
            width={operatorWidth}
            height={18}
            rx={9}
            style={{ fill: "var(--diagram-box)", stroke: "var(--diagram-edge)", strokeWidth: 1 }}
          />
          <text x={route.mid.x} y={top + 12.8} style={{ ...fontStyle(OPERATOR_STYLE), fill: "var(--diagram-font)", textAnchor: "middle" }}>
            {operator}
          </text>
        </>
      )}
      {lines.length > 0 && (
        <rect
          x={route.mid.x - textWidth / 2}
          y={textTop}
          width={textWidth}
          height={textHeight}
          rx={3}
          style={{ fill: "var(--diagram-canvas)", opacity: 0.92 }}
        />
      )}
      {lines.map((line, index) => (
        <text
          key={index}
          x={route.mid.x}
          y={textTop + 12 + index * 15}
          style={{ ...fontStyle(line.style), fill: "var(--diagram-font-muted)", textAnchor: "middle" }}
        >
          {line.text}
        </text>
      ))}
    </g>
  );
});

/* ------------------------------------------------------------------ scene */

interface RoutedEdge {
  edge: DiagramEdge;
  route: EdgeRoute;
  color: string;
  colorIndex: number;
}

interface SceneHandlers {
  startNodeGesture: NodeItemProps["onPointerDown"];
  activateNode: (id: string) => void;
  openNode: (id: string) => void;
  nudgeNode: NodeItemProps["onNudge"];
  activateEdge: (id: string) => void;
  activateEdgeLabel: (id: string) => void;
}

interface SceneProps extends Pick<SysMLDiagramCanvasProps, "highlightedNodeIds" | "highlightedEdgeIds"> {
  placed: PlacedNode[];
  routed: RoutedEdge[];
  markerPrefix: string;
  selectedId: string | null;
  movable: boolean;
  labelsInteractive: boolean;
  handlers: SceneHandlers;
}

/** Memoised apart from the viewport, so panning and zooming only move the group. */
const Scene = memo(function Scene({
  placed,
  routed,
  markerPrefix,
  selectedId,
  highlightedNodeIds,
  highlightedEdgeIds,
  movable,
  labelsInteractive,
  handlers,
}: SceneProps) {
  const highlighting = Boolean(highlightedNodeIds || highlightedEdgeIds);
  const edgeDimmed = (edgeId: string) => highlighting && !highlightedEdgeIds?.has(edgeId);
  const renderNode = (item: PlacedNode) => {
    const frame = item.node.kind === "frame";
    return (
      <NodeItem
        key={item.node.id}
        placed={item}
        selected={item.node.id === selectedId || Boolean(item.node.selected)}
        dimmed={highlighting && !frame && !highlightedNodeIds?.has(item.node.id)}
        movable={movable && !frame && item.node.draggable !== false}
        onPointerDown={handlers.startNodeGesture}
        onActivate={handlers.activateNode}
        onOpen={handlers.openNode}
        onNudge={handlers.nudgeNode}
      />
    );
  };
  return (
    <>
      {placed.filter(({ node }) => node.kind === "frame").map(renderNode)}
      {routed.map(({ edge, route, color, colorIndex }) => (
        <EdgeItem
          key={edge.id}
          edge={edge}
          route={route}
          color={color}
          colorIndex={colorIndex}
          markerPrefix={markerPrefix}
          selected={edge.id === selectedId || Boolean(edge.selected)}
          dimmed={edgeDimmed(edge.id)}
          onActivate={handlers.activateEdge}
        />
      ))}
      {/* Below the symbols, so a label never covers node text. */}
      {routed.map(({ edge, route }) => (
        <EdgeLabel
          key={edge.id}
          edge={edge}
          route={route}
          dimmed={edgeDimmed(edge.id)}
          interactive={labelsInteractive}
          onActivate={handlers.activateEdgeLabel}
        />
      ))}
      {placed.filter(({ node }) => node.kind !== "frame").map(renderNode)}
    </>
  );
});

/* ---------------------------------------------------------------- minimap */

const MINIMAP: Size = { width: 168, height: 112 };

const MinimapNodes = memo(function MinimapNodes({
  placed,
  scale,
  offsetX,
  offsetY,
}: {
  placed: PlacedNode[];
  scale: number;
  offsetX: number;
  offsetY: number;
}) {
  return (
    <>
      {placed.map(({ node, measure, x, y }) => (
        <rect
          key={node.id}
          x={x * scale + offsetX}
          y={y * scale + offsetY}
          width={Math.max(1.5, measure.width * scale)}
          height={Math.max(1.5, measure.height * scale)}
          rx={1}
          className={node.kind === "frame" ? "diagram-minimap-frame" : "diagram-minimap-node"}
        />
      ))}
    </>
  );
});

function Minimap({
  placed,
  bounds,
  viewport,
  size,
  onCenter,
}: {
  placed: PlacedNode[];
  bounds: Rect;
  viewport: Viewport;
  size: Size;
  onCenter: (point: Point) => void;
}) {
  const scale = Math.min((MINIMAP.width - 16) / Math.max(1, bounds.width), (MINIMAP.height - 16) / Math.max(1, bounds.height));
  const offsetX = (MINIMAP.width - bounds.width * scale) / 2 - bounds.x * scale;
  const offsetY = (MINIMAP.height - bounds.height * scale) / 2 - bounds.y * scale;
  const center = (event: ReactPointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    onCenter({ x: (event.clientX - rect.left - offsetX) / scale, y: (event.clientY - rect.top - offsetY) / scale });
  };
  return (
    <svg
      className="diagram-minimap"
      width={MINIMAP.width}
      height={MINIMAP.height}
      aria-hidden="true"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        center(event);
      }}
      onPointerMove={(event) => event.buttons === 1 && center(event)}
    >
      <MinimapNodes placed={placed} scale={scale} offsetX={offsetX} offsetY={offsetY} />
      <rect
        className="diagram-minimap-view"
        x={(-viewport.x / viewport.zoom) * scale + offsetX}
        y={(-viewport.y / viewport.zoom) * scale + offsetY}
        width={(size.width / viewport.zoom) * scale}
        height={(size.height / viewport.zoom) * scale}
      />
    </svg>
  );
}

/* ----------------------------------------------------------------- canvas */

type Gesture =
  | { type: "pan"; pointerId: number; startX: number; startY: number; origin: Viewport; moved: boolean }
  | { type: "node"; pointerId: number; startX: number; startY: number; id: string; origin: Point; moved: boolean };

export function SysMLDiagramCanvas({
  nodes,
  edges,
  label,
  sceneKey = "",
  initialViewport,
  onViewportChange,
  selectedId = null,
  onSelect,
  onNodeOpen,
  onNodeMove,
  onEdgeLabelClick,
  onContextMenu,
  highlightedNodeIds,
  highlightedEdgeIds,
  showMinimap = false,
  showGrid = true,
  empty,
  children,
  svgRef,
  handleRef,
}: SysMLDiagramCanvasProps) {
  const id = useId().replace(/[^\w-]/g, "");
  const svgElement = useRef<SVGSVGElement | null>(null);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const [viewport, setViewportState] = useState<Viewport>(initialViewport ?? { x: 0, y: 0, zoom: 1 });
  const viewportRef = useRef(viewport);
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null);
  const [panning, setPanning] = useState(false);
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);

  useImperativeHandle(svgRef, () => svgElement.current as SVGSVGElement, []);

  const applyViewport = useCallback(
    (next: Viewport) => {
      viewportRef.current = next;
      setViewportState(next);
      onViewportChange?.(next);
    },
    [onViewportChange],
  );

  const placed = useMemo<PlacedNode[]>(
    () =>
      nodes
        .map((node) => ({
          node,
          measure: measureDiagramNode(node),
          x: drag?.id === node.id ? drag.x : node.x,
          y: drag?.id === node.id ? drag.y : node.y,
        }))
        // Frames sit behind their contents.
        .sort((a, b) => Number(b.node.kind === "frame") - Number(a.node.kind === "frame")),
    [nodes, drag],
  );
  const placedById = useMemo(() => new Map(placed.map((item) => [item.node.id, item])), [placed]);
  const bounds = useMemo(() => sceneBounds(placed, edges), [placed, edges]);

  const edgeColor = useCallback(
    (edge: DiagramEdge) => {
      if (edge.color) return edge.color;
      const source = placedById.get(edge.sourceId)?.node;
      const line = source && (source.kind === "sysml" || source.kind === "gsn") ? source.spec.colors?.line : undefined;
      return line ?? DEFAULT_EDGE_COLOR;
    },
    [placedById],
  );

  const { routed, colors } = useMemo(() => {
    const pairTotals = new Map<string, number>();
    const pairKey = (edge: DiagramEdge) => [edge.sourceId, edge.targetId].sort().join("\u0000");
    for (const edge of edges) pairTotals.set(pairKey(edge), (pairTotals.get(pairKey(edge)) ?? 0) + 1);

    const pairSeen = new Map<string, number>();
    const palette: string[] = [];
    const result: RoutedEdge[] = [];
    for (const edge of edges) {
      const source = placedById.get(edge.sourceId);
      const target = placedById.get(edge.targetId);
      if (!source || !target) continue;
      const key = pairKey(edge);
      const index = pairSeen.get(key) ?? 0;
      pairSeen.set(key, index + 1);

      const place = (item: PlacedNode) => ({
        ...item.measure.anchor,
        x: item.x + item.measure.anchor.x,
        y: item.y + item.measure.anchor.y,
      });
      const beingDragged = drag !== null && (drag.id === edge.sourceId || drag.id === edge.targetId);
      let route: EdgeRoute;
      if (edge.points && edge.points.length > 1 && !beingDragged) {
        route = polylineRoute(edge.points);
      } else if (edge.sourceId === edge.targetId) {
        route = selfLoopRoute(place(source), index);
      } else {
        // Flip by direction so A→B and B→A bow to opposite sides.
        const spread = (index - ((pairTotals.get(key) ?? 1) - 1) / 2) * 28;
        route = directRoute(place(source), place(target), edge.sourceId < edge.targetId ? spread : -spread);
      }
      const color = edgeColor(edge);
      let colorIndex = palette.indexOf(color);
      if (colorIndex < 0) colorIndex = palette.push(color) - 1;
      result.push({ edge, route, color, colorIndex });
    }
    return { routed: result, colors: palette };
  }, [edges, placedById, drag, edgeColor]);

  /* ---- viewport ---- */

  const fit = useCallback(() => {
    if (!bounds || size.width === 0 || size.height === 0) return;
    const margin = 40;
    const zoom = clampZoom(
      Math.min(1, (size.width - margin * 2) / Math.max(1, bounds.width), (size.height - margin * 2) / Math.max(1, bounds.height)),
    );
    applyViewport({
      zoom,
      x: size.width / 2 - (bounds.x + bounds.width / 2) * zoom,
      y: size.height / 2 - (bounds.y + bounds.height / 2) * zoom,
    });
  }, [bounds, size, applyViewport]);

  const zoomAt = useCallback(
    (nextZoom: number, focus?: Point) => {
      const current = viewportRef.current;
      const zoom = clampZoom(nextZoom);
      const point = focus ?? { x: size.width / 2, y: size.height / 2 };
      const ratio = zoom / current.zoom;
      applyViewport({ zoom, x: point.x - (point.x - current.x) * ratio, y: point.y - (point.y - current.y) * ratio });
    },
    [size, applyViewport],
  );

  const centerOnPoint = useCallback(
    (point: Point) => {
      const { zoom } = viewportRef.current;
      applyViewport({ zoom, x: size.width / 2 - point.x * zoom, y: size.height / 2 - point.y * zoom });
    },
    [size, applyViewport],
  );

  useImperativeHandle(
    handleRef,
    () => ({
      fit,
      zoomTo: (zoom) => zoomAt(zoom),
      centerOn: (nodeId) => {
        const item = placedById.get(nodeId);
        if (item) centerOnPoint({ x: item.x + item.measure.width / 2, y: item.y + item.measure.height / 2 });
      },
      getViewport: () => viewportRef.current,
      setViewport: applyViewport,
    }),
    [fit, zoomAt, centerOnPoint, placedById, applyViewport],
  );

  useLayoutEffect(() => {
    const svg = svgElement.current;
    if (!svg) return;
    const update = () => setSize({ width: svg.clientWidth, height: svg.clientHeight });
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);

  // Fit each scene once, when both its nodes and the canvas size are known.
  const fittedScene = useRef<string | null>(null);
  const sceneReady = size.width > 0 && nodes.length > 0;
  useEffect(() => {
    if (!sceneReady || fittedScene.current === sceneKey) return;
    const restore = fittedScene.current === null && initialViewport;
    fittedScene.current = sceneKey;
    if (!restore) fit();
  }, [sceneReady, sceneKey, fit, initialViewport]);

  // React attaches wheel listeners passively, which cannot stop page scroll.
  useEffect(() => {
    const svg = svgElement.current;
    if (!svg) return;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (event.shiftKey) {
        const current = viewportRef.current;
        applyViewport({ ...current, x: current.x - (event.deltaX || event.deltaY) });
        return;
      }
      const rect = svg.getBoundingClientRect();
      const step = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      // Pinch gestures arrive as ctrl+wheel with much smaller deltas.
      const factor = Math.exp(-step * (event.ctrlKey ? 0.01 : 0.0015));
      zoomAt(viewportRef.current.zoom * factor, { x: event.clientX - rect.left, y: event.clientY - rect.top });
    };
    svg.addEventListener("wheel", handleWheel, { passive: false });
    return () => svg.removeEventListener("wheel", handleWheel);
  }, [zoomAt, applyViewport]);

  /* ---- pointer ---- */

  const latest = useRef({ nodes, onSelect, onNodeOpen, onNodeMove, onEdgeLabelClick });
  useLayoutEffect(() => {
    latest.current = { nodes, onSelect, onNodeOpen, onNodeMove, onEdgeLabelClick };
  });

  const startNodeGesture = useCallback((event: ReactPointerEvent<SVGGElement>, nodeId: string) => {
    if (event.button !== 0) return;
    const node = latest.current.nodes.find((item) => item.id === nodeId);
    if (!node || !latest.current.onNodeMove || node.draggable === false || node.kind === "frame") return;
    event.stopPropagation();
    suppressClick.current = false;
    gesture.current = {
      type: "node",
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      id: nodeId,
      origin: { x: node.x, y: node.y },
      moved: false,
    };
  }, []);

  const startPan = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.button !== 0 && event.button !== 1) return;
    suppressClick.current = false;
    gesture.current = {
      type: "pan",
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      origin: viewportRef.current,
      moved: false,
    };
  };

  const moveGesture = (event: ReactPointerEvent<SVGSVGElement>) => {
    const active = gesture.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const dx = event.clientX - active.startX;
    const dy = event.clientY - active.startY;
    if (!active.moved) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      active.moved = true;
      suppressClick.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      if (active.type === "pan") setPanning(true);
    }
    if (active.type === "pan") {
      applyViewport({ ...active.origin, x: active.origin.x + dx, y: active.origin.y + dy });
    } else {
      const { zoom } = viewportRef.current;
      setDrag({ id: active.id, x: active.origin.x + dx / zoom, y: active.origin.y + dy / zoom });
    }
  };

  const endGesture = (event: ReactPointerEvent<SVGSVGElement>, cancelled: boolean) => {
    const active = gesture.current;
    if (!active || active.pointerId !== event.pointerId) return;
    gesture.current = null;
    setPanning(false);
    // The click that follows a drag fires before this; keyboard activation after it must not be swallowed.
    setTimeout(() => {
      suppressClick.current = false;
    }, 0);
    if (active.type === "node" && active.moved) {
      if (!cancelled) {
        const { zoom } = viewportRef.current;
        onNodeMove?.(active.id, {
          x: Math.round(active.origin.x + (event.clientX - active.startX) / zoom),
          y: Math.round(active.origin.y + (event.clientY - active.startY) / zoom),
        });
      }
      setDrag(null);
    }
  };

  const activateNode = useCallback((nodeId: string) => {
    if (!suppressClick.current) latest.current.onSelect?.({ type: "node", id: nodeId });
  }, []);
  const activateEdge = useCallback((edgeId: string) => {
    if (!suppressClick.current) latest.current.onSelect?.({ type: "edge", id: edgeId });
  }, []);
  const activateEdgeLabel = useCallback((edgeId: string) => {
    if (suppressClick.current) return;
    latest.current.onSelect?.({ type: "edge", id: edgeId });
    latest.current.onEdgeLabelClick?.(edgeId);
  }, []);
  const openNode = useCallback((nodeId: string) => latest.current.onNodeOpen?.(nodeId), []);
  const nudgeNode = useCallback((nodeId: string, dx: number, dy: number) => {
    const node = latest.current.nodes.find((item) => item.id === nodeId);
    if (node) latest.current.onNodeMove?.(nodeId, { x: node.x + dx, y: node.y + dy });
  }, []);

  const handlers = useMemo<SceneHandlers>(
    () => ({ startNodeGesture, activateNode, openNode, nudgeNode, activateEdge, activateEdgeLabel }),
    [startNodeGesture, activateNode, openNode, nudgeNode, activateEdge, activateEdgeLabel],
  );

  const handleContextMenu = (event: ReactMouseEvent<SVGSVGElement>) => {
    if (!onContextMenu) return;
    event.preventDefault();
    const element = event.target as Element;
    const nodeId = element.closest("[data-node-id]")?.getAttribute("data-node-id");
    const edgeId = element.closest("[data-edge-id]")?.getAttribute("data-edge-id");
    const rect = event.currentTarget.getBoundingClientRect();
    const current = viewportRef.current;
    onContextMenu({
      target: nodeId ? { type: "node", id: nodeId } : edgeId ? { type: "edge", id: edgeId } : { type: "canvas" },
      clientX: event.clientX,
      clientY: event.clientY,
      scene: {
        x: (event.clientX - rect.left - current.x) / current.zoom,
        y: (event.clientY - rect.top - current.y) / current.zoom,
      },
    });
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    // Overlaid inputs keep their own keys.
    if ((event.target as Element).closest("input, textarea, select")) return;
    const current = viewportRef.current;
    if (event.key === "+" || event.key === "=") zoomAt(current.zoom * 1.2);
    else if (event.key === "-") zoomAt(current.zoom / 1.2);
    else if (event.key === "0") fit();
    else if (event.key === "Escape") {
      if (selectedId === null) return;
      onSelect?.({ type: "canvas" });
    } else if (NUDGE[event.key]) {
      const [dx, dy] = NUDGE[event.key];
      applyViewport({ ...current, x: current.x - dx * 5, y: current.y - dy * 5 });
    } else return;
    event.preventDefault();
  };

  const gridStep = viewport.zoom < 0.5 ? 80 : 20;

  return (
    <div className="diagram" onKeyDown={handleKeyDown}>
      <svg
        ref={svgElement}
        className="diagram-svg"
        data-panning={panning || undefined}
        data-scene-bounds={bounds ? `${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}` : undefined}
        role="group"
        aria-label={label}
        tabIndex={0}
        onPointerDown={startPan}
        onPointerMove={moveGesture}
        onPointerUp={(event) => endGesture(event, false)}
        onPointerCancel={(event) => endGesture(event, true)}
        onClick={() => {
          if (!suppressClick.current) onSelect?.({ type: "canvas" });
        }}
        onContextMenu={handleContextMenu}
      >
        <defs>
          <SysMLMarkers prefix={id} colors={colors} />
        </defs>
        {showGrid && (
          <g data-export="omit">
            <pattern
              id={`${id}-grid`}
              width={gridStep}
              height={gridStep}
              patternUnits="userSpaceOnUse"
              patternTransform={`translate(${viewport.x} ${viewport.y}) scale(${viewport.zoom})`}
            >
              <circle cx={1} cy={1} r={1 / Math.max(viewport.zoom, 0.4)} style={{ fill: "var(--diagram-grid)" }} />
            </pattern>
            <rect width="100%" height="100%" fill={`url(#${id}-grid)`} />
          </g>
        )}
        <g data-scene transform={`translate(${viewport.x} ${viewport.y}) scale(${viewport.zoom})`}>
          <Scene
            placed={placed}
            routed={routed}
            markerPrefix={id}
            selectedId={selectedId}
            highlightedNodeIds={highlightedNodeIds}
            highlightedEdgeIds={highlightedEdgeIds}
            movable={Boolean(onNodeMove)}
            labelsInteractive={Boolean(onEdgeLabelClick)}
            handlers={handlers}
          />
        </g>
      </svg>

      {nodes.length === 0 && empty && <div className="diagram-empty">{empty}</div>}
      {children}

      <div className="diagram-controls" role="group" aria-label="Zoom">
        <button type="button" className="ui-icon-button" aria-label="Zoom out" title="Zoom out" onClick={() => zoomAt(viewport.zoom / 1.2)}>
          <Minus size={14} strokeWidth={1.5} />
        </button>
        <button type="button" className="diagram-zoom" title="Actual size" onClick={() => zoomAt(1)}>
          {Math.round(viewport.zoom * 100)}%
        </button>
        <button type="button" className="ui-icon-button" aria-label="Zoom in" title="Zoom in" onClick={() => zoomAt(viewport.zoom * 1.2)}>
          <Plus size={14} strokeWidth={1.5} />
        </button>
        <span className="diagram-controls-rule" />
        <button type="button" className="ui-icon-button" aria-label="Fit to view" title="Fit to view" onClick={fit}>
          <Maximize size={14} strokeWidth={1.5} />
        </button>
      </div>
      {showMinimap && bounds && (
        <Minimap placed={placed} bounds={bounds} viewport={viewport} size={size} onCenter={centerOnPoint} />
      )}
    </div>
  );
}
