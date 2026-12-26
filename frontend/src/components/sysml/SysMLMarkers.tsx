import type { ReactNode } from "react";
import type { MarkerId } from "./edgeGeometry";

interface MarkerShape {
  width: number;
  height: number;
  /** Point placed on the path end. */
  refX: number;
  draw: (color: string) => ReactNode;
}

const HOLLOW = "var(--diagram-canvas)";
const triangle = (x: number) => `M${x} 2L${x + 12} 8L${x} 14Z`;
const hollow = (color: string) => ({ fill: HOLLOW, stroke: color, strokeWidth: 1.25, strokeLinejoin: "miter" as const });
const dot = (cx: number, cy: number, color: string) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={1.4} style={{ fill: color }} />;

const SHAPES: Record<MarkerId, MarkerShape> = {
  "diamond-filled": {
    width: 20,
    height: 16,
    refX: 2,
    draw: (color) => <path d="M2 8L10 3.5L18 8L10 12.5Z" style={{ fill: color, stroke: color, strokeWidth: 1 }} />,
  },
  "diamond-hollow": {
    width: 20,
    height: 16,
    refX: 2,
    draw: (color) => <path d="M2 8L10 3.5L18 8L10 12.5Z" style={hollow(color)} />,
  },
  "plus-circle": {
    width: 16,
    height: 16,
    refX: 2,
    draw: (color) => <path d="M2 8A6 6 0 1 1 14 8A6 6 0 1 1 2 8ZM2 8H14M8 2V14" style={hollow(color)} />,
  },
  "triangle-hollow": {
    width: 16,
    height: 16,
    refX: 14,
    draw: (color) => <path d={triangle(2)} style={hollow(color)} />,
  },
  "triangle-typing": {
    width: 22,
    height: 16,
    refX: 20,
    draw: (color) => (
      <>
        <path d={triangle(8)} style={hollow(color)} />
        {dot(4, 4.5, color)}
        {dot(4, 11.5, color)}
      </>
    ),
  },
  "triangle-reference": {
    width: 26,
    height: 16,
    refX: 24,
    draw: (color) => (
      <>
        <path d={triangle(12)} style={hollow(color)} />
        {[3.5, 8].flatMap((x) => [dot(x, 4.5, color), dot(x, 11.5, color)])}
      </>
    ),
  },
  "triangle-redefinition": {
    width: 22,
    height: 16,
    refX: 20,
    draw: (color) => (
      <>
        <path d={triangle(8)} style={hollow(color)} />
        <path d="M4 2.5V13.5" style={{ stroke: color, strokeWidth: 1.25 }} />
      </>
    ),
  },
  "arrow-open": {
    width: 14,
    height: 16,
    refX: 11.5,
    draw: (color) => <path d="M3 3.5L11.5 8L3 12.5" style={{ fill: "none", stroke: color, strokeWidth: 1.25 }} />,
  },
  "arrow-filled": {
    width: 14,
    height: 16,
    refX: 13,
    draw: (color) => <path d="M2 3L13 8L2 13Z" style={{ fill: color }} />,
  },
  "arrow-hollow": {
    width: 15,
    height: 16,
    refX: 13,
    draw: (color) => <path d="M2 3L13 8L2 13Z" style={hollow(color)} />,
  },
};

export const markerKey = (prefix: string, marker: MarkerId, colorIndex: number) => `${prefix}-${marker}-${colorIndex}`;

/**
 * One marker set per colour in use. `context-stroke` would avoid this but is
 * not available in every WebView or SVG viewer.
 */
export function SysMLMarkers({ prefix, colors }: { prefix: string; colors: string[] }) {
  return (
    <>
      {colors.flatMap((color, index) =>
        (Object.keys(SHAPES) as MarkerId[]).map((id) => {
          const shape = SHAPES[id];
          return (
            <marker
              key={`${id}-${index}`}
              id={markerKey(prefix, id, index)}
              markerWidth={shape.width}
              markerHeight={shape.height}
              viewBox={`0 0 ${shape.width} ${shape.height}`}
              refX={shape.refX}
              refY={8}
              orient="auto"
              markerUnits="userSpaceOnUse"
            >
              {shape.draw(color)}
            </marker>
          );
        }),
      )}
    </>
  );
}
