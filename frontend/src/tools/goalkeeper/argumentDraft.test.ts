import { describe, expect, it } from "vitest";
import type { CoreNode, NodeLabel } from "@/types/models";
import { draftNode } from "../assets/toolkit/delta";
import {
  addLink,
  addNode,
  applyDraft,
  argumentRequest,
  blockingFindings,
  deleteNodes,
  deletionSet,
  editNode,
  EMPTY_ARGUMENT,
  linkProblem,
  pathToRoot,
  readView,
  removeLink,
  visibleIds,
  type Argument,
} from "./argumentDraft";

const node = (label: NodeLabel, hid: string, properties: Record<string, unknown> = {}): CoreNode => ({ ...draftNode(label), hid, uuid: hid, soiHID: "SYS", name: hid, properties });
const root = node("GsnGoal", "G_1", { GoalID: 1, GoalStatement: "Root" });
const strategy = node("GsnStrategy", "SGY_1", { StrategyID: 1 });
const child = node("GsnGoal", "G_2", { GoalID: 2 });
const solution = node("GsnSolution", "SOL_1", { SolutionID: 1 });
const loss = node("Loss", "LOS_1");
const link = (source: CoreNode, type: string, target: CoreNode) => ({
  id: `${source.hid}>${target.hid}`,
  type,
  sourceId: source.hid,
  sourceHID: source.hid,
  sourceLabel: source.label,
  targetId: target.hid,
  targetHID: target.hid,
  targetLabel: target.label,
  properties: {},
});
const base: Argument = {
  rootGoal: root,
  asset: null,
  loss: null,
  nodes: [root, strategy, child, solution],
  edges: [link(root, "SUPPORTED_BY", strategy), link(strategy, "SUPPORTED_BY", child), link(child, "SUPPORTED_BY", solution), link(solution, "HAS_LOSS", loss)],
  evidence: [loss],
  goalStructure: { legacy: 1, nodes: [{ hid: "G_1", x: 0, y: 0 }] },
};
const none = () => undefined;
const working = (draft = EMPTY_ARGUMENT) => applyDraft(base, draft, none);

describe("draft", () => {
  it("creates a linked node with a staged identifier and commits both together", () => {
    const { draft, hid } = addNode(EMPTY_ARGUMENT, root, "Context", "Orbit", "In orbit");
    expect(visibleIds(working(draft).nodes).get(hid)).toBe("C+1");
    expect(argumentRequest("SYS", base, draft, {})).toEqual({
      toolId: "sstpa.goalkeeper",
      soiHID: "SYS",
      createNodes: [{ tempId: "$1", label: "GsnContext", parentId: "G_1", parentRelType: "IN_CONTEXT_OF", properties: { Name: "Orbit", ContextStatement: "In orbit" } }],
    });
    expect(blockingFindings(working(draft), base)).toEqual([]);
  });

  it("restores a removed connector instead of duplicating it", () => {
    const removed = removeLink(EMPTY_ARGUMENT, base.edges[0].id);
    expect(blockingFindings(working(removed), base).map((finding) => finding.code)).toContain("UNREACHABLE");
    expect(addLink(removed, base, root, strategy)).toEqual(EMPTY_ARGUMENT);
  });

  it("drops an edit that returns to the stored value", () => {
    const edited = editNode(EMPTY_ARGUMENT, base, "G_1", "GoalStatement", "Changed");
    expect(edited.updated).toEqual({ G_1: { GoalStatement: "Changed" } });
    expect(editNode(edited, base, "G_1", "GoalStatement", "Root")).toEqual(EMPTY_ARGUMENT);
  });

  it("reuses no temporary id after a staged node is deleted", () => {
    const one = addNode(EMPTY_ARGUMENT, root, "Goal", "a", "a");
    const two = addNode(one.draft, root, "Goal", "b", "b");
    expect(addNode(deleteNodes(two.draft, [one.hid]), root, "Goal", "c", "c").hid).toBe("$3");
  });
});

describe("links", () => {
  it("rejects invalid endpoints, duplicates, cycles and support of the root", () => {
    expect(linkProblem(base, solution, root)).toMatch(/cannot link/);
    expect(linkProblem(base, root, strategy)).toBe("Already linked");
    expect(linkProblem(base, child, strategy)).toBe("Creates a cycle");
    expect(linkProblem(base, strategy, root)).toMatch(/root Goal/);
    expect(linkProblem(base, root, child)).toBeNull();
  });
  it("finds the path to the root", () => expect(pathToRoot(base, "LOS_1")).toEqual(["G_1", "SGY_1", "G_2", "SOL_1", "LOS_1"]));
});

describe("deletion", () => {
  it("removes what only the node supported", () => {
    expect(deletionSet(base, "SGY_1", () => false)).toEqual(["SGY_1", "G_2", "SOL_1"]);
    const shared = { ...base, edges: [...base.edges, link(root, "SUPPORTED_BY", child)] };
    expect(deletionSet(shared, "SGY_1", () => false)).toEqual(["SGY_1"]);
  });
  it("keeps nodes another argument uses, with their support", () => {
    expect(deletionSet(base, "SGY_1", (hid) => hid === "G_2")).toEqual(["SGY_1"]);
  });
});

describe("saved view", () => {
  it("adds to the snapshot without dropping unrelated fields", () => {
    const request = argumentRequest("SYS", base, EMPTY_ARGUMENT, { positions: { G_1: { x: 1, y: 2 }, $1: { x: 0, y: 0 } } });
    expect(request?.updateNodes?.[0].properties.GoalStructure).toEqual({ ...base.goalStructure, positions: { G_1: { x: 1, y: 2 } } });
  });
  it("drops the position of a deleted node", () => {
    const placed = { ...base, goalStructure: { ...base.goalStructure, positions: { G_1: { x: 1, y: 2 }, SOL_1: { x: 3, y: 4 } } } };
    const root = argumentRequest("SYS", placed, deleteNodes(EMPTY_ARGUMENT, ["SOL_1"]), {})?.updateNodes?.[0];
    expect(root?.properties.GoalStructure).toEqual({ ...base.goalStructure, positions: { G_1: { x: 1, y: 2 } } });
  });
  it("ignores stale and malformed entries", () => {
    const view = readView(
      {
        positions: { G_1: { x: 1, y: 2 }, GONE: { x: 0, y: 0 }, G_2: { x: "a" } },
        typeColors: { GsnGoal: { box: "#ffffff", font: "url(x)" }, GsnStrategy: { font: "invalid" } },
        viewport: { x: 0 },
      },
      base.nodes,
    );
    expect(view).toEqual({ positions: { G_1: { x: 1, y: 2 } }, stale: 1, typeColors: { GsnGoal: { box: "#ffffff" } }, viewport: null, unreadable: false });
  });
  it("flags a snapshot that cannot be read", () => expect(readView({ unparsedSnapshot: "{", readOnly: true }, []).unreadable).toBe(true));
});
