import { describe, expect, it } from "vitest";
import type { CoreNode, CoreRelationship, NodeLabel } from "@/types/models";
import { draftNode } from "../assets/toolkit/delta";
import { indexGraph } from "../assets/toolkit/graph";
import { criticalityMismatch, traceFindings } from "./findings";

const node = (label: NodeLabel, hid: string, properties: Record<string, unknown> = {}): CoreNode => ({ ...draftNode(label), hid, uuid: hid, name: hid, properties });
let serial = 0;
const link = (type: string, source: CoreNode, target: CoreNode, properties: Record<string, unknown> = {}): CoreRelationship => ({
  id: String(++serial),
  type,
  sourceId: source.hid,
  sourceHID: source.hid,
  sourceLabel: source.label,
  targetId: target.hid,
  targetHID: target.hid,
  targetLabel: target.label,
  properties,
});
const categories = (nodes: CoreNode[], relationships: CoreRelationship[]) => traceFindings(indexGraph(nodes, relationships)).map((finding) => finding.category);

const asset = node("Asset", "AST", { MissionCritical: true, MissionLevel: 2 });
const loss = node("Loss", "LOS");
const state = node("State", "ST");
const orbit = node("Environment", "ENV");
const entity = node("Component", "EL", { MissionCritical: true, MissionLevel: 2 });
const requirement = (hid: string, properties = {}) => node("Requirement", hid, { RStatement: "EL SHALL protect the Privacy of AST.", ...properties });
const base = [link("HAS_LOSS", asset, loss), link("VALID_IN", state, orbit)];
const trace = (status: string, stateHid = "ST") => link("HOLDS", entity, asset, { TraceStatus: status, TraceStateHID: stateHid });

describe("traceFindings", () => {
  it("reports nothing for a consistent trace", () => {
    const need = requirement("REQ");
    expect(categories([asset, loss, state, orbit, entity, need], [...base, trace("CURRENT"), link("HAS_REQUIREMENT", entity, need)])).toEqual([]);
  });

  it("treats a connector to a missing State as invalidated", () => {
    const found = categories([asset, loss, state, orbit, node("Component", "EL")], [...base, trace("CURRENT", "GONE")]);
    expect(found).toEqual(["Unassigned Entities", "Invalidated Relationships", "Loss Trees With No Trace Data"]);
  });

  it("suppresses acknowledged invalidations", () => {
    const acknowledged = link("HOLDS", entity, asset, { TraceStatus: "INVALIDATED", TraceStateHID: "ST", AcknowledgedInvalidation: true });
    expect(categories([asset, loss, state, orbit, entity], [...base, acknowledged])).not.toContain("Invalidated Relationships");
  });

  it("reports a superseded connector only while nothing replaces it", () => {
    const nodes = [asset, loss, state, orbit, entity];
    expect(categories(nodes, [...base, trace("SUPERSEDED"), trace("CURRENT")])).not.toContain("Superseded Relationships");
    expect(categories(nodes, [...base, trace("SUPERSEDED")])).toContain("Superseded Relationships");
  });

  it("separates partial from absent trace data", () => {
    const other = node("Interface", "INT");
    const stale = link("USES", other, asset, { TraceStatus: "SUPERSEDED", TraceStateHID: "ST" });
    const found = categories([asset, loss, state, orbit, entity, other], [...base, trace("CURRENT"), stale]);
    expect(found).toContain("Loss Trees With Partial Trace Data");
    expect(found).not.toContain("Loss Trees With No Trace Data");
  });

  it("finds orphaned and duplicate protection Requirements and unscoped States", () => {
    const [first, second] = [requirement("REQ1", { Orphan: true }), requirement("REQ2")];
    const found = categories(
      [asset, state, entity, first, second],
      [trace("CURRENT"), link("HAS_REQUIREMENT", entity, first), link("HAS_REQUIREMENT", entity, second)],
    );
    expect(found).toEqual(["Duplicate Protection Requirements", "Orphaned Requirements", "States Not Assigned to Any Environment"]);
  });
});

it("criticalityMismatch compares the union of flags and the maximum Level", () => {
  const low = node("Asset", "A2", { MissionCritical: true, MissionLevel: 1, Privacy: true });
  expect(criticalityMismatch(entity, [asset])).toEqual([]);
  expect(criticalityMismatch(entity, [low, asset])).toEqual(["Privacy"]);
  expect(criticalityMismatch(entity, [])).toEqual(["Mission", "Mission Level"]);
});
