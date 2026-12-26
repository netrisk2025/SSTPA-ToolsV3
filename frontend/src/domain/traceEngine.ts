import type { TraceCell, TraceMatrixPayload } from "@/types/models";
import { tableExport } from "./sysmlFormat";
export function cycleTraceCell(value: TraceCell["relType"]): TraceCell["relType"] {
  return value === null ? "HOLDS" : value === "HOLDS" ? "TRANSPORTS" : value === "TRANSPORTS" ? "USES" : null;
}
export const nextTraceType = cycleTraceCell;
function rank(cell: TraceCell) {
  return !cell.relType
    ? 0
    : cell.status === "CURRENT"
      ? 2
      : cell.status === "INVALIDATED" || cell.status === "SUPERSEDED"
        ? 1
        : 0;
}
export function traceReadiness(matrix: Pick<TraceMatrixPayload, "entities" | "cells">) {
  const best = new Map<string, number>();
  for (const c of matrix.cells) best.set(c.entityHID, Math.max(rank(c), best.get(c.entityHID) ?? 0));
  const counts = { ready: 0, partial: 0, notTraced: 0 };
  for (const entity of matrix.entities) {
    const n = best.get(entity.hid);
    counts[n === 2 ? "ready" : n === 1 ? "partial" : "notTraced"]++;
  }
  return counts;
}
export function exportTraceMatrix(matrix: TraceMatrixPayload, format: "csv" | "md" | "json" = "csv") {
  if (format === "json") return JSON.stringify({ ...matrix, readiness: traceReadiness(matrix) }, null, 2);
  const cells = new Map<string, TraceCell>();
  for (const cell of matrix.cells) {
    const key = cell.entityHID + "/" + cell.stateHID,
      old = cells.get(key);
    if (
      !old ||
      rank(cell) > rank(old) ||
      (rank(cell) === rank(old) && (cell.traceVersion ?? 0) > (old.traceVersion ?? 0))
    )
      cells.set(key, cell);
  }
  return tableExport(
    [
      ["Asset", "Entity HID", "Entity", ...matrix.states.map((s) => s.hid + " " + s.name)],
      ...matrix.entities.map((entity) => [
        matrix.asset.hid,
        entity.hid,
        entity.name,
        ...matrix.states.map((s) => {
          const cell = cells.get(entity.hid + "/" + s.hid);
          return cell?.relType ? [cell.relType, cell.status].filter(Boolean).join(" ") : "";
        }),
      ]),
    ],
    format,
  );
}
