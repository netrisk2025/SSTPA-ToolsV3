import type { CSSProperties } from "react";
import type { Tone } from "./diagramTypes";
import { STYLE, type BadgeOp, type TextOp } from "./sysmlLayout";
import type { TextStyle } from "./textLayout";

export const toneInk: Record<Tone, string> = {
  neutral: "var(--diagram-font-muted)",
  accent: "var(--accent-ink)",
  success: "var(--status-success)",
  warning: "var(--status-warning)",
  error: "var(--status-error)",
  info: "var(--status-info)",
};

export function fontStyle(style: TextStyle): CSSProperties {
  return {
    fontFamily: style.family,
    fontSize: `${style.size}px`,
    fontWeight: style.weight ?? 400,
    fontStyle: style.italic ? "italic" : "normal",
  };
}

export interface NodeInk {
  font: string;
  muted: string;
  accent: string;
}

export function NodeText({ op, ink }: { op: TextOp; ink: NodeInk }) {
  return (
    <text x={op.x} y={op.y} style={{ textAnchor: op.anchor, whiteSpace: "pre" }}>
      {op.spans.map((span, index) => (
        <tspan
          key={index}
          style={{
            ...fontStyle(span.style),
            fill: op.tone && op.tone !== "neutral" ? toneInk[op.tone] : span.ink === "primary" ? ink.font : ink[span.ink],
          }}
        >
          {span.text}
        </tspan>
      ))}
    </text>
  );
}

export function NodeBadgePill({ badge, box }: { badge: BadgeOp; box: string }) {
  const color = toneInk[badge.tone ?? "neutral"];
  return (
    <g>
      <rect
        x={badge.x}
        y={badge.y}
        width={badge.width}
        height={badge.height}
        rx={badge.height / 2}
        style={{ fill: box, stroke: color, strokeWidth: 1, strokeDasharray: badge.dashed ? "3 2" : undefined }}
      />
      <text
        x={badge.x + badge.width / 2}
        y={badge.y + badge.height / 2 + STYLE.badge.size * 0.36}
        style={{ ...fontStyle(STYLE.badge), textAnchor: "middle", fill: color }}
      >
        {badge.label}
      </text>
    </g>
  );
}

/** Rolled-up branch: a continuation stub ending in the hidden-descendant count. */
export function FoldMarker({ fold }: { fold: { x: number; stubTop: number; stubBottom: number; badge: BadgeOp } }) {
  const { badge } = fold;
  return (
    <g>
      <path
        d={`M${fold.x} ${fold.stubTop}V${fold.stubBottom}`}
        style={{ fill: "none", stroke: "var(--diagram-fold)", strokeWidth: 1.25 }}
      />
      <rect
        x={badge.x}
        y={badge.y}
        width={badge.width}
        height={badge.height}
        rx={badge.height / 2}
        style={{ fill: "var(--diagram-fold)" }}
      />
      <text
        x={badge.x + badge.width / 2}
        y={badge.y + badge.height / 2 + STYLE.badge.size * 0.36}
        style={{ ...fontStyle(STYLE.badge), textAnchor: "middle", fill: "var(--diagram-canvas)" }}
      >
        {badge.label}
      </text>
    </g>
  );
}
