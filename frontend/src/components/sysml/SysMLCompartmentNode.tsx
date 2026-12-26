import { memo } from "react";
import type { NodePresentation, SysMLNodeSpec } from "./diagramTypes";
import { FoldMarker, NodeBadgePill, NodeText, type NodeInk } from "./NodeParts";
import { layoutSysMLNode, type SysMLNodeLayout } from "./sysmlLayout";
import { resolveToken } from "./textLayout";

const RADIUS: Partial<Record<SysMLNodeLayout["outline"], number>> = { rounded: 8, state: 14, "port-square": 3 };
const DOG_EAR = 12;

function outlinePath(layout: SysMLNodeLayout, inset: number): string {
  const x = layout.body.x - inset;
  const y = layout.body.y - inset;
  const width = layout.body.width + inset * 2;
  const height = layout.body.height + inset * 2;
  const right = x + width;
  const bottom = y + height;

  switch (layout.outline) {
    case "ellipse": {
      const rx = width / 2;
      const ry = height / 2;
      return `M${x} ${y + ry}A${rx} ${ry} 0 1 1 ${right} ${y + ry}A${rx} ${ry} 0 1 1 ${x} ${y + ry}Z`;
    }
    case "package": {
      const tab = layout.tab ?? { width: 60, height: 14 };
      return `M${x} ${y}H${x + tab.width + inset * 2}V${y + tab.height}H${right}V${bottom}H${x}Z`;
    }
    case "dogear":
      return `M${x} ${y}H${right - DOG_EAR}L${right} ${y + DOG_EAR}V${bottom}H${x}Z`;
    default: {
      const base = RADIUS[layout.outline] ?? 0;
      const r = base ? base + inset : 0;
      if (!r) return `M${x} ${y}H${right}V${bottom}H${x}Z`;
      return (
        `M${x + r} ${y}H${right - r}A${r} ${r} 0 0 1 ${right} ${y + r}V${bottom - r}A${r} ${r} 0 0 1 ${right - r} ${bottom}` +
        `H${x + r}A${r} ${r} 0 0 1 ${x} ${bottom - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`
      );
    }
  }
}

/** `in` points into the owner: rightward on its left boundary, leftward on its right. */
function portArrow(layout: SysMLNodeLayout, direction: "in" | "out" | "inout", side: "left" | "right"): string {
  const { x, y, width, height } = layout.body;
  const cy = y + height / 2;
  const left = x + 3.5;
  const right = x + width - 3.5;
  const rightHead = `M${right - 3} ${cy - 3}L${right} ${cy}L${right - 3} ${cy + 3}`;
  const leftHead = `M${left + 3} ${cy - 3}L${left} ${cy}L${left + 3} ${cy + 3}`;
  const shaft = `M${left} ${cy}H${right}`;
  if (direction === "inout") return shaft + rightHead + leftHead;
  return shaft + ((direction === "in") === (side === "left") ? rightHead : leftHead);
}

export interface SysMLCompartmentNodeProps extends NodePresentation {
  spec: SysMLNodeSpec;
}

/**
 * SysML v2 / KerML 1.0 symbol drawn at the local origin. Position it with a
 * parent `<g transform>`; size it with `layoutSysMLNode(spec)`.
 */
export const SysMLCompartmentNode = memo(function SysMLCompartmentNode({
  spec,
  selected,
  emphasized,
  muted,
}: SysMLCompartmentNodeProps) {
  const layout = layoutSysMLNode(spec);
  const accent = resolveToken(spec.notation.accentToken, "var(--diagram-border)");
  const border = spec.colors?.border ?? accent;
  const box = spec.colors?.box ?? "var(--diagram-box)";
  const font = spec.colors?.font;
  const ink: NodeInk = {
    font: font ?? "var(--diagram-font)",
    muted: font ?? "var(--diagram-font-muted)",
    accent: font ?? accent,
  };
  const dashed = spec.staged || muted || spec.form === "reference";
  const { body } = layout;
  // Package dividers start below the tab, so full-width rules are safe for every outline.
  return (
    <g style={{ opacity: muted ? 0.55 : 1 }}>
      {(selected || emphasized) && (
        <path
          data-export="omit"
          d={outlinePath(layout, 3)}
          style={{ fill: "none", stroke: "var(--accent)", strokeWidth: selected ? 2 : 1.25, strokeDasharray: selected ? undefined : "2 3" }}
        />
      )}
      <path
        d={outlinePath(layout, 0)}
        style={{ fill: box, stroke: border, strokeWidth: 1.25, strokeDasharray: dashed ? "5 3" : undefined }}
      />
      {layout.outline === "package" && layout.tab && (
        <path
          d={`M0 ${layout.tab.height}H${layout.tab.width}`}
          style={{ fill: "none", stroke: border, strokeWidth: 1.25, strokeDasharray: dashed ? "5 3" : undefined }}
        />
      )}
      {layout.outline === "dogear" && (
        <path
          d={`M${body.width - DOG_EAR} 0V${DOG_EAR}H${body.width}`}
          style={{ fill: "none", stroke: border, strokeWidth: 1.25 }}
        />
      )}
      {layout.outline === "port-square" && spec.portDirection && (
        <path d={portArrow(layout, spec.portDirection, spec.portSide ?? "left")} style={{ fill: "none", stroke: border, strokeWidth: 1.25 }} />
      )}
      {layout.dividers.map((y) => (
        <path
          key={y}
          d={`M0 ${y}H${body.width}`}
          style={{ fill: "none", stroke: spec.colors?.border ?? "var(--diagram-divider)", strokeWidth: 1 }}
        />
      ))}
      {layout.texts.map((op, index) => (
        <NodeText key={index} op={op} ink={ink} />
      ))}
      {layout.badges.map((badge, index) => (
        <NodeBadgePill key={index} badge={badge} box={box} />
      ))}
      {layout.fold && <FoldMarker fold={layout.fold} />}
    </g>
  );
});
