import ELK, { type ElkNode } from "elkjs/lib/elk.bundled.js";
import workerUrl from "elkjs/lib/elk-worker.min.js?url";

export interface LayoutNode {
  id: string;
  width: number;
  height: number;
}
export type LayoutEdge = { id: string } & (
  | { source: string; target: string }
  | { sourceId: string; targetId: string }
);
export type LayoutDirection = "RIGHT" | "DOWN";
export type LayoutResult = {
  token: number;
  positions: Record<string, { x: number; y: number }>;
  width: number;
  height: number;
  edges: ElkNode["edges"];
};

// Each canvas owns its own sequence so a split view cannot cancel its neighbor.
export function createLayoutRunner() {
  let latest = -1,
    sequence = 0;
  let engine: InstanceType<typeof ELK> | undefined;
  let worker: Worker | undefined;
  let abandon: (() => void) | undefined;
  function cancel() {
    sequence++;
    abandon?.();
    abandon = undefined;
  }
  async function run(
    nodes: readonly LayoutNode[],
    edges: readonly LayoutEdge[],
    direction: LayoutDirection = "DOWN",
    token = latest + 1,
  ): Promise<LayoutResult | null> {
    if (token < latest) return null;
    cancel();
    latest = token;
    const request = sequence;
    const valid = () => request === sequence && token === latest;
    if (nodes.some((n) => !n.id || !(n.width > 0 && n.height > 0 && Number.isFinite(n.width + n.height))))
      throw new RangeError("Expected positive finite card dimensions");
    engine ??= new ELK(
      typeof Worker === "undefined" ? {} : { workerFactory: () => (worker = new Worker(workerUrl)) },
    );
    const graph: ElkNode = {
      id: "__scene__",
      layoutOptions: {
        "elk.algorithm": "layered",
        "elk.direction": direction,
        "elk.spacing.nodeNode": "32",
        "elk.layered.spacing.nodeNodeBetweenLayers": "72",
        "elk.edgeRouting": "ORTHOGONAL",
        "elk.padding": "[top=24,left=24,bottom=24,right=24]",
      },
      children: nodes.map(({ id, width, height }) => ({ id, width, height })),
      edges: edges.map((e) => ({
        id: e.id,
        sources: ["source" in e ? e.source : e.sourceId],
        targets: ["target" in e ? e.target : e.targetId],
      })),
    };
    try {
      const cancelled = new Promise<null>((resolve) => {
        abandon = () => resolve(null);
      });
      const result = await Promise.race([engine.layout(graph), cancelled]);
      if (!result || !valid()) return null;
      return {
        token,
        width: result.width ?? 0,
        height: result.height ?? 0,
        edges: result.edges,
        positions: Object.fromEntries((result.children ?? []).map((n) => [n.id, { x: n.x ?? 0, y: n.y ?? 0 }])),
      };
    } catch (error) {
      if (!valid()) return null;
      throw error;
    } finally {
      if (valid()) abandon = undefined;
    }
  }
  return {
    run,
    cancel,
    dispose: () => {
      cancel();
      worker?.terminate();
      worker = undefined;
      engine = undefined;
    },
  };
}
const runner = createLayoutRunner();
export const runElkLayout = runner.run;
export const cancelElkLayout = runner.cancel;
