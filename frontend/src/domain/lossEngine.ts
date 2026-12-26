import type {
  CoreNode,
  CoreRelationship,
  LogicOperator,
  MetricDefinition,
  LossPathRow,
  LossTreePayload,
} from "@/types/models";

export type LossNode = Pick<CoreNode, "hid" | "name" | "label" | "properties"> & {
  nodeId?: string;
  uuid?: string | null;
};
export type LossEdge = Pick<CoreRelationship, "id" | "sourceHID" | "targetHID" | "properties"> & {
  sourceId?: string;
  targetId?: string;
  type?: string;
};
export interface LossGraph {
  nodes: LossNode[];
  edges: LossEdge[];
  loss?: LossNode;
  rootId?: string;
}
type Values = Record<string, number>;
type Arc = { edge: LossEdge; to: string; gate: LogicOperator; blocked: boolean };
const key = (n: LossNode) => n.nodeId || n.hid || n.uuid || "";
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const isLeaf = (node: LossNode) => ["Attack", "Asset", "DerivedAsset"].includes(node.label);

function index(graph: LossGraph, complete = false) {
  const nodes = new Map<string, LossNode>(),
    children = new Map<string, Arc[]>(),
    incoming = new Map<string, number>();
  const aliases = new Map<string, string>();
  for (const n of graph.nodes.concat(
    graph.loss && !graph.nodes.some((n) => key(n) === key(graph.loss!)) ? [graph.loss] : [],
  )) {
    const id = key(n);
    if (!id || nodes.has(id)) throw new Error("Missing or duplicate tree node ID: " + id);
    nodes.set(id, n);
    children.set(id, []);
    incoming.set(id, 0);
    for (const alias of [n.hid, n.uuid]) if (alias) aliases.set(alias, aliases.has(alias) ? "" : id);
  }
  const resolve = (id: string | undefined, hid: string) =>
    id && nodes.has(id) ? id : nodes.has(hid) ? hid : aliases.get(hid) || aliases.get(id ?? "") || "";
  const root =
    graph.rootId ??
    (graph.loss ? key(graph.loss) : ([...nodes].find(([, n]) => n.label === "Loss")?.[0] ?? ""));
  for (const edge of graph.edges) {
    if (edge.type && edge.type !== "AT_RELATES_TO") continue;
    const from = resolve(edge.sourceId, edge.sourceHID),
      to = resolve(edge.targetId, edge.targetHID);
    if (!from || !to) throw new Error("Unknown or ambiguous tree endpoint: " + edge.id);
    const p = edge.properties,
      target = nodes.get(to)!;
    if (!complete && (p.TailoredOut === true || target.label === "Environment")) continue;
    const gate = p.LogicOperator ?? (from === root ? "OR" : "AND");
    if (gate !== "AND" && gate !== "SAND" && gate !== "OR") throw new Error("Invalid gate: " + edge.id);
    children
      .get(from)!
      .push({ edge, to, gate, blocked: p.CompleteBlock === true && target.label === "Countermeasure" });
    incoming.set(to, incoming.get(to)! + 1);
  }
  const order = [...nodes.keys()].filter((id) => !incoming.get(id)).sort(cmp);
  const roots = order.slice();
  for (const id of order) {
    const arcs = children.get(id)!;
    arcs.sort(
      (a, b) =>
        Number(a.edge.properties.SANDSequence ?? 0) - Number(b.edge.properties.SANDSequence ?? 0) ||
        cmp(a.to, b.to) ||
        cmp(a.edge.id, b.edge.id),
    );
    for (const { to } of arcs) {
      const degree = incoming.get(to)! - 1;
      incoming.set(to, degree);
      if (!degree) order.push(to);
    }
  }
  if (order.length !== nodes.size) throw new Error("Cycle in Loss graph");
  return { nodes, children, order, roots, root };
}

export function evaluateCapacity(
  graph: LossGraph | { nodeCount: number; depth: number; width: number },
): LossTreePayload["capacity"] {
  let nodeCount: number, depth: number, width: number;
  if ("nodes" in graph) {
    const { order, children } = index(graph, true);
    const rank = new Map<string, number>(),
      counts: number[] = [];
    nodeCount = order.length;
    depth = 0;
    width = 0;
    for (const id of order) {
      const level = rank.get(id) ?? 0;
      counts[level] = (counts[level] ?? 0) + 1;
      width = Math.max(width, counts[level]);
      depth = Math.max(depth, level);
      for (const { to } of children.get(id)!) rank.set(to, Math.max(rank.get(to) ?? 0, level + 1));
    }
  } else ({ nodeCount, depth, width } = graph);
  const warnTriggered = nodeCount >= 800 || depth >= 16 || width >= 40;
  const violations = [
    nodeCount >= 1000 && "1,000 nodes",
    depth >= 20 && "depth 20",
    width >= 50 && "width 50",
  ].filter(Boolean);
  const limitExceeded = violations.length > 0;
  return {
    nodeCount,
    depth,
    width,
    limitExceeded,
    warnTriggered,
    message: warnTriggered
      ? (limitExceeded ? "Limit reached (" + violations.join(", ") + "). " : "Capacity warning. ") +
        "Decompose the system to create smaller trees."
      : undefined,
  };
}

export function applyRollupVisibility(graph: LossGraph, collapsed: Iterable<string>) {
  const { children, roots } = index(graph, true),
    folded = new Set(collapsed);
  const visible = new Set(roots),
    visibleEdges = new Set<string>(),
    hiddenCounts = new Map<string, number>();
  for (const id of visible)
    if (!folded.has(id))
      for (const { to, edge } of children.get(id)!) {
        visible.add(to);
        visibleEdges.add(edge.id);
      }
  for (const id of folded) {
    if (!visible.has(id)) continue;
    const hidden = new Set<string>();
    function visit(parent: string) {
      for (const { to } of children.get(parent)!) if (!visible.has(to) && !hidden.has(to)) hidden.add(to);
    }
    visit(id);
    for (const child of hidden) visit(child);
    hiddenCounts.set(id, hidden.size);
  }
  return {
    visible,
    visibleEdges,
    hiddenCounts,
    visibleNodes: graph.nodes.filter((n) => visible.has(key(n))),
    edges: graph.edges.filter((e) => visibleEdges.has(e.id)),
  };
}

type Indexed = ReturnType<typeof index>;
function routeCounts({ nodes, children, order, root }: Indexed) {
  const counts = new Map<string, bigint>(),
    rv = new Map<string, bigint>();
  for (const id of order.slice().reverse()) {
    const arcs = children.get(id)!,
      node = nodes.get(id)!;
    let total = 0n,
      open = 0n;
    if (!arcs.length) {
      if (id !== root && node.label !== "Environment") total = 1n;
      if (node.label === "Attack") open = 1n;
    }
    for (const a of arcs) {
      total += a.blocked ? 1n : counts.get(a.to)!;
      if (
        !a.blocked &&
        !(
          a.edge.properties.AllowedRV === true &&
          nodes.get(a.to)!.label === "Attack" &&
          !children.get(a.to)!.length
        )
      )
        open += rv.get(a.to)!;
    }
    counts.set(id, total);
    rv.set(id, open);
  }
  const total = counts.get(root) ?? 0n;
  return { counts, total, rvCount: rv.get(root) ?? 0n, saturated: total > 9223372036854775807n };
}
export function countPathsExact(graph: LossGraph): bigint {
  return routeCounts(index(graph)).total;
}
export function pathSummary(graph: LossGraph) {
  const { total, rvCount, saturated } = routeCounts(index(graph));
  return { totalExact: String(total), rvCountExact: String(rvCount), saturated, truncated: total > 10000n };
}

function inputs(n: LossNode, report?: (message: string) => void): Values {
  let v = n.properties.MetricsJSON;
  if (typeof v === "string")
    try {
      v = JSON.parse(v);
    } catch {
      report?.("Invalid MetricsJSON");
      return {};
    }
  if (v == null) return {};
  if (typeof v !== "object" || Array.isArray(v)) {
    report?.("Expected a metric object");
    return {};
  }
  const entries = Object.entries(v);
  if (entries.some(([, value]) => !Number.isFinite(value))) report?.("Ignored non-numeric metric");
  return Object.fromEntries(entries.filter(([, value]) => Number.isFinite(value)));
}
const leafVector = (data: Values, defs: MetricDefinition[]): Values =>
  Object.fromEntries(
    defs.map((d) => [d.metricName, Object.hasOwn(data, d.metricName) ? data[d.metricName] : d.leafDefault]),
  );
function thresholds(data: Values, defs: MetricDefinition[]) {
  return Object.fromEntries(
    defs
      .filter((d) => d.acceptanceThreshold != null && d.thresholdDirection && Object.hasOwn(data, d.metricName))
      .map((d) => [
        d.metricName,
        d.thresholdDirection === "ABOVE"
          ? data[d.metricName] >= d.acceptanceThreshold!
          : data[d.metricName] <= d.acceptanceThreshold!,
      ]),
  );
}
export function enumeratePaths(
  graph: LossGraph & { metricDefinitions?: MetricDefinition[] },
  limit = 10000,
): LossPathRow[] {
  const g = index(graph),
    { counts } = routeCounts(g),
    rows: LossPathRow[] = [],
    defs = graph.metricDefinitions ?? [];
  const max = Number.isNaN(limit) ? 0 : Math.min(10000, Math.max(0, Math.floor(limit)));
  const stack: LossNode[] = [];
  function visit(id: string, incoming?: Arc) {
    if (rows.length >= max || (!incoming?.blocked && !counts.get(id))) return;
    const node = g.nodes.get(id)!,
      arcs = g.children.get(id)!;
    stack.push(node);
    if (incoming?.blocked || !arcs.length) {
      const p = incoming?.edge.properties ?? {},
        allowed = p.AllowedRV === true;
      const status =
        node.label === "Attack" ? (allowed ? "RV_ALLOWED" : "RV") : isLeaf(node) ? "DERIVED" : "BLOCKED";
      const metrics = isLeaf(node) ? (defs.length ? leafVector(inputs(node), defs) : inputs(node)) : {};
      rows.push({
        index: rows.length + 1,
        nodeHIDs: stack.map((n) => n.hid),
        nodeNames: stack.map((n) => n.name),
        status,
        leafHID: node.hid,
        leafName: node.name,
        metrics,
        passFail: thresholds(metrics, defs),
        allowedRVReason: allowed ? String(p.AllowedRVReason ?? "") : null,
      });
    } else
      for (const arc of arcs) {
        visit(arc.to, arc);
        if (rows.length >= max) break;
      }
    stack.pop();
  }
  if (g.root) visit(g.root);
  return rows;
}

function combine(gate: LogicOperator, children: Values[], defs: MetricDefinition[]): Values {
  if (!children.length) return {};
  return Object.fromEntries(
    defs.map((d) => {
      const formula = gate === "AND" ? d.andFormula : gate === "OR" ? d.orFormula : d.sandFormula;
      const values = children.map((c) => c[d.metricName]);
      const result = values.reduce((a, b) =>
        formula === "SUM"
          ? a + b
          : formula === "PRODUCT"
            ? a * b
            : formula === "MIN"
              ? Math.min(a, b)
              : Math.max(a, b),
      );
      if (!Number.isFinite(result)) throw new RangeError("Metric overflow: " + d.metricName);
      return [d.metricName, result];
    }),
  );
}
type Scenario = { leaves: string[]; metrics: Values };
type Expression = { id: string; leaf?: string; gate: LogicOperator; branches: Expression[] };
type AnalysisGraph = LossGraph &
  Pick<LossTreePayload, "metricDefinitions"> &
  Partial<Pick<LossTreePayload, "analysisProfile">>;
export function evaluateMetrics(
  graph: AnalysisGraph,
  mode = graph.analysisProfile?.mode ?? "SCALAR",
  budget = graph.analysisProfile?.scenarioBudget ?? 1000,
) {
  const g = index(graph),
    defs = graph.metricDefinitions,
    byNode = new Map<string, Values>(),
    findings: { nodeId: string; message: string }[] = [];
  const expressions = new Map<string, Expression[]>(),
    leafInputs = new Map<string, Values>();
  if (!Number.isSafeInteger(budget) || budget < 1 || budget > 10000)
    throw new RangeError("Scenario budget must be between 1 and 10,000");
  const cap = budget;
  const names = new Set<string>();
  for (const d of defs) {
    if (!d.metricName.trim() || names.has(d.metricName) || !Number.isFinite(d.leafDefault))
      throw new Error("Invalid metric definition: " + d.metricName);
    if (![d.andFormula, d.orFormula, d.sandFormula].every((f) => ["SUM", "PRODUCT", "MIN", "MAX"].includes(f)))
      throw new Error("Invalid metric formula");
    names.add(d.metricName);
  }
  let truncated = false;
  const hasMetrics = (id: string) => !!Object.keys(byNode.get(id) ?? {}).length;
  for (const id of g.order.slice().reverse()) {
    const node = g.nodes.get(id)!,
      arcs = g.children.get(id)!;
    const warn = (message: string) => findings.push({ nodeId: id, message });
    const data = inputs(node, warn),
      leaf = !arcs.length && isLeaf(node);
    if (!leaf && Object.keys(data).length) warn("Ignored legacy branch or Countermeasure metric inputs");
    if (leaf) {
      const identity = node.uuid || node.hid || id;
      const vector = leafVector(data, defs);
      byNode.set(id, vector);
      leafInputs.set(identity, vector);
      expressions.set(id, [{ id, leaf: identity, gate: "AND", branches: [] }]);
      continue;
    }
    const gate = arcs[0]?.gate ?? "AND";
    if (arcs.some((a) => a.gate !== gate)) throw new Error("Mixed gate operators at " + id);
    const usable = arcs.filter((a) => !a.blocked && hasMetrics(a.to));
    // Required branches cannot be bypassed when one is completely blocked.
    if (gate !== "OR" && usable.length < arcs.length) usable.length = 0;
    byNode.set(
      id,
      combine(
        gate,
        usable.map((a) => byNode.get(a.to)!),
        defs,
      ),
    );
    if (mode !== "SCENARIO" || !usable.length) continue;
    let variants: Expression[][] = gate === "OR" ? [] : [[]];
    for (const arc of usable) {
      const choices = expressions.get(arc.to) ?? [];
      const next: Expression[][] = gate === "OR" ? variants : [];
      outer: for (const prefix of gate === "OR" ? [[]] : variants)
        for (const choice of choices) {
          if (next.length >= cap) {
            truncated = true;
            break outer;
          }
          next.push([...prefix, choice]);
        }
      variants = next;
    }
    expressions.set(
      id,
      variants.map((branches) => ({ id, gate, branches })),
    );
  }
  const scenarios: Scenario[] = [];
  for (const expr of expressions.get(g.root) ?? []) {
    if (mode !== "SCENARIO") break;
    const seen = new Set<string>(),
      decisions = new Map<string, string>();
    const projected = new Set<Expression>();
    let consistent = true;
    // Count an event once, including when two local cards share its Core identity.
    function project(e: Expression): Values | undefined {
      if (projected.has(e)) return;
      projected.add(e);
      if (e.leaf) {
        if (seen.has(e.leaf)) return;
        seen.add(e.leaf);
        return leafInputs.get(e.leaf);
      }
      if (e.gate === "OR") {
        const selected = e.branches[0].id;
        if (decisions.has(e.id) && decisions.get(e.id) !== selected) consistent = false;
        decisions.set(e.id, selected);
      }
      const vectors = e.branches.map(project).filter((v): v is Values => !!v);
      return vectors.length ? combine(e.gate, vectors, defs) : undefined;
    }
    const metrics = project(expr);
    if (consistent && metrics) scenarios.push({ leaves: [...seen], metrics });
  }
  const root =
    mode === "SCENARIO"
      ? combine(
          "OR",
          scenarios.map((s) => s.metrics),
          defs,
        )
      : (byNode.get(g.root) ?? {});
  byNode.set(g.root, root);
  return {
    root,
    byNode,
    passFail: thresholds(root, defs),
    scenarios,
    findings,
    truncated,
    assumptions:
      mode === "SCENARIO"
        ? [
            "Repeated Core events are perfectly correlated. Distinct stochastic events are assumed independent.",
            "Root bounds are per metric. Each scenario retains its complete vector.",
          ]
        : ["Scalar bounds treat each occurrence independently."],
  };
}
export const evaluateScalarMetrics = (graph: AnalysisGraph) => evaluateMetrics(graph, "SCALAR");
export const evaluateScenarioMetrics = (graph: AnalysisGraph, budget?: number) =>
  evaluateMetrics(graph, "SCENARIO", budget);
