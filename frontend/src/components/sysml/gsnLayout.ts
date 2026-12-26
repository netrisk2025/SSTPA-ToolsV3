import { FONT_MONO, FONT_UI, measureText, widestLine, wrapText, type TextStyle } from "./textLayout";
import type { AnchorOutline, GsnEvidenceItem, GsnNodeSpec, Size } from "./diagramTypes";
import { STAGED_LABEL, STYLE, type BadgeOp, type TextOp } from "./sysmlLayout";

/** GSN v3 production presentation: identifier and full statement at 16 px. */
export const GSN_STYLE = {
  id: { family: FONT_UI, size: 16, weight: 600, lineHeight: 22 },
  statement: { family: FONT_UI, size: 16, weight: 400, lineHeight: 22 },
  letter: { family: FONT_UI, size: 16, weight: 600, lineHeight: 20 },
  evidenceTitle: { family: FONT_MONO, size: 10.5, weight: 400, lineHeight: 15 },
  evidenceHid: { family: FONT_MONO, size: 11, weight: 400, lineHeight: 16 },
  evidenceName: { family: FONT_UI, size: 12, weight: 400, lineHeight: 16 },
} satisfies Record<string, TextStyle>;

const PAD = 16;
export const STRATEGY_SKEW = 22;
const DIAMOND = 11;
const EVIDENCE_GAP = 20;
const EVIDENCE_PAD = 10;
const EVIDENCE_TEXT = 200;

export interface GsnNodeLayout extends Size {
  symbol: { x: number; y: number; width: number; height: number };
  anchor: AnchorOutline;
  texts: TextOp[];
  letter?: { x: number; y: number; text: string };
  diamond?: { x: number; y: number; r: number };
  evidence?: { x: number; y: number; width: number; height: number; dividers: number[]; texts: TextOp[] };
  staged?: BadgeOp;
  fold?: { x: number; stubTop: number; stubBottom: number; badge: BadgeOp };
}

interface TextBlock {
  lines: string[];
  width: number;
  height: number;
}

function block(statement: string, maxWidth: number, id: string): TextBlock {
  const lines = statement ? wrapText(statement, GSN_STYLE.statement, maxWidth) : [];
  return {
    lines,
    width: Math.max(measureText(id, GSN_STYLE.id), widestLine(lines, GSN_STYLE.statement)),
    height: (lines.length + 1) * GSN_STYLE.statement.lineHeight,
  };
}

/** Smallest ellipse of the given aspect whose interior holds a whole text block. */
function fitEllipse(statement: string, id: string, aspect: number, maxWidth: number) {
  let best: { rx: number; ry: number; text: TextBlock } | null = null;
  // Never narrower than the longest word, so words stay whole.
  const longestWord = widestLine(statement.split(/\s+/), GSN_STYLE.statement);
  const minWidth = Math.min(maxWidth, Math.max(90, Math.ceil(longestWord)));
  for (let width = minWidth; width <= maxWidth; width += 15) {
    const text = block(statement, width, id);
    const ry = Math.hypot(text.width / 2 / aspect, text.height / 2) + 10;
    if (!best || ry < best.ry) best = { rx: ry * aspect, ry, text };
  }
  return best as { rx: number; ry: number; text: TextBlock };
}

function layoutEvidence(items: GsnEvidenceItem[], x: number, centreY: number): NonNullable<GsnNodeLayout["evidence"]> {
  const texts: TextOp[] = [];
  const dividers: number[] = [];
  let y = 0;
  let width = 0;
  const push = (text: string, style: TextStyle, ink: "primary" | "muted") => {
    texts.push({ x: x + EVIDENCE_PAD, y: y + (style.lineHeight + style.size * 0.72) / 2, anchor: "start", spans: [{ text, style, ink }] });
    width = Math.max(width, measureText(text, style));
    y += style.lineHeight;
  };
  items.forEach((item, index) => {
    if (index > 0) dividers.push(y);
    y += EVIDENCE_PAD - 3;
    push(item.stereotype, GSN_STYLE.evidenceTitle, "muted");
    for (const line of wrapText(item.hid, GSN_STYLE.evidenceHid, EVIDENCE_TEXT)) push(line, GSN_STYLE.evidenceHid, "primary");
    if (item.name) {
      for (const line of wrapText(item.name, GSN_STYLE.evidenceName, EVIDENCE_TEXT)) push(line, GSN_STYLE.evidenceName, "primary");
    }
    y += EVIDENCE_PAD - 3;
  });
  const top = centreY - y / 2;
  return {
    x,
    y: top,
    width: Math.ceil(width + EVIDENCE_PAD * 2),
    height: y,
    dividers: dividers.map((value) => value + top),
    texts: texts.map((op) => ({ ...op, y: op.y + top })),
  };
}

const layoutCache = new WeakMap<GsnNodeSpec, GsnNodeLayout>();

export function layoutGsnNode(spec: GsnNodeSpec): GsnNodeLayout {
  const cached = layoutCache.get(spec);
  if (cached) return cached;
  const layout = computeLayout(spec);
  layoutCache.set(spec, layout);
  return layout;
}

function computeLayout(spec: GsnNodeSpec): GsnNodeLayout {
  const statement = spec.statement ?? "";
  const maxText = spec.maxTextWidth ?? 280;
  const shape = spec.notation.shape;
  const elliptical = shape === "gsn-solution" || shape === "gsn-ellipse";

  let width: number;
  let height: number;
  let text: TextBlock;
  if (elliptical) {
    const fit = fitEllipse(statement, spec.gsnId, shape === "gsn-solution" ? 1 : 1.65, maxText);
    text = fit.text;
    width = Math.ceil(fit.rx * 2);
    height = Math.ceil(fit.ry * 2);
  } else {
    text = block(statement, maxText, spec.gsnId);
    const side = shape === "gsn-strategy" ? STRATEGY_SKEW : shape === "gsn-context" ? 8 : 0;
    width = Math.ceil(Math.max(180, text.width + (PAD + side) * 2));
    height = Math.ceil(text.height + (PAD - 3) * 2);
  }

  // Evidence can be taller than its Solution; centre both on one line.
  let symbolY = 0;
  let evidence: GsnNodeLayout["evidence"];
  if (spec.evidence?.length) {
    evidence = layoutEvidence(spec.evidence, width + EVIDENCE_GAP, height / 2);
    symbolY = Math.max(0, -evidence.y);
    if (symbolY) {
      evidence = {
        ...evidence,
        y: evidence.y + symbolY,
        dividers: evidence.dividers.map((value) => value + symbolY),
        texts: evidence.texts.map((op) => ({ ...op, y: op.y + symbolY })),
      };
    }
  }
  const symbol = { x: 0, y: symbolY, width, height };

  const centred = elliptical;
  const textX = centred ? width / 2 : PAD + (shape === "gsn-strategy" ? STRATEGY_SKEW : shape === "gsn-context" ? 8 : 0);
  let y = symbolY + (height - text.height) / 2;
  const texts: TextOp[] = [];
  const addLine = (value: string, style: TextStyle) => {
    texts.push({
      x: textX,
      y: y + (style.lineHeight + style.size * 0.72) / 2,
      anchor: centred ? "middle" : "start",
      spans: [{ text: value, style, ink: "primary" }],
    });
    y += style.lineHeight;
  };
  addLine(spec.gsnId, GSN_STYLE.id);
  for (const line of text.lines) addLine(line, GSN_STYLE.statement);

  let totalWidth = evidence ? evidence.x + evidence.width : width;
  let bottom = symbolY + height;

  let letter: GsnNodeLayout["letter"];
  const ellipseBadge =
    spec.ellipseBadge ??
    (spec.notation.label === "GsnAssumption" ? "A" : spec.notation.label === "GsnJustification" ? "J" : undefined);
  if (shape === "gsn-ellipse" && ellipseBadge) {
    letter = { x: width * 0.93, y: symbolY + height * 0.93 + 6, text: ellipseBadge };
    bottom = Math.max(bottom, letter.y + 4);
    totalWidth = Math.max(totalWidth, letter.x + 14);
  }
  let diamond: GsnNodeLayout["diamond"];
  if (spec.undeveloped) {
    diamond = { x: width / 2, y: symbolY + height + DIAMOND, r: DIAMOND };
    bottom = Math.max(bottom, diamond.y + DIAMOND);
  }
  let fold: GsnNodeLayout["fold"];
  if (spec.foldedCount) {
    const label = `+${spec.foldedCount}`;
    const foldWidth = measureText(label, STYLE.badge) + 14;
    const stubTop = diamond ? diamond.y + DIAMOND : symbolY + height;
    fold = {
      x: width / 2,
      stubTop,
      stubBottom: stubTop + 7,
      badge: { label, x: width / 2 - foldWidth / 2, y: stubTop + 7, width: foldWidth, height: 17 },
    };
    bottom = Math.max(bottom, stubTop + 24);
  }
  let staged: BadgeOp | undefined;
  if (spec.staged) {
    const badgeWidth = measureText(STAGED_LABEL, STYLE.badge) + 14;
    staged = { label: STAGED_LABEL, dashed: true, x: width / 2 - badgeWidth / 2, y: bottom + 5, width: badgeWidth, height: 17 };
    bottom = staged.y + staged.height;
  }

  return {
    width: Math.ceil(totalWidth),
    height: Math.ceil(Math.max(bottom, evidence ? evidence.y + evidence.height : 0)),
    symbol,
    anchor: {
      ...symbol,
      type: elliptical ? "ellipse" : shape === "gsn-strategy" ? "parallelogram" : "rect",
      skew: shape === "gsn-strategy" ? STRATEGY_SKEW : undefined,
    },
    texts,
    letter,
    diamond,
    evidence,
    staged,
    fold,
  };
}
