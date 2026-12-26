import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  measureDiagramNode,
  quoteName,
  renderSvgToPng,
  serializeDiagramSvg,
  type DiagramCanvasHandle,
  type DiagramEdge,
  type DiagramEdgeKind,
  type DiagramNode,
  type NodeBadge,
  type Point,
  type Rect,
  type Size,
  type SysMLCompartment,
  type SysMLFeatureRow,
  type Viewport,
} from "@/components/sysml";
import type { ToolExportOption } from "@/components/shell/ToolShell";
import { createLayoutRunner, type LayoutDirection } from "@/domain/elkLayout";
import { NODE_SCHEMA, relationshipRule } from "@/domain/schema";
import { downloadText } from "@/domain/sysmlFormat";
import { useWorkspaceStore } from "@/store/useWorkspaceStore";
import type { CoreNode, CoreRelationship, NodeLabel } from "@/types/models";
import { isStaged } from "./draft";
import { errorText } from "./session";

/* ------------------------------------------------------------------ nodes */

/** `OSILayer` → `osiLayer`, as in the backend's G2M text. */
export const attributeName = (key: string) => key.replace(/^[A-Z]+(?=[A-Z][a-z])|^[A-Z]/, (head) => head.toLowerCase());

const ENUM_KIND: Record<string, string> = {
  VMethod: "VMethodKind",
  VStatus: "VStatusKind",
  TransitionKind: "TransitionKind",
  RelationshipNature: "RelationshipNatureKind",
  Directionality: "DirectionalityKind",
  FlowDirectionality: "DirectionalityKind",
};

/** Set properties as `name = value` feature rows; unset ones are omitted, as in the text. */
export function attributeRows(properties: Record<string, unknown>, keys: readonly string[]): SysMLFeatureRow[] {
  return keys.flatMap((key) => {
    const value = properties[key];
    if (value === null || value === undefined || value === "") return [];
    if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") return [];
    return [{ name: attributeName(key), value: ENUM_KIND[key] ? `${ENUM_KIND[key]}::${value}` : value }];
  });
}

const STATEMENT: Partial<Record<NodeLabel, string>> = {
  Requirement: "RStatement",
  Constraint: "CStatement",
  Validation: "VStatement",
  Verification: "Procedure",
  UseCase: "UCStatement",
};

/** `doc` body: the type's statement, else a description that adds to the name. */
export function docOf(node: CoreNode): string | null {
  const key = STATEMENT[node.label];
  if (key) return typeof node.properties[key] === "string" ? (node.properties[key] as string) || null : null;
  return node.shortDescription && node.shortDescription !== node.name ? node.shortDescription : null;
}

export interface CardOptions {
  id?: string;
  doc?: boolean;
  attributes?: readonly string[];
  compartments?: SysMLCompartment[];
  badges?: NodeBadge[];
  ordinal?: number | null;
  hideHid?: boolean;
  hideName?: boolean;
  hideType?: boolean;
  muted?: boolean;
  emphasized?: boolean;
  maxWidth?: number;
}

/** Native card for a Core node: stereotype, `<'HID'> 'Name'`, then compartments. */
export function cardNode(node: CoreNode, options: CardOptions = {}): DiagramNode {
  const notation = NODE_SCHEMA[node.label];
  const staged = isStaged(node.hid);
  return {
    id: options.id ?? node.hid,
    kind: "sysml",
    x: 0,
    y: 0,
    muted: options.muted,
    emphasized: options.emphasized,
    ariaLabel: `${notation.displayName} ${staged ? "" : node.hid} ${node.name}`,
    spec: {
      notation: options.hideType ? { ...notation, stereotype: "" } : notation,
      hid: options.hideHid || staged ? null : node.hid,
      name: options.hideName ? null : node.name,
      // KerML classifiers (behavior, struct) are sharp-cornered; features are rounded.
      form: /^«(behavior|struct)/.test(notation.stereotype) ? "definition" : "usage",
      doc: options.doc ? docOf(node) : null,
      attributes: options.attributes ? attributeRows(node.properties, options.attributes) : undefined,
      compartments: options.compartments,
      badges: options.badges,
      ordinal: options.ordinal,
      staged,
      colors: { border: `var(--${notation.accentToken})` },
      maxWidth: options.maxWidth ?? 260,
    },
  };
}

export const frameTitle = (node: CoreNode) =>
  isStaged(node.hid) ? quoteName(node.name) : `<${quoteName(node.hid)}> ${quoteName(node.name)}`;

/* ------------------------------------------------------------------ edges */

export interface SceneEdge extends DiagramEdge {
  /** Drawn target-to-source of the stored relationship; layout keeps the stored direction. */
  reversed?: boolean;
}

interface EdgeStyle {
  kind: DiagramEdgeKind;
  stereotype?: string;
  reversed?: boolean;
}

const EDGE_STYLE: Record<string, EdgeStyle> = {
  VERIFIED_BY: { kind: "directed", stereotype: "«verify»", reversed: true },
  ALLOCATED_TO: { kind: "directed", stereotype: "«allocate»" },
  FLOWS_TO_FUNCTION: { kind: "succession-flow", stereotype: "«succession flow»" },
  FLOWS_TO_INTERFACE: { kind: "succession-flow", stereotype: "«succession flow»" },
  CONNECTS: { kind: "binding" },
  PARTICIPATES_IN: { kind: "connection" },
  TRANSITIONS_TO: { kind: "transition" },
  INCLUDES: { kind: "directed", stereotype: "«perform»" },
  INVOLVES: { kind: "dependency", stereotype: "«dependency» #involves" },
  INCLUDES_UC: { kind: "dependency", stereotype: "«include»" },
  EXTENDS: { kind: "dependency", stereotype: "«extend»" },
  CONTAINS: { kind: "dependency", stereotype: "«expose»" },
};

function styleOf(rel: CoreRelationship): EdgeStyle {
  if (rel.type === "PARENTS")
    return rel.sourceLabel === "Requirement" ? { kind: "dependency", stereotype: "«dependency» #parents" } : { kind: "composition" };
  if (EDGE_STYLE[rel.type]) return EDGE_STYLE[rel.type];
  const stereotype = relationshipRule(rel.type, rel.sourceLabel, rel.targetLabel)?.stereotype;
  if (stereotype === "«owning membership»")
    return { kind: NODE_SCHEMA[rel.sourceLabel].shape === "package" ? "membership" : "composition" };
  return { kind: "directed", stereotype };
}

/** Clause 8.2.3 connector for a Core relationship; KerML connectors keep their typed label. */
export function relationshipEdge(rel: CoreRelationship, extra: Partial<SceneEdge> = {}): SceneEdge {
  const { reversed, ...style } = styleOf(rel);
  return {
    id: rel.id,
    sourceId: reversed ? rel.targetHID : rel.sourceHID,
    targetId: reversed ? rel.sourceHID : rel.targetHID,
    reversed,
    ariaLabel: `${rel.sourceHID} ${rel.type} ${rel.targetHID}`,
    ...style,
    ...extra,
  };
}

/* ----------------------------------------------------------------- layout */

export type Positions = Record<string, Point>;

export interface AutoLayoutOptions {
  nodes: DiagramNode[];
  edges: SceneEdge[];
  direction?: LayoutDirection;
  /** Identifies the scene; a new key refits the view. */
  sceneKey: string;
  /** Extra room between layers for edge labels. */
  gap?: number;
  /** Extra room beside each node, which spreads parallel edges so their labels stay apart. */
  lane?: number;
  /** User-placed nodes. */
  pinned?: Positions;
}

interface LaidOut {
  sceneKey: string;
  positions: Positions;
  routes: Record<string, Point[]>;
}

const LEAD = 24;

/** Carries an end from the padded box in to the card, stepping across to the card's own side just before it. */
function inward(end: Point, box: Rect | undefined, shift: Point, direction: LayoutDirection): Point[] {
  if (!box || (!shift.x && !shift.y)) return [end];
  const across = (value: number, start: number, extent: number, pad: number) =>
    start + pad + ((value - start) * (extent - 2 * pad)) / extent;
  if (direction === "RIGHT") {
    const side = end.x > box.x + box.width / 2 ? 1 : -1;
    const card = { x: end.x - side * shift.x, y: across(end.y, box.y, box.height, shift.y) };
    return Math.abs(card.y - end.y) < 1 ? [card] : [card, { x: card.x + side * LEAD, y: end.y }];
  }
  const side = end.y > box.y + box.height / 2 ? 1 : -1;
  const card = { x: across(end.x, box.x, box.width, shift.x), y: end.y - side * shift.y };
  return Math.abs(card.x - end.x) < 1 ? [card] : [card, { x: end.x, y: card.y + side * LEAD }];
}

/** ELK Layered placement. Nodes appear once placed, so a card never flashes at the origin. */
export function useAutoLayout({ nodes, edges, direction = "DOWN", sceneKey, gap = 0, lane = 0, pinned }: AutoLayoutOptions) {
  const runner = useRef<ReturnType<typeof createLayoutRunner> | null>(null);
  const [result, setResult] = useState<LaidOut | null>(null);
  const [error, setError] = useState<string | null>(null);

  const input = useMemo(() => {
    const ids = new Set(nodes.map((node) => node.id));
    return JSON.stringify({
      nodes: nodes.map((node) => {
        const { width, height } = measureDiagramNode(node);
        return direction === "RIGHT" ? { id: node.id, width: width + gap, height: height + lane } : { id: node.id, width: width + lane, height: height + gap };
      }),
      edges: edges
        .filter((edge) => ids.has(edge.sourceId) && ids.has(edge.targetId))
        .map(({ id, sourceId, targetId, reversed }) =>
          reversed ? { id, source: targetId, target: sourceId } : { id, source: sourceId, target: targetId },
        ),
    });
  }, [nodes, edges, gap, lane, direction]);

  useEffect(() => {
    let live = true;
    runner.current ??= createLayoutRunner();
    const { nodes: boxes, edges: links } = JSON.parse(input);
    runner.current.run(boxes, links, direction).then(
      (layout) => {
        if (!live || !layout) return;
        const shift = direction === "RIGHT" ? { x: gap / 2, y: lane / 2 } : { x: lane / 2, y: gap / 2 };
        const box = new Map((boxes as Array<{ id: string } & Size>).map((item) => [item.id, { ...item, ...layout.positions[item.id] }]));
        setError(null);
        setResult({
          sceneKey,
          positions: Object.fromEntries(
            Object.entries(layout.positions).map(([id, { x, y }]) => [id, { x: Math.round(x + shift.x), y: Math.round(y + shift.y) }]),
          ),
          routes: Object.fromEntries(
            (layout.edges ?? []).flatMap(({ id, sections, sources, targets }) =>
              sections?.length === 1 && sources[0] !== targets[0]
                ? [
                      [
                        id,
                        [
                          ...inward(sections[0].startPoint, box.get(sources[0]), shift, direction),
                          ...(sections[0].bendPoints ?? []),
                          ...inward(sections[0].endPoint, box.get(targets[0]), shift, direction).reverse(),
                        ],
                      ],
                    ]
                : [],
            ),
          ),
        });
      },
      (cause) => live && setError(errorText(cause)),
    );
    return () => {
      live = false;
    };
  }, [input, direction, gap, lane, sceneKey]);
  useEffect(
    () => () => {
      runner.current?.dispose();
      runner.current = null;
    },
    [],
  );

  const current = result?.sceneKey === sceneKey ? result : null;
  const placed = useMemo(() => {
    const at = (id: string) => (current ? (pinned?.[id] ?? current.positions[id]) : undefined);
    return nodes.flatMap((node) => {
      const point = at(node.id);
      return point ? [{ ...node, ...point }] : [];
    });
  }, [nodes, pinned, current]);
  const routed = useMemo(() => {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    // ELK routes end on the bounding box, which only a plain rectangle fills.
    const boxed = (id: string) => {
      const node = byId.get(id);
      const placed = current?.positions[id];
      const pin = pinned?.[id];
      if (!node || !placed || (pin && Math.hypot(pin.x - placed.x, pin.y - placed.y) > 1)) return false;
      const { width, height, anchor } = measureDiagramNode(node);
      return anchor.type === "rect" && anchor.width === width && anchor.height === height;
    };
    return edges.map((edge) => {
      if (edge.points) return edge;
      const points = current?.routes[edge.id];
      if (!points || !boxed(edge.sourceId) || !boxed(edge.targetId)) return edge;
      return { ...edge, points: edge.reversed ? [...points].reverse() : points };
    });
  }, [edges, nodes, pinned, current]);

  return { nodes: placed, edges: routed, sceneKey: current?.sceneKey ?? "", busy: !current && nodes.length > 0 && !error, error };
}

/** Drag positions for diagrams whose layout is not persisted; cleared with the scene. */
export function useLocalPositions(sceneKey: string) {
  const [state, setState] = useState<{ sceneKey: string; positions: Positions }>({ sceneKey, positions: {} });
  const positions = state.sceneKey === sceneKey ? state.positions : undefined;
  const move = (id: string, point: Point) =>
    setState((current) => ({
      sceneKey,
      positions: { ...(current.sceneKey === sceneKey ? current.positions : {}), [id]: point },
    }));
  return { positions, move, reset: () => setState({ sceneKey, positions: {} }) };
}

/** Centres the launch focus once its card is first placed. */
export function useCenterOnce(canvas: RefObject<DiagramCanvasHandle | null>, id: string | null, nodes: DiagramNode[]) {
  const pending = useRef(id);
  const ready = pending.current !== null && nodes.some((node) => node.id === pending.current);
  useEffect(() => {
    if (!ready || !pending.current) return;
    canvas.current?.centerOn(pending.current);
    pending.current = null;
  }, [ready, canvas]);
}

/* ------------------------------------------------------- persisted layout */

export interface StoredLayout {
  schemaVersion: string;
  layoutTimestamp: string;
  viewport?: { centerX: number; centerY: number; zoom: number };
  /** Card sizes are recorded when a layout is arranged on the canvas; imported ones lack them. */
  nodes: Array<{ hid: string; label: string; x: number; y: number; width?: number; height?: number }>;
  edges: Array<{ sourceId: string; targetId: string; type: string; points?: Point[] }>;
  [key: string]: unknown;
}

export function readLayout(value: unknown): StoredLayout | null {
  if (typeof value !== "string" || !value) return null;
  try {
    const data = JSON.parse(value);
    return data && Array.isArray(data.nodes) ? data : null;
  } catch {
    return null;
  }
}

const layoutPositions = (layout: StoredLayout | null): Positions =>
  Object.fromEntries(
    (layout?.nodes ?? []).filter(({ x, y }) => Number.isFinite(x) && Number.isFinite(y)).map(({ hid, x, y }) => [hid, { x, y }]),
  );

/** True if any two cards cover each other enough to hide text: the layout predates their present size. */
function layoutCollides(positions: Positions, sizes: Map<string, Size>): boolean {
  const rects: Rect[] = Object.entries(positions).flatMap(([id, point]) => {
    const size = sizes.get(id);
    return size ? [{ ...point, ...size }] : [];
  });
  return rects.some((a, index) =>
    rects.slice(index + 1).some((b) => {
      const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
      const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
      return width > 0 && height > 0 && width * height > 0.25 * Math.min(a.width * a.height, b.width * b.height);
    }),
  );
}

/** True if a direct line between two cards runs behind a third, which reads as a false connection. */
function crossesCards(positions: Positions, sizes: Map<string, Size>, edges: DiagramEdge[]): boolean {
  const rects = [...sizes].flatMap(([id, size]) => (positions[id] ? [{ id, ...positions[id], ...size }] : []));
  const byId = new Map(rects.map((rect) => [rect.id, rect]));
  return edges.some(({ sourceId, targetId }) => {
    const [a, b] = [byId.get(sourceId), byId.get(targetId)];
    if (!a || !b) return false;
    const from = { x: a.x + a.width / 2, y: a.y + a.height / 2 };
    const to = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    return rects.some((rect) => {
      if (rect === a || rect === b) return false;
      // Liang–Barsky clip of the segment against the card.
      let [enter, leave] = [0, 1];
      for (const [start, delta, low, high] of [
        [from.x, to.x - from.x, rect.x + 6, rect.x + rect.width - 6],
        [from.y, to.y - from.y, rect.y + 6, rect.y + rect.height - 6],
      ]) {
        if (!delta) {
          if (start < low || start > high) return false;
          continue;
        }
        const [t0, t1] = [(low - start) / delta, (high - start) / delta];
        enter = Math.max(enter, Math.min(t0, t1));
        leave = Math.min(leave, Math.max(t0, t1));
      }
      return enter < leave;
    });
  });
}

/** Stored positions, or null when the picture has to be laid out afresh. */
export function usablePositions(layout: StoredLayout | null, sizes: Map<string, Size>, edges: DiagramEdge[]): Positions | null {
  const positions = layoutPositions(layout);
  const drawn = Object.fromEntries(Object.entries(positions).filter(([id]) => sizes.has(id)));
  if (!Object.keys(drawn).length || layoutCollides(drawn, sizes)) return null;
  const arranged = layout?.nodes.every((node) => node.width);
  return arranged || !crossesCards(drawn, sizes, edges) ? positions : null;
}

export const routeKey = (sourceId: string, targetId: string, type: string) => `${sourceId}|${targetId}|${type}`;

/** Stored connector routes whose cards still have the size they were routed to. */
export function storedRoutes(layout: StoredLayout | null, sizes: Map<string, Size>): Map<string, Point[]> {
  const intact = new Set(
    (layout?.nodes ?? []).filter(({ hid, width, height }) => sizes.get(hid)?.width === width && sizes.get(hid)?.height === height).map(({ hid }) => hid),
  );
  return new Map(
    (layout?.edges ?? []).flatMap(({ sourceId, targetId, type, points }) =>
      points && points.length > 1 && intact.has(sourceId) && intact.has(targetId) ? [[routeKey(sourceId, targetId, type), points]] : [],
    ),
  );
}

/** Stored positions first; nodes the layout does not know go in rows beneath it. */
export function completePositions(stored: Positions, sizes: Map<string, Size>): Positions {
  const known = [...sizes].filter(([id]) => stored[id]);
  const result: Positions = Object.fromEntries(known.map(([id]) => [id, stored[id]]));
  if (!known.length) return result;
  const left = Math.min(...known.map(([id]) => stored[id].x));
  let x = left;
  let y = Math.max(...known.map(([id, size]) => stored[id].y + size.height)) + 48;
  let row = 0;
  for (const [id, size] of sizes) {
    if (stored[id]) continue;
    if (x > left && x + size.width > left + 960) {
      x = left;
      y += row + 32;
      row = 0;
    }
    result[id] = { x, y };
    x += size.width + 40;
    row = Math.max(row, size.height);
  }
  return result;
}

/** Scene point at the middle of the view, as stored with a layout. */
export function storedViewport(svg: SVGSVGElement | null, viewport: Viewport | null, bounds: Rect | null): StoredLayout["viewport"] {
  const size = svg?.getBoundingClientRect();
  if (size?.width && viewport)
    return {
      centerX: Math.round((size.width / 2 - viewport.x) / viewport.zoom),
      centerY: Math.round((size.height / 2 - viewport.y) / viewport.zoom),
      zoom: viewport.zoom,
    };
  return bounds ? { centerX: bounds.x + bounds.width / 2, centerY: bounds.y + bounds.height / 2, zoom: 1 } : undefined;
}

/** Bounding rectangle of placed nodes, for a surrounding frame. */
export function boundsOf(nodes: DiagramNode[]): Rect | null {
  if (!nodes.length) return null;
  const rects = nodes.map((node) => ({ x: node.x, y: node.y, ...measureDiagramNode(node) }));
  const x = Math.min(...rects.map((rect) => rect.x));
  const y = Math.min(...rects.map((rect) => rect.y));
  return {
    x,
    y,
    width: Math.max(...rects.map((rect) => rect.x + rect.width)) - x,
    height: Math.max(...rects.map((rect) => rect.y + rect.height)) - y,
  };
}

/* ---------------------------------------------------------------- exports */

function saveBlob(blob: Blob, filename: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export const fileName = (...parts: string[]) =>
  parts
    .filter(Boolean)
    .join("-")
    .replace(/[^\w.-]+/g, "_");

export function diagramExports(svg: RefObject<SVGSVGElement | null>, title: string, enabled: boolean): ToolExportOption[] {
  const run = (format: "svg" | "png", scope: "full" | "viewport") => async () => {
    if (!svg.current) return;
    try {
      const markup = serializeDiagramSvg(svg.current, { scope, title });
      const name = fileName(title, scope === "viewport" ? "viewport" : "");
      if (format === "svg") downloadText(markup, `${name}.svg`, "image/svg+xml;charset=utf-8");
      else saveBlob(await renderSvgToPng(markup), `${name}.png`);
    } catch (cause) {
      useWorkspaceStore.getState().toast(errorText(cause), "error");
    }
  };
  return (["svg", "png"] as const).flatMap((format) =>
    (["full", "viewport"] as const).map((scope) => ({
      id: `${format}-${scope}`,
      label: `${format.toUpperCase()} ${scope === "full" ? "full diagram" : "viewport"}`,
      disabled: !enabled,
      onRun: () => void run(format, scope)(),
    })),
  );
}
