import { memo } from "react";
import type {
  ActorNodeSpec,
  AnchorOutline,
  ControlNodeKind,
  DiagramNode,
  FrameNodeSpec,
  NodePresentation,
  Size,
} from "./diagramTypes";
import { layoutGsnNode } from "./gsnLayout";
import { GsnSymbolNode } from "./GsnSymbolNode";
import { fontStyle } from "./NodeParts";
import { layoutSysMLNode, STYLE } from "./sysmlLayout";
import { SysMLCompartmentNode } from "./SysMLCompartmentNode";
import { measureText, widestLine, wrapText } from "./textLayout";

const STICK = { width: 32, height: 52 };
const stroke = { fill: "none", stroke: "var(--diagram-edge)", strokeWidth: 1.5 };

function actorLayout(spec: ActorNodeSpec) {
  const lines = wrapText(spec.name, STYLE.name, 160);
  const labelWidth = widestLine(lines, STYLE.name);
  const labelHeight = lines.length * STYLE.name.lineHeight;
  if (!spec.stereotype) {
    const width = Math.ceil(Math.max(STICK.width, labelWidth));
    return { lines, width, height: STICK.height + 4 + labelHeight };
  }
  return {
    lines,
    width: Math.ceil(Math.max(120, labelWidth + 24, measureText(spec.stereotype, STYLE.stereotype) + 24)),
    height: labelHeight + STYLE.stereotype.lineHeight + 18,
  };
}

const ActorSymbol = memo(function ActorSymbol({ spec }: { spec: ActorNodeSpec }) {
  const { lines, width, height } = actorLayout(spec);
  const cx = width / 2;
  const labelTop = spec.stereotype ? 9 + STYLE.stereotype.lineHeight : STICK.height + 4;
  return (
    <g>
      {spec.stereotype ? (
        <>
          <rect width={width} height={height} rx={8} style={{ ...stroke, fill: "var(--diagram-box)", strokeWidth: 1.25 }} />
          <text x={cx} y={20} style={{ ...fontStyle(STYLE.stereotype), fill: "var(--diagram-font-muted)", textAnchor: "middle" }}>
            {spec.stereotype}
          </text>
        </>
      ) : (
        <>
          <rect width={width} height={height} style={{ fill: "transparent" }} />
          <circle cx={cx} cy={8} r={7} style={{ ...stroke, fill: "var(--diagram-box)" }} />
          <path d={`M${cx} 15V33M${cx - 14} 22H${cx + 14}M${cx} 33L${cx - 12} 51M${cx} 33L${cx + 12} 51`} style={stroke} />
        </>
      )}
      {lines.map((line, index) => (
        <text
          key={index}
          x={cx}
          y={labelTop + STYLE.name.lineHeight * (index + 1) - 4}
          style={{ ...fontStyle(STYLE.name), fill: "var(--diagram-font)", textAnchor: "middle" }}
        >
          {line}
        </text>
      ))}
    </g>
  );
});

const FRAME_HEADER = 26;

const FrameSymbol = memo(function FrameSymbol({ spec }: { spec: FrameNodeSpec }) {
  const title = spec.stereotype ? `${spec.stereotype} ${spec.name}` : spec.name;
  const tab = Math.min(spec.width, Math.ceil(measureText(title, STYLE.name) + 24));
  const line = { fill: "none", stroke: "var(--diagram-frame)", strokeWidth: 1.25 };
  const isPackage = spec.variant === "package";
  const top = isPackage ? FRAME_HEADER : 0;
  return (
    <g>
      <rect
        y={top}
        width={spec.width}
        height={spec.height - top}
        rx={spec.variant === "view" ? 12 : 0}
        style={{ ...line, pointerEvents: "stroke" }}
      />
      {spec.variant === "view" && (
        <path d={`M0 ${FRAME_HEADER}H${tab - 8}L${tab} ${FRAME_HEADER - 8}V0`} style={line} />
      )}
      {isPackage && <path d={`M0 ${FRAME_HEADER}V0H${tab}V${FRAME_HEADER}`} style={line} />}
      <text x={12} y={18} style={{ ...fontStyle(STYLE.name), fill: "var(--diagram-font-muted)" }}>
        {title}
      </text>
    </g>
  );
});

function controlSize(control: ControlNodeKind, vertical?: boolean): Size {
  if (control === "fork" || control === "join") return vertical ? { width: 6, height: 80 } : { width: 80, height: 6 };
  if (control === "decision" || control === "merge") return { width: 28, height: 28 };
  return { width: 20, height: 20 };
}

const ControlSymbol = memo(function ControlSymbol({ control, vertical }: { control: ControlNodeKind; vertical?: boolean }) {
  const { width, height } = controlSize(control, vertical);
  const ink = "var(--diagram-font)";
  const open = { fill: "var(--diagram-box)", stroke: ink, strokeWidth: 1.5 };
  switch (control) {
    case "start":
      return <circle cx={10} cy={10} r={9} style={{ fill: ink }} />;
    case "done":
      return (
        <>
          <circle cx={10} cy={10} r={9} style={open} />
          <circle cx={10} cy={10} r={5.5} style={{ fill: ink }} />
        </>
      );
    case "terminate":
      return (
        <>
          <circle cx={10} cy={10} r={9} style={open} />
          <path d="M4 4L16 16M16 4L4 16" style={{ stroke: ink, strokeWidth: 1.5 }} />
        </>
      );
    case "fork":
    case "join":
      return <rect width={width} height={height} style={{ fill: ink }} />;
    default:
      return <path d="M14 1L27 14L14 27L1 14Z" style={open} />;
  }
});

export interface DiagramNodeMeasure extends Size {
  anchor: AnchorOutline;
}

const boxAnchor = (size: Size): DiagramNodeMeasure => ({
  ...size,
  anchor: { x: 0, y: 0, width: size.width, height: size.height, type: "rect" },
});

/** Rendered size and edge anchor, for layout engines. */
export function measureDiagramNode(node: Pick<DiagramNode, "kind" | "spec">): DiagramNodeMeasure {
  const typed = node as DiagramNode;
  switch (typed.kind) {
    case "sysml":
      return layoutSysMLNode(typed.spec);
    case "gsn":
      return layoutGsnNode(typed.spec);
    case "actor":
      return boxAnchor(actorLayout(typed.spec));
    case "frame":
      return boxAnchor(typed.spec);
    case "control": {
      const size = controlSize(typed.spec.control, typed.spec.vertical);
      const round = typed.spec.control === "start" || typed.spec.control === "done" || typed.spec.control === "terminate";
      return { ...size, anchor: { x: 0, y: 0, ...size, type: round ? "ellipse" : "rect" } };
    }
  }
}

export function DiagramSymbol({ node, ...presentation }: { node: DiagramNode } & NodePresentation) {
  if (node.kind === "sysml") return <SysMLCompartmentNode spec={node.spec} {...presentation} />;
  if (node.kind === "gsn") return <GsnSymbolNode spec={node.spec} {...presentation} />;
  const size = measureDiagramNode(node);
  return (
    <g style={{ opacity: presentation.muted ? 0.55 : 1 }}>
      {(presentation.selected || presentation.emphasized) && (
        <rect
          data-export="omit"
          x={-4}
          y={-4}
          width={size.width + 8}
          height={size.height + 8}
          rx={8}
          style={{ fill: "none", stroke: "var(--accent)", strokeWidth: presentation.selected ? 2 : 1.25, pointerEvents: "none" }}
        />
      )}
      {node.kind === "actor" && <ActorSymbol spec={node.spec} />}
      {node.kind === "frame" && <FrameSymbol spec={node.spec} />}
      {node.kind === "control" && <ControlSymbol control={node.spec.control} vertical={node.spec.vertical} />}
    </g>
  );
}
