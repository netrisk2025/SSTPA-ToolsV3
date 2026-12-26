import { describe, expect, it } from "vitest";
import type { CoreNode, CoreRelationship, LossTreePayload } from "@/types/models";
import { createLayoutRunner } from "@/domain/elkLayout";
import { polylineRoute } from "@/components/sysml/edgeGeometry";
import { indexGraph } from "./support/graph";
import { stripLayoutPadding, type LayoutPadding } from "./support/toolSupport";
import { addChild, blockingFindings, draftFrom, treeModel } from "./lossDraft";
import { describePath, residualReportHtml } from "./lossPaths";
import { treeMenu, type MenuHandlers } from "./lossMenu";

function makeNode(hid: string, label: CoreNode["label"], name: string, properties: Record<string, unknown> = {}): CoreNode {
  return {
    uuid: `uuid-${hid}`,
    hid,
    label,
    typeName: label,
    soiHID: "SYS_1",
    name,
    shortDescription: null,
    longDescription: null,
    owner: "analyst",
    ownerEmail: "analyst@example.com",
    creator: "analyst",
    creatorEmail: "analyst@example.com",
    created: "2026-01-01T00:00:00Z",
    lastTouch: "2026-01-01T00:00:00Z",
    versionId: "1",
    properties,
  };
}

function makeEdge(
  id: string,
  source: CoreNode,
  target: CoreNode,
  type = "AT_RELATES_TO",
  properties: Record<string, unknown> = { LogicOperator: "OR" },
): CoreRelationship {
  return {
    id,
    type,
    sourceId: source.hid,
    sourceHID: source.hid,
    sourceLabel: source.label,
    targetId: target.hid,
    targetHID: target.hid,
    targetLabel: target.label,
    properties,
  };
}

describe("Loss Tool Down-layout gate pill clearance", () => {
  it("keeps long/skip-level connector gate pills clear of every adjacent compartment card", async () => {
    const pad: LayoutPadding = { top: 16, right: 24, bottom: 24, left: 24 };
    const cards = [
      { id: "LOS_1_1", width: 220, height: 76 },
      { id: "ENV_1_1", width: 200, height: 68 },
      { id: "ST_1_1", width: 200, height: 68 },
      { id: "ST_1_2", width: 200, height: 68 },
      { id: "EL_1_1", width: 220, height: 76 },
      { id: "EL_1_2", width: 220, height: 76 },
      { id: "ATK_1_1", width: 240, height: 96 },
      { id: "CM_1_1", width: 220, height: 76 },
      { id: "ATK_1_2", width: 240, height: 96 },
    ];
    // Include skip-level connectors (e.g. ST_1_2 -> ATK_1_2 skipping EL layer, EL_1_1 -> ATK_1_2 skipping CM layer).
    const edges = [
      { id: "e1", sourceId: "LOS_1_1", targetId: "ENV_1_1" },
      { id: "e2", sourceId: "LOS_1_1", targetId: "ST_1_1" },
      { id: "e3", sourceId: "LOS_1_1", targetId: "ST_1_2" },
      { id: "e4", sourceId: "ST_1_1", targetId: "EL_1_1" },
      { id: "e5", sourceId: "ST_1_1", targetId: "EL_1_2" },
      { id: "e6", sourceId: "EL_1_1", targetId: "ATK_1_1" },
      { id: "e7", sourceId: "ATK_1_1", targetId: "CM_1_1" },
      { id: "e8", sourceId: "CM_1_1", targetId: "ATK_1_2" },
      { id: "skip1", sourceId: "ST_1_2", targetId: "ATK_1_2" },
      { id: "skip2", sourceId: "EL_1_2", targetId: "ATK_1_2" },
    ];

    const realSizes = new Map(cards.map((c) => [c.id, { width: c.width, height: c.height }]));
    const padded = cards.map((c) => ({
      id: c.id,
      width: c.width + pad.left + pad.right,
      height: c.height + pad.top + pad.bottom,
    }));

    const runner = createLayoutRunner();
    const raw = await runner.run(padded, edges, "DOWN");
    runner.dispose();
    expect(raw).not.toBeNull();

    const adjusted = stripLayoutPadding(raw!, realSizes, pad);

    // Worst-case gate pill size ("SAND 0": ~52x18 -> halfWidth=26, halfHeight=9).
    const pillHalfW = 26;
    const pillHalfH = 9;

    for (const edge of adjusted.edges ?? []) {
      const section = edge.sections?.[0];
      expect(section).toBeDefined();
      const points = [section!.startPoint, ...(section!.bendPoints ?? []), section!.endPoint];
      const { mid } = polylineRoute(points);

      const pillLeft = mid.x - pillHalfW;
      const pillRight = mid.x + pillHalfW;
      const pillTop = mid.y - pillHalfH;
      const pillBottom = mid.y + pillHalfH;

      for (const card of cards) {
        const pos = adjusted.positions[card.id];
        const overlapsX = pillRight > pos.x && pillLeft < pos.x + card.width;
        const overlapsY = pillBottom > pos.y && pillTop < pos.y + card.height;
        expect(overlapsX && overlapsY, `Edge ${edge.id} pill overlaps card ${card.id}`).toBe(false);
      }
    }
  });
});

describe("Loss Tool RV PDF report, Clone Countermeasure menu, and AllowedRV validation", () => {
  const loss = makeNode("LOS_1_1", "Loss", "Loss of <Telemetry>", { AttackTreeVersion: 3, AttackTreeStatus: "ANALYST_REFINED" });
  const env = makeNode("ENV_1_1", "Environment", "Orbit");
  const state = makeNode("ST_1_1", "State", "Nominal");
  const entity = makeNode("EL_1_1", "Component", "Transponder");
  const attack = makeNode("ATK_1_1", "Attack", "RF Jamming", { AttackLevel: "TACTIC", ReferenceFramework: "ATT&CK", ReferenceID: "T1499" });
  const sec = makeNode("SEC_1_1", "Security", "Security");
  const cm = makeNode("CM_1_1", "Countermeasure", "Spread Spectrum");

  const payload: LossTreePayload = {
    loss,
    asset: makeNode("AST_1_1", "Asset", "Command Link"),
    environment: env,
    rootGoal: null,
    nodes: [loss, env, state, entity, attack],
    edges: [
      makeEdge("e-env", loss, env, "AT_RELATES_TO", { LogicOperator: "AND" }),
      makeEdge("e-st", loss, state, "AT_RELATES_TO", { LogicOperator: "OR" }),
      makeEdge("e-el", state, entity, "AT_RELATES_TO", { LogicOperator: "OR" }),
      makeEdge("e-atk", entity, attack, "AT_RELATES_TO", { LogicOperator: "OR" }),
    ],
    metricDefinitions: [
      {
        metricName: "AttackCost",
        metricDirection: "MINIMIZE",
        leafDefault: 0,
        andFormula: "SUM",
        orFormula: "MIN",
        sandFormula: "SUM",
        acceptanceThreshold: 100,
        thresholdDirection: "ABOVE",
      },
    ],
    analysisProfile: { mode: "SCALAR", scenarioBudget: 1000 },
    view: {
      schemaVersion: "1.0",
      direction: "DOWN",
      viewport: { x: 0, y: 0, zoom: 1 },
      positions: {},
      collapsedNodeIds: [],
      visibleNodeProps: [],
      visibleMetricProps: [],
      typeColors: {},
    },
    findings: [],
    capacity: { nodeCount: 5, depth: 3, width: 2, limitExceeded: false, warnTriggered: false },
    pathCountExact: "1",
    pathCountSaturated: false,
  };

  const live = indexGraph(
    [loss, env, state, entity, attack, sec, cm],
    [
      makeEdge("r1", loss, env, "HAS_ENVIRONMENT", {}),
      makeEdge("r2", attack, entity, "EXPLOITS", {}),
    ],
  );

  it("exposes Clone Countermeasure from Reference in Attack context menu and stages BLOCKS + AT_RELATES_TO", () => {
    const draft = draftFrom(payload);
    const model = treeModel(payload, draft, live);
    let clonedFor = "";
    const noop = () => {};
    const handlers: MenuHandlers = {
      inspect: noop,
      openLoss: noop,
      defineMetrics: noop,
      rebuild: noop,
      gate: noop,
      addChild: noop,
      cloneAttack: noop,
      cloneCountermeasure: (hid) => {
        clonedFor = hid;
      },
      expand: noop,
      ask: noop,
      clear: noop,
      remove: noop,
      fold: noop,
      unfoldAll: noop,
      arrange: noop,
      colors: noop,
      compartments: noop,
    };

    const items = treeMenu({ type: "node", id: attack.hid }, model, live, [], false, handlers);
    const cloneItem = items.find((item) => "label" in item && item.label === "Clone Countermeasure from Reference");
    expect(cloneItem).toBeDefined();
    expect(cloneItem && "disabled" in cloneItem ? cloneItem.disabled : true).toBe(false);
    if (cloneItem && "onSelect" in cloneItem) cloneItem.onSelect();
    expect(clonedFor).toBe(attack.hid);

    const staged = addChild(draft, model, live, attack.hid, {
      target: { hid: cm.hid, label: "Countermeasure" },
      relationships: [{ sourceId: "$self", type: "BLOCKS", targetId: attack.hid }],
    });
    expect(staged.relCreates).toContainEqual({ sourceId: cm.hid, type: "BLOCKS", targetId: attack.hid });
    expect(staged.edges.some((e) => e.sourceHID === attack.hid && e.targetHID === cm.hid)).toBe(true);
  });

  it("generates escaped print-ready RV HTML with exact count and 10,000-route truncation note", () => {
    const draft = draftFrom(payload);
    const model = treeModel(payload, draft, live);
    const view = describePath(
      { index: 1, nodeHIDs: [loss.hid, state.hid, entity.hid, attack.hid], metrics: { AttackCost: 50 } },
      model,
      payload.metricDefinitions,
    );
    const html = residualReportHtml(payload, model, [view], { rvCountExact: "12345678901234567890", truncated: true });
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("Loss of &lt;Telemetry&gt;");
    expect(html).toContain("12,345,678,901,234,567,890");
    expect(html).toContain("Truncated to the first 10,000 routes in deterministic order");
    expect(html).toContain("RV-1");
    expect(html).toContain("FAIL");
  });

  it("flags AllowedRVReason shorter than 20 characters as a blocking finding", () => {
    const draft = draftFrom(payload);
    draft.edges = draft.edges.map((e) =>
      e.id === "e-atk" ? { ...e, properties: { ...e.properties, AllowedRV: true, AllowedRVReason: "too short" } } : e,
    );
    const model = treeModel(payload, draft, live);
    const findings = blockingFindings(model, draft, live);
    expect(findings.some((f) => f.severity === "ERROR" && f.message.includes("20 characters"))).toBe(true);
  });
});
