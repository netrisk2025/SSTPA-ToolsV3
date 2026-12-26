import { describe, expect, it } from "vitest";
import type { CoreNode } from "@/types/models";
import { indexGraph } from "../loss/support/graph";
import { addRelationship, applyDraft, draftRequest, EMPTY_DRAFT, removeAttack, type AttackDraft } from "./attackModel";

function node(hid: string, label: CoreNode["label"], name: string): CoreNode {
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
    properties: label === "Attack" ? { AttackLevel: "TACTIC" } : {},
  };
}

describe("Attack Tool inline Create Hazard staging", () => {
  it("stages (:Hazard) linked via HAS_HAZARD from Environment and USES_ATTACK to Attack", () => {
    const env = node("ENV_1_1", "Environment", "Operational Orbit");
    const atk = node("ATK_1_1", "Attack", "Command Injection");
    const live = indexGraph([env, atk], []);

    const tempId = "$haz00001";
    let draft: AttackDraft = {
      ...EMPTY_DRAFT,
      creates: [{ tempId, label: "Hazard", properties: { Name: "Uncommanded Thruster Fire", ShortDescription: "Adversary injects maneuver command." } }],
    };
    draft = addRelationship(draft, live, env.hid, "HAS_HAZARD", tempId);
    draft = addRelationship(draft, live, tempId, "USES_ATTACK", atk.hid);

    const view = applyDraft(live, draft, "SYS_1");
    expect(view.node(tempId)?.label).toBe("Hazard");
    expect(view.in(atk.hid, "USES_ATTACK").map((e) => e.sourceHID)).toEqual([tempId]);
    expect(view.out(env.hid, "HAS_HAZARD").map((e) => e.targetHID)).toEqual([tempId]);

    const req = draftRequest(draft, "SYS_1");
    expect(req.toolId).toBe("sstpa.attack");
    expect(req.createNodes).toEqual([
      { tempId, label: "Hazard", properties: { Name: "Uncommanded Thruster Fire", ShortDescription: "Adversary injects maneuver command." } },
    ]);
    expect(req.createRelationships).toEqual([
      { sourceId: "ENV_1_1", type: "HAS_HAZARD", targetId: tempId },
      { sourceId: tempId, type: "USES_ATTACK", targetId: "ATK_1_1" },
    ]);

    const cleaned = removeAttack(draft, live, tempId);
    expect(cleaned.creates).toHaveLength(0);
    expect(cleaned.relCreates).toHaveLength(0);
  });
});
