import type { GsnGraphPayload, CoreNode, CoreRelationship } from "@/types/models";
import { relationshipRule } from "./schema";
import { markdownCell } from "./sysmlFormat";

export type ArgumentGraph = Pick<GsnGraphPayload, "nodes" | "edges"> &
  Partial<Omit<GsnGraphPayload, "nodes" | "edges" | "validation">>;
type Finding = GsnGraphPayload["validation"]["findings"][number] & { code: string; key: string };
const isGsn = (n: CoreNode) => n.label.startsWith("Gsn");
const gsnType = (n: CoreNode) => n.label.slice(3);
const statement = (n: CoreNode) => String(n.properties[gsnType(n) + "Statement"] ?? n.name);
const identifier = (n: CoreNode) =>
  String(
    n.properties.GsnID ??
      n.properties.GSNID ??
      (n.properties[gsnType(n) + "ID"] != null ? gsnType(n) + n.properties[gsnType(n) + "ID"] : n.hid),
  );
const edgeKey = (e: CoreRelationship) => [e.sourceHID, e.type, e.targetHID].join("/");
export function validateGsn(graph: ArgumentGraph, previous?: ArgumentGraph) {
  const findings: Finding[] = [],
    undeveloped: string[] = [];
  function add(
    code: string,
    message: string,
    nodeHID?: string,
    detail = "",
    severity: Finding["severity"] = "ERROR",
  ) {
    findings.push({ code, message, nodeHID, key: [code, nodeHID, detail].join(":"), severity });
  }
  const nodes = new Map<string, CoreNode>(),
    ids = new Set<string>(),
    seenEdges = new Set<string>();
  const out = new Map<string, string[]>(),
    support = new Map<string, string[]>(),
    incoming = new Set<string>(),
    evidenced = new Set<string>();
  const members = graph.nodes.filter(isGsn);
  for (const n of members) {
    if (nodes.has(n.hid)) add("DUPLICATE_NODE", "Duplicate node identity", n.hid);
    const id = identifier(n);
    if (ids.has(id)) add("DUPLICATE_ID", "Duplicate GSN identifier " + id, n.hid, id);
    ids.add(id);
    nodes.set(n.hid, n);
    out.set(n.hid, []);
    support.set(n.hid, []);
  }
  for (const n of [...graph.nodes, ...(graph.evidence ?? []), ...(graph.loss ? [graph.loss] : [])])
    if (!isGsn(n)) nodes.set(n.hid, n);
  for (const e of graph.edges) {
    const a = nodes.get(e.sourceHID),
      b = nodes.get(e.targetHID),
      key = edgeKey(e);
    if (seenEdges.has(key)) add("DUPLICATE_EDGE", "Duplicate " + e.type, e.sourceHID, key);
    seenEdges.add(key);
    // Backend argument payloads include context links without loading the external Environment node.
    if (a?.label === "GsnContext" && e.type === "HAS_ENVIRONMENT" && !b && e.targetLabel === "Environment")
      continue;
    if (!a || !b || !isGsn(a) || !relationshipRule(e.type, a.label, b.label) || a.soiHID !== b.soiHID) {
      add("INVALID_EDGE", "Invalid or missing endpoint for " + e.type + " → " + e.targetHID, e.sourceHID, key);
      continue;
    }
    if (e.type === "SUPPORTED_BY" || e.type === "IN_CONTEXT_OF") {
      out.get(a.hid)!.push(b.hid);
      if (e.type === "SUPPORTED_BY") {
        incoming.add(b.hid);
        support.get(a.hid)!.push(b.hid);
      }
    } else if (a.label === "GsnSolution") evidenced.add(a.hid);
  }
  const roots = members.filter((n) => n.label === "GsnGoal" && !incoming.has(n.hid));
  const root = graph.rootGoal?.hid ?? roots[0]?.hid;
  if (roots.length !== 1) add("ROOT_COUNT", "Exactly one root Goal is required");
  for (const candidate of roots)
    if (candidate.hid !== root) add("EXTRA_ROOT", "Additional root Goal", candidate.hid);
  if (!root || nodes.get(root)?.label !== "GsnGoal" || incoming.has(root))
    add("ROOT", "Invalid root or incoming support at root", root);
  const visited = new Set<string>(),
    active = new Set<string>(),
    done = new Set<string>();
  function walk(id: string) {
    if (done.has(id)) return;
    active.add(id);
    for (const child of out.get(id) ?? []) {
      if (active.has(child)) add("CYCLE", "Support cycle through " + child, id, child);
      else walk(child);
    }
    active.delete(id);
    done.add(id);
  }
  if (root) visited.add(root);
  for (const id of visited) for (const child of out.get(id) ?? []) visited.add(child);
  for (const n of members) {
    const id = n.hid;
    walk(id);
    if (!visited.has(id)) add("UNREACHABLE", "Unreachable from root Goal", id);
    if (n.label === "GsnGoal" || n.label === "GsnStrategy") {
      const terminal = !support.get(id)!.length,
        marked = n.properties.Undeveloped === true || n.properties.IsUndeveloped === true;
      if (terminal || marked) undeveloped.push(id);
      if (terminal) add("UNDEVELOPED", "Undeveloped " + gsnType(n), id, "", marked ? "WARNING" : "ERROR");
      else if (marked) add("MARKER", "Developed node still marked undeveloped", id, "", "WARNING");
    }
    if (n.label === "GsnSolution" && !evidenced.has(id))
      add("NO_EVIDENCE", "Solution needs a Validation, Verification or Loss link", id);
  }
  const errors = findings.filter((f) => f.severity === "ERROR");
  // Compare violations by identity, so removing one cannot mask a different new violation.
  const legacy = previous
    ? validateGsn(previous)
        .findings.filter((f) => f.severity === "ERROR")
        .map((f) => f.key)
    : [];
  const newErrors = errors.filter((f) => {
    const found = legacy.indexOf(f.key);
    if (found < 0) return true;
    legacy.splice(found, 1);
    return false;
  });
  return {
    valid: errors.length === 0,
    findings,
    undeveloped,
    newErrors,
    canCommit: newErrors.length === 0,
    complete: !errors.length && !undeveloped.length,
  };
}
export const validateGsnGraph = validateGsn;
export function exportGsnJson(graph: ArgumentGraph) {
  return JSON.stringify({ ...graph, validation: validateGsn(graph) }, null, 2);
}
export function exportGsnMarkdown(graph: ArgumentGraph) {
  const validation = validateGsn(graph),
    fmt = markdownCell;
  const lines = [
    "# Assurance argument",
    "",
    "Structural checks do not establish evidence sufficiency or certification authorization.",
    "",
    "Asset " + fmt(graph.asset?.hid ?? "—") + " · Loss " + fmt(graph.loss?.hid ?? "—"),
    "",
  ];
  const refs = new Map([...(graph.evidence ?? []), ...graph.nodes].map((n) => [n.hid, n]));
  for (const node of graph.nodes.filter(isGsn)) {
    lines.push(
      "## " + fmt(identifier(node)) + " · " + fmt(node.hid) + " · " + fmt(node.uuid),
      "",
      fmt(statement(node)),
      "",
    );
    for (const e of graph.edges.filter((e) => e.sourceHID === node.hid)) {
      const ref = refs.get(e.targetHID);
      lines.push("- " + fmt(e.type) + " → " + fmt(e.targetHID) + " " + fmt(ref?.name) + " " + fmt(ref?.uuid));
    }
    lines.push("");
  }
  lines.push(
    "## Findings",
    "",
    ...validation.findings.map((f) => "- " + f.severity + " " + fmt(f.nodeHID) + " " + fmt(f.message)),
  );
  if (graph.goalStructure) lines.push("", "## Working view", "", "    " + JSON.stringify(graph.goalStructure));
  return lines.join("\n");
}
