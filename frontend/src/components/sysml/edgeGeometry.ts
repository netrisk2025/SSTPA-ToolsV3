import type { AnchorOutline, DiagramEdgeKind, Point } from "./diagramTypes";

export type MarkerId =
  | "diamond-filled"
  | "diamond-hollow"
  | "plus-circle"
  | "triangle-hollow"
  | "triangle-typing"
  | "triangle-reference"
  | "triangle-redefinition"
  | "arrow-open"
  | "arrow-filled"
  | "arrow-hollow";

export interface EdgeNotation {
  dashed?: boolean;
  start?: MarkerId;
  end?: MarkerId;
}

/** SysML v2.0 Clause 8.2.3 line styles and ends; GSN v3 for the last two. */
export const EDGE_NOTATION: Record<DiagramEdgeKind, EdgeNotation> = {
  composition: { start: "diamond-filled" },
  reference: { start: "diamond-hollow" },
  membership: { start: "plus-circle" },
  specialization: { end: "triangle-hollow" },
  subsetting: { end: "triangle-hollow" },
  definition: { end: "triangle-typing" },
  "reference-subsetting": { end: "triangle-reference" },
  redefinition: { end: "triangle-redefinition" },
  dependency: { dashed: true, end: "arrow-open" },
  succession: { dashed: true, end: "arrow-open" },
  transition: { end: "arrow-open" },
  directed: { end: "arrow-open" },
  flow: { end: "arrow-filled" },
  "succession-flow": { dashed: true, end: "arrow-filled" },
  message: { end: "arrow-open" },
  connection: {},
  binding: {},
  annotation: { dashed: true },
  "gsn-support": { end: "arrow-filled" },
  "gsn-context": { end: "arrow-hollow" },
};

export interface EdgeRoute {
  d: string;
  mid: Point;
  /** Width a label may take at `mid` without reaching the end symbols. */
  labelWidth: number;
}

const centreOf = (outline: AnchorOutline): Point => ({
  x: outline.x + outline.width / 2,
  y: outline.y + outline.height / 2,
});

/** Where the ray from the outline's centre towards `towards` crosses it. */
export function clipToOutline(outline: AnchorOutline, towards: Point): Point {
  const centre = centreOf(outline);
  const dx = towards.x - centre.x;
  const dy = towards.y - centre.y;
  if (dx === 0 && dy === 0) return centre;
  const halfWidth = outline.width / 2;
  const halfHeight = outline.height / 2;
  let scale: number;
  if (outline.type === "ellipse") {
    scale = 1 / Math.hypot(dx / halfWidth, dy / halfHeight);
  } else {
    // Sides lean by `skew` over the full height; zero for a rectangle.
    const skew = outline.type === "parallelogram" ? (outline.skew ?? 0) : 0;
    const across = Math.abs(dx + (dy * skew) / outline.height);
    scale = Math.min(across ? (halfWidth - skew / 2) / across : Infinity, dy ? halfHeight / Math.abs(dy) : Infinity);
  }
  return { x: centre.x + dx * scale, y: centre.y + dy * scale };
}

const round = (value: number) => Math.round(value * 100) / 100;

const LABEL_MAX = 200;
/** Fits `«succession` so guillemet labels wrap at the space, not mid-word. */
const LABEL_MIN = 76;

/** Mostly vertical runs leave the sides free; horizontal ones only the gap itself. */
function labelRoom(from: Point, to: Point): number {
  const dx = Math.abs(to.x - from.x);
  return dx > Math.abs(to.y - from.y) ? Math.min(LABEL_MAX, Math.max(LABEL_MIN, dx - 16)) : LABEL_MAX;
}

/** Polyline with softened bends, plus the point halfway along it. */
export function polylineRoute(points: Point[], radius = 6): EdgeRoute {
  let d = `M${round(points[0].x)} ${round(points[0].y)}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const previous = points[i - 1];
    const corner = points[i];
    const next = points[i + 1];
    const inLength = Math.hypot(corner.x - previous.x, corner.y - previous.y);
    const outLength = Math.hypot(next.x - corner.x, next.y - corner.y);
    const r = Math.min(radius, inLength / 2, outLength / 2);
    if (r < 0.5) {
      d += `L${round(corner.x)} ${round(corner.y)}`;
      continue;
    }
    const from = { x: corner.x + ((previous.x - corner.x) * r) / inLength, y: corner.y + ((previous.y - corner.y) * r) / inLength };
    const to = { x: corner.x + ((next.x - corner.x) * r) / outLength, y: corner.y + ((next.y - corner.y) * r) / outLength };
    d += `L${round(from.x)} ${round(from.y)}Q${round(corner.x)} ${round(corner.y)} ${round(to.x)} ${round(to.y)}`;
  }
  const last = points[points.length - 1];
  d += `L${round(last.x)} ${round(last.y)}`;

  const lengths = points.slice(1).map((point, i) => Math.hypot(point.x - points[i].x, point.y - points[i].y));
  let remaining = lengths.reduce((sum, length) => sum + length, 0) / 2;
  let mid = points[0];
  let labelWidth = LABEL_MAX;
  for (let i = 0; i < lengths.length; i += 1) {
    if (remaining <= lengths[i] && lengths[i] > 0) {
      const t = remaining / lengths[i];
      mid = { x: points[i].x + (points[i + 1].x - points[i].x) * t, y: points[i].y + (points[i + 1].y - points[i].y) * t };
      labelWidth = labelRoom(points[i], points[i + 1]);
      break;
    }
    remaining -= lengths[i];
  }
  return { d, mid, labelWidth };
}

/** Self-transition drawn off the right-hand side. */
export function selfLoopRoute(outline: AnchorOutline, index: number): EdgeRoute {
  const centre = centreOf(outline);
  const spread = Math.min(14, outline.height / 3);
  const reach = 40 + index * 26;
  const edgeX = (offsetY: number) =>
    outline.type === "ellipse"
      ? centre.x + (outline.width / 2) * Math.sqrt(Math.max(0, 1 - (offsetY / (outline.height / 2)) ** 2))
      : outline.x + outline.width;
  const x = edgeX(spread);
  const top = round(centre.y - spread);
  const bottom = round(centre.y + spread);
  return {
    d: `M${round(x)} ${top}C${round(x + reach)} ${top - 18} ${round(x + reach)} ${bottom + 18} ${round(x)} ${bottom}`,
    mid: { x: x + reach * 0.75, y: centre.y },
    labelWidth: LABEL_MAX,
  };
}

/** Direct route; `bend` offsets parallel and opposing edges between one pair. */
export function directRoute(source: AnchorOutline, target: AnchorOutline, bend: number): EdgeRoute {
  const a = centreOf(source);
  const b = centreOf(target);
  if (bend === 0) return polylineRoute([clipToOutline(source, b), clipToOutline(target, a)]);
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const control = {
    x: (a.x + b.x) / 2 + (-(b.y - a.y) / length) * bend * 2,
    y: (a.y + b.y) / 2 + ((b.x - a.x) / length) * bend * 2,
  };
  const start = clipToOutline(source, control);
  const end = clipToOutline(target, control);
  return {
    d: `M${round(start.x)} ${round(start.y)}Q${round(control.x)} ${round(control.y)} ${round(end.x)} ${round(end.y)}`,
    mid: { x: (start.x + 2 * control.x + end.x) / 4, y: (start.y + 2 * control.y + end.y) / 4 },
    labelWidth: labelRoom(start, end),
  };
}
