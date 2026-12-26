import type { LossPathRow, LossPathsPayload, LossTreePayload, MetricDefinition } from "@/types/models";
import { api, type LossQuery } from "@/api/client";
import { enumeratePaths, pathSummary } from "@/domain/lossEngine";
import { tableExport } from "@/domain/sysmlFormat";
import type { TreeEdge, TreeModel } from "./lossDraft";
import { prop, readMetrics } from "./support/graph";

export const PAGE_SIZE = 100;
export const MATERIALIZED = 10_000;

export type PathStatus = "RV" | "RV✓" | "BLOCKED" | "DERIVED" | "NO ATTACK";
export interface PathView {
  index: number;
  hids: string[];
  names: string[];
  /** Connector into the terminal node; carries the AllowedRV and CompleteBlock decisions. */
  last: TreeEdge | undefined;
  status: PathStatus;
  metrics: Record<string, number>;
  passFail: Record<string, boolean>;
  reason: string;
}
export type PathFilter = "" | "rv" | "unaddressed";

export function meets(definition: MetricDefinition, value: number | undefined): boolean | undefined {
  if (value === undefined || definition.acceptanceThreshold == null || !definition.thresholdDirection) return undefined;
  return definition.thresholdDirection === "ABOVE" ? value >= definition.acceptanceThreshold : value <= definition.acceptanceThreshold;
}

/** Joins a route with the tree: names, terminal status, leaf metrics and staged decisions. */
export function describePath(row: Pick<LossPathRow, "index" | "nodeHIDs" | "metrics">, model: TreeModel, definitions: MetricDefinition[]): PathView {
  const hids = row.nodeHIDs;
  const leaf = model.node(hids.at(-1) ?? "");
  const last = model.out(hids.at(-2) ?? "").find((edge) => edge.targetHID === leaf?.hid);
  const allowed = last?.properties.AllowedRV === true;
  const status: PathStatus =
    leaf?.label === "Attack"
      ? allowed
        ? "RV✓"
        : "RV"
      : leaf?.label === "Countermeasure"
        ? "BLOCKED"
        : leaf?.label === "Asset" || leaf?.label === "DerivedAsset"
          ? "DERIVED"
          : "NO ATTACK";
  const metrics = Object.fromEntries(
    definitions.filter((item) => Object.hasOwn(row.metrics, item.metricName)).map((item) => [item.metricName, row.metrics[item.metricName]]),
  );
  return {
    index: row.index,
    hids,
    names: hids.map((hid) => model.node(hid)?.name ?? hid),
    last,
    status,
    metrics,
    passFail: Object.fromEntries(
      definitions.flatMap((item) => {
        const pass = meets(item, metrics[item.metricName]);
        return pass === undefined ? [] : [[item.metricName, pass]];
      }),
    ),
    reason: allowed ? prop(last, "AllowedRVReason") : "",
  };
}

/** Same query over a staged tree, answered by the shared domain engine. */
export function draftPaths(model: TreeModel, query: Required<LossQuery>): LossPathsPayload {
  const { page, pageSize, filter, sortBy, order } = query;
  let paths = enumeratePaths(model.graph, MATERIALIZED).filter(
    (row) => !filter || row.status === "RV" || (filter === "rv" && row.status === "RV_ALLOWED"),
  );
  if (sortBy) {
    const value = (row: LossPathRow) => row.metrics[sortBy] ?? Infinity;
    const sign = order === "desc" ? -1 : 1;
    paths = paths.sort((a, b) => (value(a) === value(b) ? a.index - b.index : sign * (value(a) < value(b) ? -1 : 1)));
  }
  const start = (page - 1) * pageSize;
  return {
    ...pathSummary(model.graph),
    maxMaterialized: MATERIALIZED,
    page,
    pageSize,
    paths: paths.slice(start, start + pageSize).map((row, at) => ({ ...row, index: start + at + 1 })),
  };
}

/** Every materialized route for a query, in order. */
export async function allPaths(lossHID: string, query: LossQuery): Promise<LossPathRow[]> {
  const rows: LossPathRow[] = [];
  for (let page = 1; page <= MATERIALIZED / PAGE_SIZE; page++) {
    const result = await api.loss.paths(lossHID, { ...query, page, pageSize: PAGE_SIZE });
    rows.push(...result.paths);
    if (result.paths.length < PAGE_SIZE) break;
  }
  return rows;
}

/* --------------------------------------------------------------- reports */

const verdict = (path: PathView, name: string) => (name in path.passFail ? (path.passFail[name] ? "PASS" : "FAIL") : "");

export function pathsCsv(paths: PathView[], definitions: MetricDefinition[]): string {
  const metrics = definitions.map((item) => item.metricName);
  return tableExport(
    [
      ["Path", "Status", "Node HIDs", "Node Names", "Leaf HID", "Leaf Name", ...metrics.flatMap((name) => [name, `${name} result`]), "AllowedRVReason"],
      ...paths.map((path) => [
        path.index,
        path.status,
        path.hids.join(" > "),
        path.names.join(" > "),
        path.hids.at(-1),
        path.names.at(-1),
        ...metrics.flatMap((name) => [path.metrics[name] ?? "", verdict(path, name)]),
        path.reason,
      ]),
    ],
    "csv",
  );
}

/** One RV Record per residual path, SRS §6.5.10.9. */
export function residualReport(tree: LossTreePayload, model: TreeModel, paths: PathView[], summary: Pick<LossPathsPayload, "rvCountExact" | "truncated">): string {
  const { loss, metricDefinitions: definitions } = tree;
  const metrics = definitions.map((item) => item.metricName);
  const table = (rows: unknown[][]) => tableExport(rows, "md");
  const record = (path: PathView, at: number) => {
    const leaf = model.node(path.hids.at(-1)!)!;
    return [
      `## RV-${at + 1} ${leaf.hid} ${leaf.name}`,
      "",
      table([
        ["Property", "Value"],
        ["Path", path.hids.join(" → ")],
        ["Names", path.names.join(" → ")],
        ["AttackLevel", prop(leaf, "AttackLevel")],
        ["Reference", [prop(leaf, "ReferenceFramework"), prop(leaf, "ReferenceID"), prop(leaf, "ReferenceURL")].filter(Boolean).join(" ")],
        ["Status", path.status === "RV✓" ? "Allowed RV" : "Unaddressed RV"],
        ["AllowedRVReason", path.reason || "Null"],
        ...definitions.map((item) => [
          item.metricName,
          [
            path.metrics[item.metricName] ?? "",
            item.acceptanceThreshold != null && item.thresholdDirection ? `${item.thresholdDirection} ${item.acceptanceThreshold}` : "",
            verdict(path, item.metricName),
          ]
            .filter((part) => part !== "")
            .join(", "),
        ]),
      ]),
      "",
    ];
  };
  return [
    `# Residual Vulnerability Report: ${loss.hid} ${loss.name}`,
    "",
    table([
      ["Property", "Value"],
      ["Loss", `${loss.hid} ${loss.name}`],
      ["Asset", tree.asset ? `${tree.asset.hid} ${tree.asset.name}` : "Null"],
      ["Environment", tree.environment ? `${tree.environment.hid} ${tree.environment.name}` : "Null"],
      ["AttackTreeVersion", loss.properties.AttackTreeVersion],
      ["LastTreeBuild", loss.properties.LastTreeBuild],
      ["AttackTreeStatus", loss.properties.AttackTreeStatus],
      ["Unaddressed RV paths", summary.rvCountExact],
      ...(summary.truncated ? [["Enumeration", `Truncated to the first ${MATERIALIZED.toLocaleString("en")} routes in deterministic order`]] : []),
      ["Metrics", metrics.join(", ") || "Null"],
    ]),
    "",
    ...paths.flatMap(record),
  ].join("\n");
}

const ESCAPE_HTML: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHtml = (value: unknown) =>
  String(value ?? "").replace(/[&<>"']/g, (char) => ESCAPE_HTML[char]);

const PRINT_STYLE = `
  body { max-width: 780px; margin: 0 auto; padding: 32px 40px; color: #1d1d1f; background: #fff; font: 13px/1.55 system-ui, sans-serif; overflow-wrap: anywhere; }
  h1 { margin: 0 0 12px; font-size: 20px; }
  h2 { margin: 24px 0 8px; padding-top: 10px; border-top: 1px solid #d9d9de; font-size: 15px; }
  table { width: 100%; border-collapse: collapse; margin: 0 0 12px; font-size: 12.5px; }
  th, td { padding: 5px 8px; border: 1px solid #d9d9de; text-align: left; vertical-align: top; }
  th { width: 190px; background: #f5f5f7; font-weight: 600; color: #3a3a3c; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
  .num { font-variant-numeric: tabular-nums; }
  .muted { color: #6e6e73; }
  @media print { body { max-width: none; padding: 0; } section { break-inside: avoid; } h2 { break-after: avoid; } }
`;

/** Self-contained print-ready HTML for the Residual Vulnerability Report (PDF via system print). */
export function residualReportHtml(
  tree: LossTreePayload,
  model: TreeModel,
  paths: PathView[],
  summary: Pick<LossPathsPayload, "rvCountExact" | "truncated">,
): string {
  const { loss, metricDefinitions: definitions } = tree;
  const metrics = definitions.map((item) => item.metricName);
  const rows = (entries: Array<[string, string, string?]>) =>
    `<table><tbody>${entries
      .map(([label, value, cls]) => `<tr><th scope="row">${escapeHtml(label)}</th><td${cls ? ` class="${cls}"` : ""}>${escapeHtml(value)}</td></tr>`)
      .join("")}</tbody></table>`;
  const summaryRows: Array<[string, string, string?]> = [
    ["Loss", `${loss.hid} ${loss.name}`],
    ["Asset", tree.asset ? `${tree.asset.hid} ${tree.asset.name}` : "Null"],
    ["Environment", tree.environment ? `${tree.environment.hid} ${tree.environment.name}` : "Null"],
    ["AttackTreeVersion", String(loss.properties.AttackTreeVersion ?? ""), "num"],
    ["LastTreeBuild", String(loss.properties.LastTreeBuild ?? "Null"), "mono"],
    ["AttackTreeStatus", String(loss.properties.AttackTreeStatus ?? ""), "mono"],
    ["Unaddressed RV paths", BigInt(summary.rvCountExact).toLocaleString("en"), "num"],
    ...(summary.truncated
      ? [["Enumeration", `Truncated to the first ${MATERIALIZED.toLocaleString("en")} routes in deterministic order`] as [string, string]]
      : []),
    ["Metrics", metrics.join(", ") || "Null"],
  ];
  const sections =
    paths.length === 0
      ? `<p class="muted">No residual vulnerability paths.</p>`
      : paths
          .map((path, at) => {
            const leaf = model.node(path.hids.at(-1)!)!;
            const ref = [prop(leaf, "ReferenceFramework"), prop(leaf, "ReferenceID"), prop(leaf, "ReferenceURL")].filter(Boolean).join(" ");
            const recordRows: Array<[string, string, string?]> = [
              ["Path", path.hids.join(" → "), "mono"],
              ["Names", path.names.join(" → ")],
              ["AttackLevel", prop(leaf, "AttackLevel") || "Null", "mono"],
              ["Reference", ref || "Null"],
              ["Status", path.status === "RV✓" ? "Allowed RV" : "Unaddressed RV"],
              ["AllowedRVReason", path.reason || "Null"],
              ...definitions.map((item): [string, string, string] => [
                item.metricName,
                [
                  path.metrics[item.metricName] ?? "",
                  item.acceptanceThreshold != null && item.thresholdDirection ? `${item.thresholdDirection} ${item.acceptanceThreshold}` : "",
                  verdict(path, item.metricName),
                ]
                  .filter((part) => part !== "")
                  .join(", ") || "Null",
                "num",
              ]),
            ];
            return `<section><h2>RV-${at + 1} <span class="mono">${escapeHtml(leaf.hid)}</span> ${escapeHtml(leaf.name)}</h2>${rows(recordRows)}</section>`;
          })
          .join("");
  const title = `Residual Vulnerability Report: ${loss.hid} ${loss.name}`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>${PRINT_STYLE}</style></head><body><h1>${escapeHtml(title)}</h1>${rows(summaryRows)}${sections}</body></html>`;
}

/** Opens the system print dialog (including Save as PDF) for a self-contained HTML report. */
export function printHtmlReport(html: string) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  Object.assign(frame.style, { position: "fixed", width: "0", height: "0", border: "0" });
  frame.addEventListener("load", () => {
    const view = frame.contentWindow;
    if (!view) return frame.remove();
    view.addEventListener("afterprint", () => setTimeout(() => frame.remove()));
    view.focus();
    view.print();
  });
  frame.srcdoc = html;
  document.body.append(frame);
}

/** Attack Tree as an indented Markdown outline with gates and decisions. */
export function treeMarkdown(model: TreeModel): string {
  const lines: string[] = [`# Attack Tree: ${model.loss.hid} ${model.loss.name}`, ""];
  const visited = new Set<string>();
  const visit = (hid: string, depth: number, gate: string) => {
    const node = model.node(hid);
    const repeated = visited.has(hid) && model.out(hid).length > 0;
    lines.push(`${"  ".repeat(depth)}- ${gate}${hid} ${(node?.name ?? "").replace(/([\\`*_[\]<>])/g, "\\$1")}${repeated ? " (shown above)" : ""}`);
    if (repeated) return;
    visited.add(hid);
    const edges = [...model.out(hid)].sort((a, b) => Number(a.properties.SANDSequence ?? 0) - Number(b.properties.SANDSequence ?? 0));
    for (const edge of edges) {
      const { LogicOperator, SANDSequence, TailoredOut, CompleteBlock, AllowedRV } = edge.properties;
      const marks = [
        SANDSequence == null ? LogicOperator : `${String(LogicOperator)} ${String(SANDSequence)}`,
        TailoredOut === true && "TailoredOut",
        CompleteBlock === true && "CompleteBlock",
        AllowedRV === true && "AllowedRV",
      ].filter(Boolean);
      visit(edge.targetHID, depth + 1, `[${marks.join(", ")}] `);
    }
  };
  visit(model.loss.hid, 0, "");
  return lines.join("\n") + "\n";
}

export function treeJson(tree: LossTreePayload): string {
  const envelope = tree.loss.properties.AttackTreeJSON;
  let attackTree: unknown = envelope ?? null;
  if (typeof envelope === "string")
    try {
      attackTree = JSON.parse(envelope);
    } catch {
      // Exported verbatim: a malformed stored value is still the record.
    }
  return JSON.stringify(
    {
      lossHID: tree.loss.hid,
      attackTreeVersion: tree.loss.properties.AttackTreeVersion,
      metricDefinitions: tree.metricDefinitions,
      analysisProfile: tree.analysisProfile,
      nodes: tree.nodes,
      edges: tree.edges,
      attackTree,
    },
    null,
    2,
  );
}

/** Terminal derived assets with their source Countermeasure and inputs. */
export function derivedAssetRecord(model: TreeModel): string {
  const rows = model.nodes
    .filter((node) => node.label === "DerivedAsset" || (node.label === "Asset" && model.in(node.hid).length > 0))
    .map((node) => [
      node.hid,
      node.name,
      node.shortDescription ?? "",
      model.in(node.hid).map((edge) => edge.sourceHID).join(", "),
      Object.entries(readMetrics(node)).map(([name, value]) => `${name} = ${value}`).join(", "),
    ]);
  return [
    `# Derived Asset Record: ${model.loss.hid} ${model.loss.name}`,
    "",
    tableExport([["HID", "Name", "ShortDescription", "DERIVED_FROM", "MetricsJSON"], ...rows], "md"),
    "",
  ].join("\n");
}
