import type { CoreNode, TraceMatrixPayload } from "@/types/models";
import { exportTraceMatrix, traceReadiness } from "@/domain/traceEngine";
import { markdownCell, tableExport } from "@/domain/sysmlFormat";
import { CRITICALITIES } from "../assets/toolkit/graph";
import { flagNames, type TraceFinding } from "./findings";

export interface CriticalityRow {
  entity: CoreNode;
  /** Assets that contribute through CURRENT connectors. */
  sources: CoreNode[];
}

/** One row per Criticality flag of an entity, with the Assets that set it. */
export function criticalitySources(rows: CriticalityRow[]) {
  return rows.flatMap(({ entity, sources }) =>
    CRITICALITIES.map((name) => {
      const contributing = sources.filter((asset) => asset.properties[`${name}Critical`] === true);
      return {
        entity,
        flag: `${name}Critical`,
        value: entity.properties[`${name}Critical`] === true,
        level: entity.properties[`${name}Level`] ?? null,
        sources: contributing,
        impact: contributing.length === 0 ? "" : contributing.length === 1 ? "Clears if the source is removed" : "Kept if one source is removed",
      };
    }),
  );
}
export type CriticalitySource = ReturnType<typeof criticalitySources>[number];

export function criticalityReport(soiHID: string, rows: CriticalityRow[], format: "csv" | "md"): string {
  const table = tableExport(
    [
      ["Entity HID", "Entity", "Type", "Flag", "Value", "Level", "Source Assets", "Removal Impact"],
      ...criticalitySources(rows)
        .filter((row) => row.value || row.sources.length > 0)
        .map((row) => [
          row.entity.hid,
          row.entity.name,
          row.entity.label,
          row.flag,
          row.value,
          row.level,
          row.sources.map((asset) => `${asset.hid} ${asset.name}`).join("; "),
          row.impact,
        ]),
    ],
    format,
  );
  return format === "csv" ? table : [`# Criticality Source Report`, "", markdownCell(soiHID), "", table].join("\n");
}

export function traceAnalysis(matrix: TraceMatrixPayload, findings: TraceFinding[], format: "md" | "json"): string {
  const readiness = traceReadiness(matrix);
  const relevant = findings.filter((finding) => !finding.asset || finding.asset.hid === matrix.asset.hid);
  if (format === "json")
    return JSON.stringify(
      {
        asset: matrix.asset,
        status: matrix.status,
        readiness,
        states: matrix.states,
        entities: matrix.entities,
        relationships: matrix.cells,
        findings: relevant.map(({ category, severity, node, asset, relationship, message }) => ({
          category,
          severity,
          nodeHID: node.hid,
          assetHID: asset?.hid ?? null,
          relationshipId: relationship?.id ?? null,
          message,
        })),
      },
      null,
      2,
    );
  const { asset } = matrix;
  return [
    "# Trace Analysis Report",
    "",
    `${markdownCell(asset.hid)} ${markdownCell(asset.name)}`,
    "",
    tableExport(
      [
        ["Status", "Criticality and Assurance", "Ready", "Partial", "Not Traced"],
        [matrix.status.replaceAll("_", " "), flagNames(asset).join(", "), readiness.ready, readiness.partial, readiness.notTraced],
      ],
      "md",
    ),
    "",
    "## Matrix",
    "",
    exportTraceMatrix(matrix, "md"),
    "",
    "## Findings",
    "",
    relevant.length > 0
      ? tableExport([["Category", "Severity", "HID", "Name", "Finding"], ...relevant.map((f) => [f.category, f.severity, f.node.hid, f.node.name, f.message])], "md")
      : "None",
  ].join("\n");
}
