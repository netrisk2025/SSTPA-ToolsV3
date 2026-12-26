// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import type {
  CoreNode,
  CoreRelationship,
  MetricDefinition,
  NodeLabel,
  TraceMatrixPayload,
} from "@/types/models";
import {
  NODE_SCHEMA,
  NODE_PROPERTY_GROUPS,
  PRIMARY_SECTIONS,
  REL_SCHEMA,
  relationshipRule,
  relationshipStereotype,
} from "./schema";
import { TOOL_MANIFESTS, getToolManifest, getToolsForNodeContext } from "./manifests";
import { createLayoutRunner } from "./elkLayout";
import {
  quoteSysMLName,
  formatNodeSnippet,
  tokenizeModelText,
  escapeCsvCell,
  serializeSvgElement,
} from "./sysmlFormat";
import {
  countPathsExact,
  pathSummary,
  enumeratePaths,
  evaluateCapacity,
  applyRollupVisibility,
  evaluateMetrics,
} from "./lossEngine";
import { validateGsn, exportGsnJson, exportGsnMarkdown } from "./gsnEngine";
import { buildControlsBaseline, validateTailoring, classifyControl, exportSrtm } from "./controlsEngine";
import { cycleTraceCell, traceReadiness, exportTraceMatrix } from "./traceEngine";

function node(hid: string, label: NodeLabel = "Attack", props: Record<string, unknown> = {}): CoreNode {
  return {
    hid,
    label,
    uuid: hid,
    name: hid,
    typeName: label,
    soiHID: "sys",
    properties: props,
    shortDescription: null,
    longDescription: null,
    owner: "owner",
    ownerEmail: "",
    creator: "",
    creatorEmail: "",
    created: "",
    lastTouch: "",
    versionId: "1",
  };
}
function edge(
  a: CoreNode,
  b: CoreNode,
  properties: Record<string, unknown> = {},
  type = "AT_RELATES_TO",
): CoreRelationship {
  return {
    id: a.hid + "-" + b.hid,
    sourceId: a.uuid,
    targetId: b.uuid,
    sourceHID: a.hid,
    targetHID: b.hid,
    sourceLabel: a.label,
    targetLabel: b.label,
    type,
    properties,
  };
}

describe("canonical notation", () => {
  it("covers all labels, sections and authorized requirement bearers", () => {
    expect(new Set(Object.values(NODE_SCHEMA).map((n) => n.hidPrefix)).size).toBe(39);
    expect(Object.keys(NODE_PROPERTY_GROUPS).sort()).toEqual(Object.keys(NODE_SCHEMA).sort());
    expect(PRIMARY_SECTIONS.map((x) => x.name)).toEqual([
      "Environment",
      "Connection",
      "Interface",
      "Function",
      "Element",
      "Purpose",
      "State",
      "Views",
      "Asset",
      "Security",
    ]);
    expect(REL_SCHEMA.filter((r) => r.type === "HAS_REQUIREMENT").flatMap((r) => r.sources)).toHaveLength(9);
    expect(NODE_SCHEMA.ControlAlgorithm.stereotype).toBe("«behavior : ControlAlgorithm»");
    expect(NODE_SCHEMA.Validation.stereotype).toBe("«verification» #validation");
    expect(NODE_SCHEMA.Component.stereotype).toBe("«part» #element");
    expect(NODE_SCHEMA.GsnStrategy.shape).toBe("gsn-strategy");
    expect(
      NODE_PROPERTY_GROUPS.Countermeasure.flatMap((g) => g.fields).find((f) => f.key === "MetricsJSON")
        ?.editable,
    ).toBe(false);
  });
  it("distinguishes overloaded and cross-system endpoints", () => {
    expect(relationshipRule("IMPLEMENTS", "Interface", "ProcessModel")).toBeUndefined();
    expect(relationshipRule("IMPLEMENTS", "SystemFunction", "ProcessModel")).toBeTruthy();
    expect(relationshipRule("PARENTS", "Requirement", "System")).toBeUndefined();
    expect(relationshipRule("PARENTS", "Requirement", "Requirement", true)).toBeTruthy();
    expect(relationshipRule("HOLDS", "Interface", "Asset", true)).toBeUndefined();
    expect(relationshipRule("PARTICIPATES_IN", "Interface", "Connection", true)).toBeTruthy();
    expect(relationshipStereotype(relationshipRule("AT_RELATES_TO", "Loss", "State")!, "SAND")).toBe(
      "«connector : AtSand»",
    );
    expect(relationshipStereotype(relationshipRule("AT_RELATES_TO", "Loss", "Environment")!, "SAND")).toBe(
      "«connector : AtAnd»",
    );
  });
  it("registers every add-on and its text authority", () => {
    expect(new Set(TOOL_MANIFESTS.map((m) => m.toolId)).size).toBe(17);
    expect(TOOL_MANIFESTS.filter((m) => m.changesCurrentSoI).map((m) => m.slug)).toEqual(["navigator"]);
    expect(getToolManifest("goalkeeper")).toMatchObject({
      modelTextLanguages: [],
      modelTextOnDemandDialog: true,
    });
    expect(getToolManifest("trace")?.modelTextEditable).toBe(false);
    expect(getToolsForNodeContext("Loss").map((m) => m.slug)).toContain("goalkeeper");
  });
});

describe("offline ELK", () => {
  const nodes = [
    { id: "parent", width: 312, height: 212 },
    { id: "child", width: 50, height: 48 },
  ];
  const edges = [{ id: "path", source: "parent", target: "child" }];
  it.each(["DOWN", "RIGHT"] as const)(
    "positions measured cards %s without fetching resources",
    async (direction) => {
      const http = vi.fn();
      vi.stubGlobal("fetch", http);
      const runner = createLayoutRunner();
      const result = await runner.run(nodes, edges, direction, 1);
      expect(result).not.toBeNull();
      const { parent, child } = result!.positions;
      expect(direction === "DOWN" ? child.y - parent.y : child.x - parent.x).toBeGreaterThan(
        direction === "DOWN" ? 212 : 312,
      );
      expect(http).not.toHaveBeenCalled();
      runner.dispose();
    },
  );
  it("drops older completions and out-of-order starts", async () => {
    const r = createLayoutRunner();
    const old = r.run(nodes, edges, "RIGHT", 5);
    const current = r.run(nodes, edges, "DOWN", 6);
    expect(await old).toBeNull();
    expect(await current).toBeTruthy();
    expect(await r.run(nodes, edges, "DOWN", 4)).toBeNull();
    const stale = r.run(nodes, edges, "DOWN", 7);
    r.cancel();
    expect(await stale).toBeNull();
    r.dispose();
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("model syntax and exports", () => {
  it("escapes unrestricted names and short names", () => {
    expect(quoteSysMLName("plain")).toBe("plain");
    expect(quoteSysMLName("part")).toBe("'part'");
    expect(quoteSysMLName("O'Neil\\a\n")).toBe("'O\\'Neil\\\\a\\n'");
    expect(formatNodeSnippet(node("EL_1.1_1", "Component"))).toBe("#element part <'EL_1.1_1'> 'EL_1.1_1';");
    expect(formatNodeSnippet(node("A"))).toBe("composite feature <'A'> A : Attack;");
    expect(formatNodeSnippet(node("views", "Perspective"))).toBe("");
  });
  it("preserves every source character in typed token spans", () => {
    const text =
      "#system part <'SYS_1.2_0'> 'Name' { // note\n attribute x : String = \"abc\"; //* note\n */ }";
    const spans = tokenizeModelText(text, "SYSML");
    expect(spans.map((s) => text.slice(s.start, s.end)).join("")).toBe(text);
    expect(spans.map((s) => s.kind)).toEqual(
      expect.arrayContaining(["keyword", "stereotype", "shortName", "comment", "operator", "name", "string"]),
    );
    expect(tokenizeModelText("feature", "KERML")[0].kind).toBe("keyword");
  });
  it("neutralizes formulas even after whitespace and quotes CSV cells", () => {
    expect(escapeCsvCell(" \t=1+2")).toBe("' \t=1+2");
    expect(escapeCsvCell('a,"b"')).toBe('"a,""b"""');
    expect(escapeCsvCell("@cmd")).toBe("'@cmd");
  });
  it("serializes independent SVG with no remote dependencies or active content", () => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 123 456");
    svg.innerHTML =
      '<style>@import "https://invalid";</style><script>bad()</script><text onclick="bad()">label</text><image href="https://invalid"/><path marker-end="url(#arrow)"/>';
    const result = serializeSvgElement(svg, "A & B");
    expect(result).toContain("A &amp; B");
    expect(result).toContain('width="123"');
    expect(result).toContain("url(#arrow)");
    expect(result).not.toMatch(/invalid|bad\(\)|onclick/);
    expect(svg.querySelector("script")).toBeTruthy();
  });
});

const cost: MetricDefinition = {
  metricName: "cost",
  metricDirection: "MINIMIZE",
  andFormula: "SUM",
  orFormula: "MIN",
  sandFormula: "SUM",
  leafDefault: 3,
  acceptanceThreshold: 4,
  thresholdDirection: "ABOVE",
};
const chance: MetricDefinition = {
  ...cost,
  metricName: "prob",
  andFormula: "PRODUCT",
  orFormula: "MAX",
  sandFormula: "PRODUCT",
  leafDefault: 0.5,
  acceptanceThreshold: 0.3,
  thresholdDirection: "BELOW",
};
const metricDefinitions = [cost, chance];
const root = node("loss", "Loss"),
  env = node("env", "Environment"),
  a = node("a", "State"),
  b = node("b", "State");
const leaf = node("exploit", "Attack", { AttackEventKind: "stochastic", MetricsJSON: '{"cost":5,"prob":0.2}' });
const diamond = {
  nodes: [root, env, a, b, leaf],
  edges: [
    edge(root, env, { LogicOperator: "AND" }),
    edge(root, a, { LogicOperator: "SAND", SANDSequence: 1 }),
    edge(root, b, { LogicOperator: "SAND", SANDSequence: 0 }),
    edge(a, leaf),
    edge(b, leaf),
  ],
  metricDefinitions,
};
function exponential(depth: number) {
  const nodes = [root],
    edges: CoreRelationship[] = [];
  let prior = [root];
  for (let i = 0; i < depth; i++) {
    const layer = [node(i + "-a"), node(i + "-b")];
    nodes.push(...layer);
    for (const src of prior) for (const dst of layer) edges.push(edge(src, dst));
    prior = layer;
  }
  return { nodes, edges };
}
describe("Loss graph", () => {
  it("combines scalar SAND inputs and correlates the same stochastic event", () => {
    const scalar = evaluateMetrics(diamond);
    expect(scalar.root.cost).toBe(10);
    expect(scalar.root.prob).toBeCloseTo(0.04);
    const scenario = evaluateMetrics(diamond, "SCENARIO");
    expect(scenario.scenarios).toHaveLength(1);
    expect(scenario.root).toEqual({ cost: 5, prob: 0.2 });
    expect(scenario.passFail).toEqual({ cost: true, prob: true });
    expect(enumeratePaths(diamond).map((p) => p.nodeHIDs[1])).toEqual(["b", "a"]);
  });
  it("keeps coherent OR alternatives and discloses bounded enumeration", () => {
    const alt = node("alt");
    const graph = { nodes: [root, leaf, alt], edges: [edge(root, leaf), edge(root, alt)], metricDefinitions };
    expect(evaluateMetrics(graph).root).toEqual({ cost: 3, prob: 0.5 });
    expect(evaluateMetrics(graph, "SCENARIO").scenarios.map((x) => x.metrics)).toEqual([
      { cost: 3, prob: 0.5 },
      { cost: 5, prob: 0.2 },
    ]);
    expect(evaluateMetrics(graph, "SCENARIO", 1).truncated).toBe(true);
  });
  it("ignores and reports legacy branch and Countermeasure values", () => {
    const branch = node("branch", "Attack", { MetricsJSON: { cost: 999 } }),
      cm = node("cm", "Countermeasure", { MetricsJSON: { cost: 500 } });
    const g = {
      nodes: [root, branch, cm, leaf],
      edges: [edge(root, branch), edge(branch, cm), edge(cm, leaf)],
      metricDefinitions,
    };
    const r = evaluateMetrics(g);
    expect(r.root.cost).toBe(5);
    expect(r.findings.map((f) => f.nodeId).sort()).toEqual(["branch", "cm"]);
    expect(cm.properties.MetricsJSON).toEqual({ cost: 500 });
    g.edges[1] = edge(branch, cm, { CompleteBlock: true });
    expect(evaluateMetrics(g).root).toEqual({});
    expect(enumeratePaths(g)[0].status).toBe("BLOCKED");
    expect(pathSummary(g).rvCountExact).toBe("0");
  });
  it("excludes tailored branches and environmental context, including for residual counts", () => {
    const other = node("other");
    const g = {
      nodes: [root, env, leaf, other],
      edges: [
        edge(root, env),
        edge(root, leaf, { AllowedRV: true, AllowedRVReason: "accepted after review" }),
        edge(root, other, { TailoredOut: true }),
      ],
      metricDefinitions,
    };
    expect(countPathsExact(g)).toBe(1n);
    expect(pathSummary(g).rvCountExact).toBe("0");
    expect(enumeratePaths(g)[0].status).toBe("RV_ALLOWED");
    expect(evaluateMetrics(g).root.cost).toBe(5);
  });
  it("counts beyond int64 using DAG dynamic programming", () => {
    const g = exponential(70);
    expect(countPathsExact(g)).toBe(2n ** 70n);
    expect(pathSummary(g).saturated).toBe(true);
  });
  it("materializes only the deterministic 10,000-path prefix", () => {
    const g = exponential(14),
      rows = enumeratePaths(g, 15000);
    expect(rows).toHaveLength(10000);
    expect(pathSummary(g).truncated).toBe(true);
    expect(enumeratePaths({ ...g, edges: [...g.edges].reverse() }, 3)).toEqual(rows.slice(0, 3));
  });
  it("rejects cycles before traversal", () => {
    expect(() => countPathsExact({ ...diamond, edges: [...diamond.edges, edge(leaf, a)] })).toThrow(/Cycle/);
  });
  it.each([
    [799, 15, 39, false, false],
    [800, 1, 1, true, false],
    [999, 1, 1, true, false],
    [1000, 1, 1, true, true],
    [1, 16, 1, true, false],
    [1, 20, 1, true, true],
    [1, 1, 40, true, false],
    [1, 1, 50, true, true],
  ] as const)(
    "evaluates inclusive bounds at %i/%i/%i",
    (nodeCount, depth, width, warnTriggered, limitExceeded) => {
      expect(evaluateCapacity({ nodeCount, depth, width })).toMatchObject({ warnTriggered, limitExceeded });
    },
  );
  it("measures tailored and rolled-up nodes and retains shared descendants", () => {
    expect(evaluateCapacity(diamond)).toMatchObject({ nodeCount: 5, depth: 2, width: 3 });
    const one = applyRollupVisibility(diamond, ["a"]);
    expect(one.visible.has("exploit")).toBe(true);
    expect(one.hiddenCounts.get("a")).toBe(0);
    const both = applyRollupVisibility(diamond, ["a", "b"]);
    expect(both.visible.has("exploit")).toBe(false);
    expect(both.hiddenCounts.get("a")).toBe(1);
    expect(countPathsExact(diamond)).toBe(2n);
    const targets = Array.from({ length: 50 }, (_, i) => node(String(i)));
    expect(
      evaluateCapacity({
        nodes: [root, ...targets],
        edges: targets.map((n) => edge(root, n, { TailoredOut: true })),
      }).limitExceeded,
    ).toBe(true);
  });
});

describe("GSN v3", () => {
  const goal = node("G", "GsnGoal", { GoalStatement: "The whole argument" }),
    solution = node("S", "GsnSolution"),
    ctx = node("C", "GsnContext"),
    ev = node("V", "Verification");
  const graph = {
    rootGoal: goal,
    nodes: [goal, solution, ctx],
    evidence: [ev],
    edges: [
      edge(goal, solution, {}, "SUPPORTED_BY"),
      edge(goal, ctx, {}, "IN_CONTEXT_OF"),
      edge(solution, ev, {}, "HAS_VERIFICATION"),
    ],
  };
  it("accepts one supported root and exports evidence and statements", () => {
    expect(validateGsn(graph).complete).toBe(true);
    expect(exportGsnMarkdown(graph)).toContain("The whole argument");
    expect(JSON.parse(exportGsnJson(graph)).evidence[0].hid).toBe("V");
  });
  it("flags cycles, unsupported endpoints, multiple roots and missing evidence", () => {
    const extra = node("G2", "GsnGoal");
    const bad = {
      ...graph,
      nodes: [...graph.nodes, extra],
      edges: graph.edges.slice(0, 2).concat(edge(solution, goal, {}, "SUPPORTED_BY")),
    };
    expect(validateGsn(bad).findings.map((f) => f.code)).toEqual(
      expect.arrayContaining(["NO_EVIDENCE", "ROOT_COUNT", "INVALID_EDGE", "UNREACHABLE"]),
    );
    expect(
      validateGsn({ ...graph, edges: [...graph.edges, edge(goal, goal, {}, "SUPPORTED_BY")] }).findings.some(
        (f) => f.code === "CYCLE",
      ),
    ).toBe(true);
    expect(validateGsn({ nodes: [goal], edges: [] }).undeveloped).toEqual(["G"]);
  });
  it("allows incremental repair without declaring the argument valid", () => {
    const legacy = { ...graph, edges: [graph.edges[0], graph.edges[0], graph.edges[1]] };
    const partial = { ...legacy, edges: graph.edges.slice(0, 2) };
    expect(validateGsn(partial, legacy)).toMatchObject({ canCommit: true, valid: false });
    expect(validateGsn(legacy, partial).canCommit).toBe(false);
  });
});
describe("controls", () => {
  const row = {
    externalId: "AC-1",
    name: "=Unsafe",
    properties: {
      Privacy: "+",
      ConfidentialityLOW: "X",
      IntegrityHIGH: "+",
      AvailabilityHIGH: "X",
      AvailabilityLOW: "--",
    },
  };
  const controls = buildControlsBaseline(
    [row, row],
    { confidentiality: "LOW", integrity: "HIGH", availability: "LOW" },
    [{ controlId: "AC-1", controlName: "AC", family: "AC", source: "CSA" }],
  );
  it("unions C, I and A independently and merges unique provenance", () => {
    expect(controls).toHaveLength(1);
    expect(controls[0].selectedBy.map((r) => r.basis)).toEqual([
      "PrivacyBaseline",
      "Confidentiality",
      "Integrity",
      "CSA",
    ]);
    expect(controls[0].sources).toEqual(["CNSSI1253", "CSA"]);
    expect(
      buildControlsBaseline([row], { confidentiality: "NONE", integrity: "NONE", availability: "NONE" }),
    ).toEqual([]);
  });
  it("classifies mappings and requires a nonblank tailoring rationale", () => {
    const c = controls[0],
      out = { ...c, tailoredOut: true, tailorReason: " " };
    expect(classifyControl(c)).toBe("Incomplete");
    expect(classifyControl(out)).toBe("Error");
    expect(validateTailoring([out])).toHaveLength(1);
    expect(classifyControl({ ...out, tailorReason: "Approved exception" })).toBe("Tailored");
    expect(classifyControl({ ...c, mappedControlHID: "CTRL", requirementCount: 1 })).toBe("Implemented");
    expect(exportSrtm(controls)).toContain("'=Unsafe");
    expect(exportSrtm(controls, "md")).toContain("| AC-1 |");
  });
});
describe("trace matrix", () => {
  const matrix: TraceMatrixPayload = {
    asset: node("asset", "Asset"),
    entities: [node("=1", "Interface"), node("f", "SystemFunction"), node("c", "Component")],
    states: [a, b],
    status: "CONTAINS_INVALIDATIONS",
    readiness: { ready: 0, partial: 0, notTraced: 0 },
    cells: [
      { entityHID: "=1", stateHID: "a", relType: "HOLDS", status: "CURRENT" },
      { entityHID: "=1", stateHID: "a", relType: "USES", status: "SUPERSEDED" },
      { entityHID: "f", stateHID: "b", relType: "USES", status: "INVALIDATED" },
    ],
  };
  it("cycles through four states and current traces outrank historical ones", () => {
    expect(([null, "HOLDS", "TRANSPORTS", "USES"] as const).map(cycleTraceCell)).toEqual([
      "HOLDS",
      "TRANSPORTS",
      "USES",
      null,
    ]);
    expect(traceReadiness(matrix)).toEqual({ ready: 1, partial: 1, notTraced: 1 });
    expect(exportTraceMatrix(matrix)).toContain("'=1");
    expect(exportTraceMatrix(matrix, "md")).toContain("HOLDS CURRENT");
    expect(JSON.parse(exportTraceMatrix(matrix, "json")).cells).toEqual(matrix.cells);
  });
});

describe("analysis safeguards", () => {
  it("limits graph-local OR choices to consistent shared decisions", () => {
    const branch = node("branch"),
      alternate = node("alternative");
    const graph = {
      nodes: [root, a, b, branch, leaf, alternate],
      edges: [
        edge(root, a, { LogicOperator: "AND" }),
        edge(root, b, { LogicOperator: "AND" }),
        edge(a, branch),
        edge(b, branch),
        edge(branch, leaf, { LogicOperator: "OR" }),
        edge(branch, alternate, { LogicOperator: "OR" }),
      ],
      metricDefinitions,
    };
    const result = evaluateMetrics(graph, "SCENARIO");
    expect(result.scenarios.map((s) => s.metrics.cost)).toEqual([3, 5]);
    expect(result.root.cost).toBe(3);
  });
  it("rejects duplicate metrics, mixed gate operators and numeric overflow", () => {
    expect(() => evaluateMetrics({ ...diamond, metricDefinitions: [cost, cost] })).toThrow(/metric definition/);
    expect(() =>
      evaluateMetrics({
        ...diamond,
        edges: [edge(root, a, { LogicOperator: "AND" }), edge(root, b, { LogicOperator: "OR" })],
      }),
    ).toThrow(/Mixed gate/);
    const huge = node("x", "Attack", { MetricsJSON: { cost: Number.MAX_VALUE } });
    expect(() =>
      evaluateMetrics({
        nodes: [root, a, b, huge],
        edges: [
          edge(root, a, { LogicOperator: "AND" }),
          edge(root, b, { LogicOperator: "AND" }),
          edge(a, huge),
          edge(b, huge),
        ],
        metricDefinitions,
      }),
    ).toThrow(/overflow/);
  });
});

it("ignores categorization rationale when all three impacts are NONE", () => {
  const impacts = {
    confidentiality: "NONE",
    integrity: "NONE",
    availability: "NONE",
    rationale: "Non-NSS",
  } as const;
  const privacy = { externalId: "AC-2", name: "Privacy", properties: { Privacy: "+" } };
  expect(buildControlsBaseline([privacy], impacts)).toEqual([]);
});
