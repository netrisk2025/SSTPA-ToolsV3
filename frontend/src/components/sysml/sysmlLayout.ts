import {
  FONT_MONO,
  FONT_UI,
  measureText,
  quoteName,
  widestLine,
  wrapText,
  type TextStyle,
} from "./textLayout";
import type { AnchorOutline, NodeBadge, Size, SysMLCompartment, SysMLFeatureRow, SysMLNodeSpec, Tone } from "./diagramTypes";

export const STYLE = {
  stereotype: { family: FONT_MONO, size: 10.5, weight: 400, lineHeight: 15 },
  hid: { family: FONT_MONO, size: 11, weight: 400, lineHeight: 17 },
  name: { family: FONT_UI, size: 13, weight: 600, lineHeight: 17 },
  compartmentTitle: { family: FONT_UI, size: 10.5, weight: 400, italic: true, lineHeight: 14 },
  feature: { family: FONT_MONO, size: 10.5, weight: 400, lineHeight: 15 },
  doc: { family: FONT_UI, size: 11.5, weight: 400, lineHeight: 16 },
  badge: { family: FONT_UI, size: 10.5, weight: 500, lineHeight: 16 },
} satisfies Record<string, TextStyle>;

export const STAGED_LABEL = "not yet committed";

const PAD_X = 14;
const PAD_Y = 10;
const COMPARTMENT_PAD = 6;
const HANGING_INDENT = 10;
const BADGE_HEIGHT = 17;
const BADGE_PAD = 7;
const BADGE_GAP = 4;
const TAB_HEIGHT = 14;
const FOLD_STUB = 7;
const PORT_SQUARE = 16;

export type InkRole = "primary" | "muted" | "accent";

export interface TextSpan {
  text: string;
  style: TextStyle;
  ink: InkRole;
}

export interface TextOp {
  x: number;
  /** Baseline. */
  y: number;
  anchor: "start" | "middle";
  spans: TextSpan[];
  tone?: Tone;
}

export interface BadgeOp extends NodeBadge {
  x: number;
  y: number;
  width: number;
  height: number;
  dashed?: boolean;
}

export type OutlineShape = "rounded" | "sharp" | "state" | "ellipse" | "package" | "dogear" | "port-square";

export interface SysMLNodeLayout extends Size {
  outline: OutlineShape;
  /** Outer box of the symbol itself, excluding the folded-branch stub. */
  body: { x: number; y: number; width: number; height: number };
  tab?: { width: number; height: number };
  anchor: AnchorOutline;
  texts: TextOp[];
  dividers: number[];
  badges: BadgeOp[];
  fold?: { x: number; stubTop: number; stubBottom: number; badge: BadgeOp };
}

const BASIC_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const QUALIFIED_LITERAL = /^\w+(::\w+)+$/;

function formatValue(value: string | number | boolean | null): string {
  if (value === null) return "null";
  if (typeof value !== "string") return String(value);
  return QUALIFIED_LITERAL.test(value) ? value : `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** `^in name : Type = value` in SysML v2 / KerML textual form. */
export function formatFeature(row: SysMLFeatureRow): string {
  const name = BASIC_NAME.test(row.name) ? row.name : quoteName(row.name);
  return [
    row.inherited ? "^" : "",
    row.direction ? `${row.direction} ` : "",
    name,
    row.type ? ` : ${row.type}` : "",
    row.value !== undefined ? ` = ${formatValue(row.value)}` : "",
  ].join("");
}

function badgeWidth(label: string): number {
  return Math.ceil(measureText(label, STYLE.badge) + BADGE_PAD * 2);
}

/** Baseline that centres text optically in its line box. */
function baseline(top: number, style: TextStyle): number {
  return top + (style.lineHeight + style.size * 0.72) / 2;
}

interface PreparedCompartment {
  title: string;
  style: TextStyle;
  lines: Array<{ text: string; indent: number; tone?: Tone }>;
}

function prepareCompartments(spec: SysMLNodeSpec, maxContent: number): PreparedCompartment[] {
  const prepared: PreparedCompartment[] = [];

  const addRows = (title: string, rows: Array<string | SysMLFeatureRow>) => {
    if (rows.length === 0) return;
    const lines = rows.flatMap((row) => {
      const text = typeof row === "string" ? row : formatFeature(row);
      const tone = typeof row === "string" ? undefined : row.tone;
      const wrapped = wrapText(text, STYLE.feature, maxContent - HANGING_INDENT);
      return wrapped.map((line, index) => ({ text: line, indent: index === 0 ? 0 : HANGING_INDENT, tone }));
    });
    prepared.push({ title, style: STYLE.feature, lines });
  };

  if (spec.doc) {
    prepared.push({
      title: "doc",
      style: STYLE.doc,
      lines: wrapText(spec.doc, STYLE.doc, maxContent).map((text) => ({ text, indent: 0 })),
    });
  }
  addRows("attributes", spec.attributes ?? []);
  for (const compartment of spec.compartments ?? ([] as SysMLCompartment[])) {
    addRows(compartment.title, compartment.rows);
  }
  addRows("metrics", spec.metrics ?? []);
  addRows(
    "#externalref",
    (spec.externalRefs ?? []).flatMap((ref) => [
      { name: "framework", value: ref.framework },
      { name: "externalId", value: ref.externalId },
      ...(ref.sourceUri ? [{ name: "sourceUri", value: ref.sourceUri }] : []),
    ]),
  );
  return prepared;
}

function headerLines(spec: SysMLNodeSpec, maxContent: number): TextSpan[][] {
  // Perspective has no model-domain stereotype.
  const stereotype = spec.notation.stereotype;
  const lines: TextSpan[][] = stereotype
    ? wrapText(stereotype, STYLE.stereotype, maxContent).map((text) => [{ text, style: STYLE.stereotype, ink: "accent" }])
    : [];
  const hid = spec.hid ? `<${quoteName(spec.hid)}>` : null;
  const name = spec.name ? quoteName(spec.name) : null;

  if (hid && name) {
    const together = measureText(`${hid} `, STYLE.hid) + measureText(name, STYLE.name);
    if (together <= maxContent) {
      lines.push([
        { text: `${hid} `, style: STYLE.hid, ink: "muted" },
        { text: name, style: STYLE.name, ink: "primary" },
      ]);
      return lines;
    }
  }
  if (hid) {
    for (const text of wrapText(hid, STYLE.hid, maxContent)) lines.push([{ text, style: STYLE.hid, ink: "muted" }]);
  }
  if (name) {
    for (const text of wrapText(name, STYLE.name, maxContent)) lines.push([{ text, style: STYLE.name, ink: "primary" }]);
  }
  return lines;
}

const spansWidth = (spans: TextSpan[]) => spans.reduce((sum, span) => sum + measureText(span.text, span.style), 0);
const spansHeight = (spans: TextSpan[]) => Math.max(...spans.map((span) => span.style.lineHeight));

function badgeRows(badges: Array<NodeBadge & { dashed?: boolean }>, maxContent: number) {
  const rows: Array<{ width: number; items: Array<NodeBadge & { dashed?: boolean; width: number }> }> = [];
  for (const badge of badges) {
    const width = badgeWidth(badge.label);
    const row = rows[rows.length - 1];
    if (row && row.width + BADGE_GAP + width <= maxContent) {
      row.items.push({ ...badge, width });
      row.width += BADGE_GAP + width;
    } else {
      rows.push({ width, items: [{ ...badge, width }] });
    }
  }
  return rows;
}

function layoutPortSquare(spec: SysMLNodeSpec, maxContent: number): SysMLNodeLayout {
  const lines = headerLines(spec, maxContent);
  const badges = badgeRows([...(spec.staged ? [{ label: STAGED_LABEL, dashed: true }] : []), ...(spec.badges ?? [])], maxContent);
  const onRight = spec.portSide === "right";
  const labelWidth = Math.ceil(Math.max(0, ...lines.map(spansWidth), ...badges.map((row) => row.width)));
  const labelStart = (width: number) => (onRight ? labelWidth - width : PORT_SQUARE + 8);
  const texts: TextOp[] = [];
  const badgeOps: BadgeOp[] = [];
  let y = 0;
  for (const spans of lines) {
    const height = spansHeight(spans);
    texts.push({ x: labelStart(spansWidth(spans)), y: baseline(y, { ...spans[0].style, lineHeight: height }), anchor: "start", spans });
    y += height;
  }
  for (const row of badges) {
    let x = labelStart(row.width);
    y += 3;
    for (const { width: itemWidth, ...badge } of row.items) {
      badgeOps.push({ ...badge, x, y, width: itemWidth, height: BADGE_HEIGHT });
      x += itemWidth + BADGE_GAP;
    }
    y += BADGE_HEIGHT;
  }
  const height = Math.max(PORT_SQUARE, y);
  const body = { x: onRight ? labelWidth + 8 : 0, y: (height - PORT_SQUARE) / 2, width: PORT_SQUARE, height: PORT_SQUARE };
  return {
    width: labelWidth + 8 + PORT_SQUARE,
    height,
    outline: "port-square",
    body,
    anchor: { ...body, type: "rect" },
    texts,
    dividers: [],
    badges: badgeOps,
  };
}

const layoutCache = new WeakMap<SysMLNodeSpec, SysMLNodeLayout>();

/** Pure and cached per spec object, so layout engines can size cards up front. */
export function layoutSysMLNode(spec: SysMLNodeSpec): SysMLNodeLayout {
  const cached = layoutCache.get(spec);
  if (cached) return cached;
  const layout = computeLayout(spec);
  layoutCache.set(spec, layout);
  return layout;
}

function computeLayout(spec: SysMLNodeSpec): SysMLNodeLayout {
  const maxContent = Math.max(80, (spec.maxWidth ?? 300) - PAD_X * 2);
  if (spec.portSquare) return layoutPortSquare(spec, maxContent);

  const notationShape = spec.notation.shape;
  const shape = spec.shape ?? (notationShape.startsWith("gsn-") ? "compartment" : notationShape);
  const compartments = prepareCompartments(spec, maxContent);
  const ordinalLabel = spec.ordinal === null || spec.ordinal === undefined ? null : String(spec.ordinal);
  const ordinalWidth = ordinalLabel ? Math.max(BADGE_HEIGHT, badgeWidth(ordinalLabel) - 4) : 0;
  // The header is centred, so an ordinal reserves the same space on both sides.
  const headerInset = ordinalWidth ? ordinalWidth - 2 : 0;
  const header = headerLines(spec, maxContent - headerInset * 2);
  const badges = badgeRows(
    [...(spec.staged ? [{ label: STAGED_LABEL, dashed: true }] : []), ...(spec.badges ?? [])],
    maxContent,
  );

  let content = Math.max(0, ...header.map(spansWidth)) + headerInset * 2;
  for (const row of badges) content = Math.max(content, row.width);
  for (const compartment of compartments) {
    content = Math.max(content, measureText(compartment.title, STYLE.compartmentTitle));
    content = Math.max(content, widestLine(compartment.lines.map((line) => line.text), compartment.style) + HANGING_INDENT);
  }
  const headerHeight =
    header.reduce((sum, spans) => sum + spansHeight(spans), 0) + badges.length * (BADGE_HEIGHT + 3);

  // Ovals (SRS §6.5.12.10) carry the header only; with compartments a use case
  // takes the SysML v2 rounded compartment form so every row stays readable.
  const oval = shape === "oval" && compartments.length === 0;
  const minWidth = spec.minWidth ?? (oval ? 150 : 160);
  const width = Math.ceil(oval ? Math.max(minWidth, content * Math.SQRT2 + 20) : Math.max(minWidth, content + PAD_X * 2));
  const tabHeight = shape === "package" ? TAB_HEIGHT : 0;

  const texts: TextOp[] = [];
  const dividers: number[] = [];
  const badgeOps: BadgeOp[] = [];
  const centre = width / 2;
  const ovalHeight = Math.ceil(headerHeight * Math.SQRT2 + 16);
  let y = oval ? (ovalHeight - headerHeight) / 2 : tabHeight + PAD_Y;

  if (ordinalLabel && !oval) {
    badgeOps.push({ label: ordinalLabel, x: 7, y: tabHeight + 7, width: ordinalWidth, height: BADGE_HEIGHT });
  }
  for (const spans of header) {
    const height = spansHeight(spans);
    texts.push({ x: centre, y: baseline(y, { ...spans[0].style, lineHeight: height }), anchor: "middle", spans });
    y += height;
  }
  for (const row of badges) {
    y += 3;
    let x = centre - row.width / 2;
    for (const { width: itemWidth, ...badge } of row.items) {
      badgeOps.push({ ...badge, x, y, width: itemWidth, height: BADGE_HEIGHT });
      x += itemWidth + BADGE_GAP;
    }
    y += BADGE_HEIGHT;
  }
  y += oval ? 0 : PAD_Y;

  for (const compartment of compartments) {
    dividers.push(y);
    y += COMPARTMENT_PAD - 2;
    texts.push({
      x: centre,
      y: baseline(y, STYLE.compartmentTitle),
      anchor: "middle",
      spans: [{ text: compartment.title, style: STYLE.compartmentTitle, ink: "muted" }],
    });
    y += STYLE.compartmentTitle.lineHeight + 1;
    for (const line of compartment.lines) {
      texts.push({
        x: PAD_X + line.indent,
        y: baseline(y, compartment.style),
        anchor: "start",
        spans: [{ text: line.text, style: compartment.style, ink: "primary" }],
        tone: line.tone,
      });
      y += compartment.style.lineHeight;
    }
    y += COMPARTMENT_PAD;
  }

  const bodyHeight = oval ? ovalHeight : Math.ceil(y);
  const body = { x: 0, y: 0, width, height: bodyHeight };
  let height = bodyHeight;
  let fold: SysMLNodeLayout["fold"];
  if (spec.foldedCount) {
    const label = `+${spec.foldedCount}`;
    const foldWidth = badgeWidth(label);
    fold = {
      x: centre,
      stubTop: bodyHeight,
      stubBottom: bodyHeight + FOLD_STUB,
      badge: { label, x: centre - foldWidth / 2, y: bodyHeight + FOLD_STUB, width: foldWidth, height: BADGE_HEIGHT },
    };
    height += FOLD_STUB + BADGE_HEIGHT;
  }

  const outline: OutlineShape = oval
    ? "ellipse"
    : spec.form === "annotation"
      ? "dogear"
      : shape === "package"
        ? "package"
        : spec.form === "definition"
          ? "sharp"
          : shape === "state"
            ? "state"
            : "rounded";

  return {
    width,
    height,
    outline,
    body,
    tab: tabHeight ? { width: Math.min(72, width * 0.4), height: tabHeight } : undefined,
    anchor: { ...body, type: oval ? "ellipse" : "rect" },
    texts,
    dividers,
    badges: badgeOps,
    fold,
  };
}
