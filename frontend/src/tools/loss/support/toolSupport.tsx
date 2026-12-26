import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LayoutDirection, LayoutResult } from "@/domain/elkLayout";
import type { ModelLanguage, ModelValidateResponse, ToolLaunchContext, ToolSlug } from "@/types/models";
import { api } from "@/api/client";
import { useCapabilities, useModelCommitMutation, useModelText, useSoIGraph } from "@/api/queries";
import { LANGUAGE_EXTENSION, ModelTextPanel, type ModelTextMode } from "@/components/model/ModelTextPanel";
import type { ToolExportOption } from "@/components/shell/ToolShell";
import {
  measureDiagramNode,
  renderSvgToPng,
  serializeDiagramSvg,
  type DiagramEdge,
  type DiagramNode,
  type Point,
} from "@/components/sysml";
import { createLayoutRunner } from "@/domain/elkLayout";
import { getToolManifest } from "@/domain/manifests";
import { downloadText } from "@/domain/sysmlFormat";
import { defaultModelPanel, useWorkspaceStore } from "@/store/useWorkspaceStore";
import { indexGraph } from "./graph";
import "./support.css";

export interface AnalysisToolProps {
  context: ToolLaunchContext;
  onOpenNode?: (hid: string) => void;
  onOpenTool?: (slug: ToolSlug, focusHid?: string, mode?: string) => void;
}

export const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Backend depth limit is 32; the whole SoI is needed for cross-relationship lookups. */
export function useSoIIndex(soiHID: string) {
  const query = useSoIGraph(soiHID, 32);
  const index = useMemo(
    () => (query.data ? indexGraph(query.data.nodes, query.data.relationships) : null),
    [query.data],
  );
  return { ...query, index };
}

/** Refreshes live data after a write that has no dedicated mutation hook. */
export function useRefresh() {
  const client = useQueryClient();
  return useCallback(
    () =>
      client.invalidateQueries({
        predicate: (query) => !["product", "capabilities", "reference", "help"].includes(String(query.queryKey[0])),
      }),
    [client],
  );
}

let guards = 0;
/** Marks the workspace unsaved while a tool holds staged edits. */
export function useUnsavedGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    guards++;
    useWorkspaceStore.setState({ hasUnsavedChanges: true });
    return () => {
      guards--;
      if (guards > 0) return;
      useWorkspaceStore.setState((state) => ({
        hasUnsavedChanges: Object.values(state.stagedEdits).some((value) => Array.isArray(value) && value.length > 0),
      }));
    };
  }, [dirty]);
}

/* ------------------------------------------------------------ model text */

const HID_TOKEN = /<'((?:\\.|[^'\\])+)'>/;

/** Wires a tool's docked KerML text panel to the translation endpoints. */
export function useModelPanel({
  slug,
  context,
  selection,
  staged,
  onSelectHid,
}: {
  slug: ToolSlug;
  context: ToolLaunchContext;
  selection: string[];
  staged: boolean;
  onSelectHid?: (hid: string) => void;
}) {
  const manifest = getToolManifest(slug)!;
  const fallback = useMemo(() => defaultModelPanel(slug), [slug]);
  const panel = useWorkspaceStore((state) => state.modelPanels[slug]) ?? fallback;
  const setPanel = useWorkspaceStore((state) => state.setModelPanel);
  const toast = useWorkspaceStore((state) => state.toast);
  const capabilities = useCapabilities();
  const [mode, setMode] = useState<ModelTextMode>("read");
  const [draft, setDraft] = useState("");
  const [validation, setValidation] = useState<ModelValidateResponse | null>(null);
  const [validatedText, setValidatedText] = useState<string | null>(null);
  const [validating, setValidating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const commit = useModelCommitMutation();
  const open = !panel.collapsed;
  const scope = panel.scope === "NODESET" && selection.length > 0 ? "NODESET" : "SOI";
  const query = useModelText(
    panel.language,
    { scope, soi: context.soiHID, nodes: scope === "NODESET" ? selection : undefined },
    open,
  );
  const text = query.data ?? "";
  const editable =
    manifest.modelTextEditable && !context.readOnly && capabilities.data?.features["model.translate.write"] === true;

  const changeMode = (next: ModelTextMode) => {
    if (!useWorkspaceStore.getState().setModelTextEditActive(next === "edit")) return;
    setMode(next);
    setDraft(text);
    setValidation(null);
    setError(null);
  };
  useEffect(() => {
    if (mode !== "edit") return;
    return () => {
      useWorkspaceStore.getState().setModelTextEditActive(false);
    };
  }, [mode]);

  const request = { language: panel.language, text: draft, soiHID: context.soiHID, toolId: manifest.toolId };
  const validate = async () => {
    setValidating(true);
    setError(null);
    try {
      setValidation(await api.model.validate(request));
      setValidatedText(draft);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setValidating(false);
    }
  };
  const selectedLines = useMemo(() => {
    if (!open || !text || selection.length !== 1) return null;
    const line = text.split("\n").findIndex((value) => value.includes(`<'${selection[0]}'>`)) + 1;
    return line > 0 ? { start: line, end: line } : null;
  }, [open, text, selection]);

  const setOpen = (next: boolean) => setPanel(slug, { collapsed: !next });
  const element = (
    <ModelTextPanel
      open={open}
      onOpenChange={setOpen}
      width={panel.width}
      onWidthChange={(width) => setPanel(slug, { width })}
      languages={manifest.modelTextLanguages}
      language={panel.language}
      onLanguageChange={(language) => setPanel(slug, { language })}
      scope={scope}
      onScopeChange={(value) => setPanel(slug, { scope: value })}
      hasSelection={selection.length > 0}
      text={text}
      loading={query.isFetching}
      error={error ?? (query.error ? errorText(query.error) : null)}
      mode={mode}
      onModeChange={changeMode}
      editable={editable}
      canvasStaging={staged}
      draft={draft}
      onDraftChange={setDraft}
      validation={validation}
      validatedText={validatedText}
      validating={validating}
      onValidate={() => void validate()}
      committing={commit.isPending}
      onCommit={() =>
        commit.mutate(request, {
          onSuccess: () => {
            toast("Model text committed.", "success");
            changeMode("read");
          },
          onError: (failure) => setError(errorText(failure)),
        })
      }
      onExport={(language: ModelLanguage, value) => downloadText(value, `${context.soiHID}${LANGUAGE_EXTENSION[language]}`)}
      selectedLines={selectedLines}
      onCaretLineChange={(line) => {
        const hid = text.split("\n")[line - 1]?.match(HID_TOKEN)?.[1];
        if (hid && mode === "read") onSelectHid?.(hid);
      }}
    />
  );
  return { element, open, setOpen, editing: mode === "edit" };
}

/* ---------------------------------------------------------------- layout */

export interface FlowEdge {
  id: string;
  sourceId: string;
  targetId: string;
}

export interface LayoutPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const ZERO_PADDING: LayoutPadding = { top: 0, right: 0, bottom: 0, left: 0 };

function normalizePadding(direction: LayoutDirection, clearance: number | LayoutPadding): LayoutPadding {
  if (typeof clearance !== "number") return clearance;
  if (clearance <= 0) return ZERO_PADDING;
  return direction === "RIGHT"
    ? { top: 0, right: clearance, bottom: 0, left: 0 }
    : { top: 0, right: 0, bottom: clearance, left: 0 };
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

interface PaddedBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
  w: number;
  h: number;
  eLeft: number;
  eRight: number;
  eTop: number;
  eBottom: number;
}

function attachToRealCard(point: Point, neighbor: Point, box: PaddedBox, pad: LayoutPadding): Point[] {
  const eps = 1.5;
  const insetX = Math.min(12, box.w / 4);
  const insetY = Math.min(12, box.h / 4);
  if (pad.bottom > 0 && Math.abs(point.y - box.eBottom) < eps) {
    const cx = clamp(point.x, box.left + insetX, box.right - insetX);
    const keepCorner = Math.abs(neighbor.x - point.x) >= 0.5;
    if (Math.abs(cx - point.x) < 0.5) return keepCorner ? [{ x: point.x, y: box.bottom }, point] : [{ x: point.x, y: box.bottom }];
    const midY = box.bottom + pad.bottom / 2;
    const out = [{ x: cx, y: box.bottom }, { x: cx, y: midY }, { x: point.x, y: midY }];
    return keepCorner ? [...out, point] : out;
  }
  if (pad.top > 0 && Math.abs(point.y - box.eTop) < eps) {
    const cx = clamp(point.x, box.left + insetX, box.right - insetX);
    const keepCorner = Math.abs(neighbor.x - point.x) >= 0.5;
    if (Math.abs(cx - point.x) < 0.5) return keepCorner ? [{ x: point.x, y: box.top }, point] : [{ x: point.x, y: box.top }];
    const midY = box.top - pad.top / 2;
    const out = [{ x: cx, y: box.top }, { x: cx, y: midY }, { x: point.x, y: midY }];
    return keepCorner ? [...out, point] : out;
  }
  if (pad.right > 0 && Math.abs(point.x - box.eRight) < eps) {
    const cy = clamp(point.y, box.top + insetY, box.bottom - insetY);
    const keepCorner = Math.abs(neighbor.y - point.y) >= 0.5;
    if (Math.abs(cy - point.y) < 0.5) return keepCorner ? [{ x: box.right, y: point.y }, point] : [{ x: box.right, y: point.y }];
    const midX = box.right + pad.right / 2;
    const out = [{ x: box.right, y: cy }, { x: midX, y: cy }, { x: midX, y: point.y }];
    return keepCorner ? [...out, point] : out;
  }
  if (pad.left > 0 && Math.abs(point.x - box.eLeft) < eps) {
    const cy = clamp(point.y, box.top + insetY, box.bottom - insetY);
    const keepCorner = Math.abs(neighbor.y - point.y) >= 0.5;
    if (Math.abs(cy - point.y) < 0.5) return keepCorner ? [{ x: box.left, y: point.y }, point] : [{ x: box.left, y: point.y }];
    const midX = box.left - pad.left / 2;
    const out = [{ x: box.left, y: cy }, { x: midX, y: cy }, { x: midX, y: point.y }];
    return keepCorner ? [...out, point] : out;
  }
  return [point];
}

/** Shifts padded ELK boxes back to real card bounds and reconnects edge ends cleanly. */
export function stripLayoutPadding(
  layout: LayoutResult,
  realSizes: ReadonlyMap<string, { width: number; height: number }>,
  pad: LayoutPadding,
): LayoutResult {
  if (pad.top === 0 && pad.right === 0 && pad.bottom === 0 && pad.left === 0) return layout;
  const boxes = new Map<string, PaddedBox>();
  const positions: Record<string, Point> = {};
  for (const [id, pos] of Object.entries(layout.positions)) {
    const size = realSizes.get(id);
    const left = pos.x + pad.left;
    const top = pos.y + pad.top;
    positions[id] = { x: left, y: top };
    if (size) {
      boxes.set(id, {
        left,
        right: left + size.width,
        top,
        bottom: top + size.height,
        w: size.width,
        h: size.height,
        eLeft: pos.x,
        eRight: pos.x + pad.left + size.width + pad.right,
        eTop: pos.y,
        eBottom: pos.y + pad.top + size.height + pad.bottom,
      });
    }
  }
  return {
    ...layout,
    positions,
    edges: layout.edges?.map((edge) => {
      const src = boxes.get(edge.sources[0]);
      const tgt = boxes.get(edge.targets[0]);
      return {
        ...edge,
        sections: edge.sections?.map((section) => {
          const pts: Point[] = [section.startPoint, ...(section.bendPoints ?? []), section.endPoint];
          if (pts.length < 2) return section;
          const startPts = src ? attachToRealCard(pts[0], pts[1], src, pad) : [pts[0]];
          const endPts = tgt ? attachToRealCard(pts[pts.length - 1], pts[pts.length - 2], tgt, pad).reverse() : [pts[pts.length - 1]];
          const next = [...startPts, ...pts.slice(1, -1), ...endPts];
          return {
            ...section,
            startPoint: next[0],
            bendPoints: next.slice(1, -1),
            endPoint: next[next.length - 1],
          };
        }),
      };
    }),
  };
}

/**
 * Lays out measured cards with the bundled ELK worker. Each canvas owns a runner,
 * so split views do not cancel each other and superseded results are dropped.
 */
export function useElkLayout(
  nodes: DiagramNode[],
  flow: FlowEdge[],
  direction: LayoutDirection,
  /** Extra room around each card for connector labels and edge gate pills. */
  clearance: number | LayoutPadding = 0,
) {
  const [runner] = useState(createLayoutRunner);
  const [layout, setLayout] = useState<LayoutResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => () => runner.dispose(), [runner]);

  const pad = normalizePadding(direction, clearance);
  const realSizes = new Map<string, { width: number; height: number }>();
  const sizes = nodes.map((node) => {
    const { width, height } = measureDiagramNode(node);
    realSizes.set(node.id, { width, height });
    return { id: node.id, width: width + pad.left + pad.right, height: height + pad.top + pad.bottom };
  });
  const signature = JSON.stringify([
    direction,
    pad,
    sizes.map((size) => [size.id, size.width, size.height]),
    flow.map((edge) => [edge.id, edge.sourceId, edge.targetId]),
  ]);
  const input = useRef({ sizes, flow, realSizes, pad });
  input.current = { sizes, flow, realSizes, pad };
  useEffect(() => {
    if (input.current.sizes.length === 0) {
      runner.cancel();
      setLayout(null);
      return;
    }
    const { sizes: currentSizes, flow: currentFlow, realSizes: currentReal, pad: currentPad } = input.current;
    runner.run(currentSizes, currentFlow, direction).then(
      (result) => {
        if (!result) return;
        setError(null);
        setLayout(stripLayoutPadding(result, currentReal, currentPad));
      },
      (failure) => setError(errorText(failure)),
    );
    // The signature covers every layout input.
  }, [runner, signature, direction]);
  return { layout, error };
}

function routeOf(layout: LayoutResult, id: string): Point[] | undefined {
  const section = layout.edges?.find((edge) => edge.id === id)?.sections?.[0];
  return section ? [section.startPoint, ...(section.bendPoints ?? []), section.endPoint] : undefined;
}

/** Applies ELK positions, then user overrides. Edges at a moved card re-route directly. */
export function placeScene(
  nodes: DiagramNode[],
  edges: DiagramEdge[],
  layout: LayoutResult | null,
  moved: Record<string, Point> = {},
  /** Edges whose drawn direction opposes the layout flow: all, or by ID. */
  reversed: boolean | ReadonlySet<string> = false,
) {
  if (!layout) return { nodes: [], edges: [] };
  const placed = nodes.flatMap((node) => {
    const position = moved[node.id] ?? layout.positions[node.id];
    return position ? [{ ...node, x: position.x, y: position.y }] : [];
  });
  const routed = edges.map((edge) => {
    if (moved[edge.sourceId] || moved[edge.targetId]) return edge;
    const points = routeOf(layout, edge.id);
    return { ...edge, points: (typeof reversed === "boolean" ? reversed : reversed.has(edge.id)) ? points?.slice().reverse() : points };
  });
  return { nodes: placed, edges: routed };
}

/* --------------------------------------------------------------- exports */

export function downloadBlob(blob: Blob, filename: string) {
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(blob);
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
}

/** SVG and PNG exports of a mounted canvas, full scene or viewport. */
export function useDiagramExports(filename: string, title: string, available: boolean) {
  const svgRef = useRef<SVGSVGElement>(null);
  const toast = useWorkspaceStore((state) => state.toast);
  const run = (scope: "full" | "viewport", format: "svg" | "png") => async () => {
    if (!svgRef.current) return;
    const svg = serializeDiagramSvg(svgRef.current, { scope, title });
    if (format === "svg") return downloadText(svg, `${filename}.svg`, "image/svg+xml;charset=utf-8");
    try {
      downloadBlob(await renderSvgToPng(svg), `${filename}.png`);
    } catch (failure) {
      toast(errorText(failure), "error");
    }
  };
  const options: ToolExportOption[] = [
    { id: "svg", label: "Diagram SVG", disabled: !available, onRun: () => void run("full", "svg")() },
    { id: "svg-view", label: "Diagram SVG, viewport", disabled: !available, onRun: () => void run("viewport", "svg")() },
    { id: "png", label: "Diagram PNG", disabled: !available, onRun: () => void run("full", "png")() },
    { id: "png-view", label: "Diagram PNG, viewport", disabled: !available, onRun: () => void run("viewport", "png")() },
  ];
  return { svgRef, options };
}
