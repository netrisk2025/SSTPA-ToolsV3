import { memo } from "react";
import type { GsnNodeSpec, NodePresentation } from "./diagramTypes";
import { GSN_STYLE, layoutGsnNode, STRATEGY_SKEW, type GsnNodeLayout } from "./gsnLayout";
import { FoldMarker, fontStyle, NodeBadgePill, NodeText, type NodeInk } from "./NodeParts";
import { resolveToken } from "./textLayout";
import type { SysMLNotationMeta } from "@/types/models";

function symbolPath(shape: SysMLNotationMeta["shape"], symbol: GsnNodeLayout["symbol"], inset: number): string {
  const x = symbol.x - inset;
  const y = symbol.y - inset;
  const width = symbol.width + inset * 2;
  const height = symbol.height + inset * 2;
  const right = x + width;
  const bottom = y + height;
  switch (shape) {
    case "gsn-strategy":
      return `M${x + STRATEGY_SKEW} ${y}H${right}L${right - STRATEGY_SKEW} ${bottom}H${x}Z`;
    case "gsn-solution":
    case "gsn-ellipse": {
      const rx = width / 2;
      const ry = height / 2;
      return `M${x} ${y + ry}A${rx} ${ry} 0 1 1 ${right} ${y + ry}A${rx} ${ry} 0 1 1 ${x} ${y + ry}Z`;
    }
    case "gsn-context": {
      const r = Math.min(28, height / 2);
      return (
        `M${x + r} ${y}H${right - r}A${r} ${r} 0 0 1 ${right} ${y + r}V${bottom - r}A${r} ${r} 0 0 1 ${right - r} ${bottom}` +
        `H${x + r}A${r} ${r} 0 0 1 ${x} ${bottom - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`
      );
    }
    default:
      return `M${x} ${y}H${right}V${bottom}H${x}Z`;
  }
}

export interface GsnSymbolNodeProps extends NodePresentation {
  spec: GsnNodeSpec;
}

/** GSN Community Standard v3 core symbol at the local origin. */
export const GsnSymbolNode = memo(function GsnSymbolNode({ spec, selected, emphasized, muted }: GsnSymbolNodeProps) {
  const layout = layoutGsnNode(spec);
  const { symbol, evidence, diamond, letter } = layout;
  const border = spec.colors?.border ?? resolveToken(spec.notation.accentToken, "var(--diagram-border)");
  const box = spec.colors?.box ?? "var(--diagram-box)";
  const font = spec.colors?.font;
  const ink: NodeInk = {
    font: font ?? "var(--diagram-font)",
    muted: font ?? "var(--diagram-font-muted)",
    accent: font ?? "var(--diagram-font)",
  };
  const shape = spec.notation.shape;
  const line = { fill: "none", stroke: border, strokeWidth: 1.5 };

  return (
    <g style={{ opacity: muted ? 0.55 : 1 }}>
      {(selected || emphasized) && (
        <path
          data-export="omit"
          d={symbolPath(shape, symbol, 4)}
          style={{ fill: "none", stroke: "var(--accent)", strokeWidth: selected ? 2 : 1.25, strokeDasharray: selected ? undefined : "2 3" }}
        />
      )}
      {evidence && (
        <g>
          <path
            d={`M${symbol.x + symbol.width} ${symbol.y + symbol.height / 2}H${evidence.x}`}
            style={{ ...line, strokeWidth: 1, strokeDasharray: "3 3" }}
          />
          <rect
            x={evidence.x}
            y={evidence.y}
            width={evidence.width}
            height={evidence.height}
            rx={6}
            style={{ fill: box, stroke: border, strokeWidth: 1 }}
          />
          {evidence.dividers.map((y) => (
            <path
              key={y}
              d={`M${evidence.x} ${y}H${evidence.x + evidence.width}`}
              style={{ fill: "none", stroke: "var(--diagram-divider)", strokeWidth: 1 }}
            />
          ))}
          {evidence.texts.map((op, index) => (
            <NodeText key={index} op={op} ink={ink} />
          ))}
        </g>
      )}
      <path
        d={symbolPath(shape, symbol, 0)}
        style={{ ...line, fill: box, strokeDasharray: spec.staged || muted ? "5 3" : undefined }}
      />
      {layout.texts.map((op, index) => (
        <NodeText key={index} op={op} ink={ink} />
      ))}
      {letter && (
        <text x={letter.x} y={letter.y} style={{ ...fontStyle(GSN_STYLE.letter), fill: ink.font, textAnchor: "start" }}>
          {letter.text}
        </text>
      )}
      {diamond && (
        <path
          d={`M${diamond.x} ${diamond.y - diamond.r}L${diamond.x + diamond.r} ${diamond.y}L${diamond.x} ${diamond.y + diamond.r}L${diamond.x - diamond.r} ${diamond.y}Z`}
          style={{ ...line, fill: box }}
        />
      )}
      {layout.fold && <FoldMarker fold={layout.fold} />}
      {layout.staged && <NodeBadgePill badge={layout.staged} box={box} />}
    </g>
  );
});
