import { describe, expect, it } from "vitest";
import type { CoreNode, CoreRelationship, NodeLabel } from "@/types/models";
import { draftNode } from "../assets/toolkit/delta";
import { indexGraph } from "../assets/toolkit/graph";
import { generationDelta, missingTuples } from "./lossGeneration";

const node = (label: NodeLabel, hid: string, name: string, properties: Record<string, unknown> = {}): CoreNode => ({ ...draftNode(label), hid, uuid: hid, name, properties });
const link = (type: string, source: CoreNode, target: CoreNode): CoreRelationship => ({
  id: `${source.hid}-${type}-${target.hid}`,
  type,
  sourceId: source.hid,
  sourceHID: source.hid,
  sourceLabel: source.label,
  targetId: target.hid,
  targetHID: target.hid,
  targetLabel: target.label,
  properties: {},
});

const asset = node("Asset", "AST_1_1", "Keys", { MissionCritical: true, MissionLevel: 3, Confidentiality: true, NonRepudiation: true });
const orbit = node("Environment", "ENV_1_1", "Orbit");
const ground = node("Environment", "ENV_1_2", "Ground");

describe("missingTuples", () => {
  it("covers every criticality, assurance and environment without a Loss", () => {
    const covered = node("Loss", "LOS_1_1", "Covered", { MissionCritical: true, Confidentiality: true });
    const index = indexGraph([asset, orbit, ground, covered], [link("HAS_LOSS", asset, covered), link("HAS_ENVIRONMENT", covered, orbit)]);
    expect(missingTuples(index).map((tuple) => tuple.key)).toEqual([
      "AST_1_1/Mission/Confidentiality/ENV_1_2",
      "AST_1_1/Mission/NonRepudiation/ENV_1_1",
      "AST_1_1/Mission/NonRepudiation/ENV_1_2",
    ]);
    expect(missingTuples(index, { environment: "ENV_1_1" })).toHaveLength(1);
    expect(missingTuples(index, { asset: "AST_1_9" })).toHaveLength(0);
  });

  it("allocates an unallocated Loss once before creating another", () => {
    const loose = node("Loss", "LOS_1_1", "Loose", { MissionCritical: true, Confidentiality: true });
    const index = indexGraph([asset, orbit, ground, loose], [link("HAS_LOSS", asset, loose)]);
    const tuples = missingTuples(index).filter((tuple) => tuple.assurance === "Confidentiality");
    expect(tuples.map((tuple) => tuple.reuse?.hid)).toEqual(["LOS_1_1", undefined]);
    const delta = generationDelta(tuples);
    expect(delta.createNodes?.filter((item) => item.label === "Loss")).toHaveLength(1);
    expect(delta.createRelationships).toContainEqual({ sourceId: "LOS_1_1", targetId: "ENV_1_1", type: "HAS_ENVIRONMENT" });
  });

  it("suffixes a Loss name that is already in use", () => {
    const taken = node("Loss", "LOS_1_1", "Compromise Keys Mission Confidentiality in Orbit");
    const [first] = missingTuples(indexGraph([asset, orbit, taken], []));
    expect(first.name).toBe("Compromise Keys Mission Confidentiality in Orbit 2");
  });
});

describe("generationDelta", () => {
  it("writes the specified Loss and Goal text", () => {
    const [tuple] = missingTuples(indexGraph([asset, orbit], []), {}).filter((item) => item.assurance === "NonRepudiation");
    const [loss, goal] = generationDelta([tuple]).createNodes!;
    expect(loss.properties).toEqual({
      Name: "Compromise Keys Mission Non-Repudiation in Orbit",
      ShortDescription: "Loss of Non-Repudiation of Keys (Mission) in the Orbit environment.",
      MissionCritical: true,
      MissionLevel: 3,
      NonRepudiation: true,
    });
    expect(goal).toMatchObject({ parentRelType: "HAS_GOAL", properties: { GoalStatement: "The Mission of Non-Repudiation of Keys in Orbit is acceptable." } });
  });

  it("does not repeat an existing root Goal", () => {
    const goal = node("GsnGoal", "G_1_1", "G", { GoalStatement: "The Mission of Confidentiality of Keys in Orbit is acceptable." });
    const [tuple] = missingTuples(indexGraph([asset, orbit, goal], [link("HAS_GOAL", asset, goal)]));
    expect(generationDelta([tuple]).createNodes?.map((item) => item.label)).toEqual(["Loss"]);
  });
});
