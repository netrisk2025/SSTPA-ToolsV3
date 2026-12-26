import type { DiagramNode } from "@/components/sysml";
import type { CoreNode, CoreRelationship, NodeLabel } from "@/types/models";
import {
  cardNode,
  compareHid,
  linked,
  nodesOf,
  relationshipEdge,
  type LegendItem,
  type ModelGraph,
  type SceneEdge,
} from "../navigator/toolkit";

export const TRANSITION_KINDS = ["FUNCTIONAL", "COUNTERMEASURE_REQUIRED", "BOTH"] as const;
export type TransitionKind = (typeof TRANSITION_KINDS)[number];

const KIND_STYLE: Record<TransitionKind, { color: string; strokeWidth: number }> = {
  FUNCTIONAL: { color: "var(--transition-functional)", strokeWidth: 1.25 },
  COUNTERMEASURE_REQUIRED: { color: "var(--transition-countermeasure)", strokeWidth: 2.25 },
  BOTH: { color: "var(--transition-both)", strokeWidth: 2.25 },
};
export const KIND_LEGEND: LegendItem[] = TRANSITION_KINDS.map((label) => ({
  label,
  color: KIND_STYLE[label].color,
  width: KIND_STYLE[label].strokeWidth,
  line: "solid",
}));

export const kindOf = (rel: CoreRelationship): TransitionKind =>
  TRANSITION_KINDS.find((kind) => kind === rel.properties.TransitionKind) ?? "FUNCTIONAL";

export const governorOf = (rel: CoreRelationship) =>
  typeof rel.properties.RequiredByCountermeasureHID === "string" ? rel.properties.RequiredByCountermeasureHID : "";

/** `Trigger [GuardCondition]` */
export function criteria(rel: CoreRelationship) {
  const { Trigger, GuardCondition } = rel.properties;
  return [Trigger, GuardCondition && `[${GuardCondition}]`].filter(Boolean).join(" ");
}

/** Lifecycle order; States without a sequence follow by HID. */
export function statesOf(graph: ModelGraph, soi: string) {
  const sequence = (node: CoreNode) => (typeof node.properties.StateSequence === "number" ? node.properties.StateSequence : Infinity);
  return nodesOf(graph, soi, "State").sort((a, b) => {
    const [first, second] = [sequence(a), sequence(b)];
    return first === second ? compareHid(a.hid, b.hid) : first - second;
  });
}

export const transitionsOf = (graph: ModelGraph) => graph.relationships.filter((rel) => rel.type === "TRANSITIONS_TO");

const hids = (graph: ModelGraph, hid: string, type: string, direction: "out" | "in" = "out") =>
  linked(graph, hid, type, direction).map(({ node }) => node.hid);

/** Countermeasures bearing on a transition: the governing one and those applied to either end. */
function countermeasuresOf(graph: ModelGraph, rel: CoreRelationship) {
  const applied = [rel.sourceHID, rel.targetHID].flatMap((hid) => hids(graph, hid, "APPLIES_TO_STATE", "in"));
  return new Set([governorOf(rel), ...applied].filter(Boolean));
}

/** States and transitions related to one State, Countermeasure, Hazard or Requirement. */
export function contextOf(graph: ModelGraph, node: CoreNode) {
  const states = new Set<string>();
  const transitions = new Set<string>();
  const all = transitionsOf(graph);
  const include = (match: (rel: CoreRelationship) => boolean) => {
    for (const rel of all)
      if (match(rel)) {
        transitions.add(rel.id);
        states.add(rel.sourceHID).add(rel.targetHID);
      }
  };
  if (node.label === "State") {
    states.add(node.hid);
    include((rel) => rel.sourceHID === node.hid || rel.targetHID === node.hid);
  } else if (node.label === "Hazard") {
    const exposed = new Set(hids(graph, node.hid, "HAS_HAZARD", "in").filter((hid) => graph.byHid.get(hid)?.label === "State"));
    exposed.forEach((hid) => states.add(hid));
    include((rel) => exposed.has(rel.sourceHID) || exposed.has(rel.targetHID));
  } else {
    const governing = new Set(node.label === "Requirement" ? hids(graph, node.hid, "HAS_REQUIREMENT", "in") : [node.hid]);
    for (const hid of governing) hids(graph, hid, "APPLIES_TO_STATE").forEach((state) => states.add(state));
    include((rel) => governing.has(governorOf(rel)));
  }
  return { states, transitions };
}

export interface StateFilter {
  kind: string;
  countermeasure: string;
  hazard: string;
  requirement: string;
  environment: string;
}
export const NO_FILTER: StateFilter = { kind: "", countermeasure: "", hazard: "", requirement: "", environment: "" };

export function filterStates(graph: ModelGraph, states: CoreNode[], filter: StateFilter) {
  const allowed = new Set(
    states
      .filter((node) => !filter.environment || hids(graph, node.hid, "VALID_IN").includes(filter.environment))
      .map((node) => node.hid),
  );
  const hasRequirement = (cm: string) => hids(graph, cm, "HAS_REQUIREMENT").includes(filter.requirement);
  const transitions = transitionsOf(graph).filter((rel) => {
    if (!allowed.has(rel.sourceHID) || !allowed.has(rel.targetHID)) return false;
    if (filter.kind && kindOf(rel) !== filter.kind) return false;
    const measures = countermeasuresOf(graph, rel);
    if (filter.countermeasure && !measures.has(filter.countermeasure)) return false;
    if (filter.requirement && ![...measures].some(hasRequirement)) return false;
    return !filter.hazard || [rel.sourceHID, rel.targetHID].some((hid) => hids(graph, hid, "HAS_HAZARD").includes(filter.hazard));
  });
  const ends = new Set(transitions.flatMap((rel) => [rel.sourceHID, rel.targetHID]));
  const narrowed = Boolean(filter.kind || filter.countermeasure || filter.hazard || filter.requirement);
  const direct = (hid: string) => {
    if (filter.kind) return false;
    const measures = hids(graph, hid, "APPLIES_TO_STATE", "in");
    return (
      (!filter.countermeasure || measures.includes(filter.countermeasure)) &&
      (!filter.requirement || measures.some(hasRequirement)) &&
      (!filter.hazard || hids(graph, hid, "HAS_HAZARD").includes(filter.hazard))
    );
  };
  return {
    states: new Set([...allowed].filter((hid) => !narrowed || ends.has(hid) || direct(hid))),
    transitions: new Set(transitions.map((rel) => rel.id)),
  };
}

export interface StateDisplay {
  hid: boolean;
  name: boolean;
  description: boolean;
  criteria: boolean;
  hazards: boolean;
  countermeasures: boolean;
  requirements: boolean;
  /** "", "all" or one Environment HID. */
  environment: string;
}

export interface StateScope {
  states: ReadonlySet<string>;
  transitions: ReadonlySet<string>;
  /** Always drawn, whatever the overlays: the node in focus. */
  focus?: CoreNode;
}

export function stateScene(graph: ModelGraph, ordered: CoreNode[], scope: StateScope, display: StateDisplay) {
  const shown = new Map<string, CoreNode>();
  const add = (hid: string) => {
    const node = graph.byHid.get(hid);
    if (node) shown.set(hid, node);
  };
  for (const node of ordered) if (scope.states.has(node.hid)) shown.set(node.hid, node);
  const states = [...shown.keys()];
  const transitions = transitionsOf(graph).filter(({ id }) => scope.transitions.has(id));
  if (scope.focus) add(scope.focus.hid);
  if (display.hazards) states.forEach((hid) => hids(graph, hid, "HAS_HAZARD").forEach(add));
  if (display.countermeasures) {
    states.forEach((hid) => hids(graph, hid, "APPLIES_TO_STATE", "in").forEach(add));
    transitions.forEach((rel) => add(governorOf(rel)));
  }
  if (display.requirements)
    for (const node of [...shown.values()]) if (node.label === "Countermeasure") hids(graph, node.hid, "HAS_REQUIREMENT").forEach(add);
  if (display.environment === "all") states.forEach((hid) => hids(graph, hid, "VALID_IN").forEach(add));
  else if (display.environment) add(display.environment);

  const assigned = (hid: string) => hids(graph, hid, "VALID_IN").includes(display.environment);
  const singled = display.environment !== "" && display.environment !== "all";
  const nodes: DiagramNode[] = [...shown.values()].map((node) =>
    cardNode(node, {
      hideHid: !display.hid,
      hideName: !display.name,
      doc: display.description,
      ordinal: node.label === "State" && typeof node.properties.StateSequence === "number" ? node.properties.StateSequence : undefined,
      emphasized: singled && node.label === "State" && assigned(node.hid),
      muted: singled && node.label === "State" && !assigned(node.hid),
      maxWidth: 220,
    }),
  );
  const related = ["HAS_HAZARD", "APPLIES_TO_STATE", "HAS_REQUIREMENT", "VALID_IN"];
  const edges: SceneEdge[] = [
    ...transitions.map((rel) => relationshipEdge(rel, { label: display.criteria ? criteria(rel) || undefined : undefined, ...KIND_STYLE[kindOf(rel)] })),
    ...graph.relationships
      .filter((rel) => related.includes(rel.type) && shown.has(rel.sourceHID) && shown.has(rel.targetHID))
      .filter((rel) => rel.type !== "VALID_IN" || display.environment !== "")
      .map((rel) => relationshipEdge(rel, rel.type === "VALID_IN" ? { color: "var(--node-environment)" } : {})),
  ];
  return { nodes, edges, core: [...shown.values()] };
}

/** Losses whose tree keeps no State valid in the Loss's Environment (§6.5.5.14). */
export function lossesWithoutStates(graph: ModelGraph) {
  return new Set(
    nodesOf(graph, "", "Loss")
      .filter((loss) => {
        const environments = hids(graph, loss.hid, "HAS_ENVIRONMENT");
        const inTree = linked(graph, loss.hid, "AT_RELATES_TO").filter(({ node }) => node.label === "State");
        const candidates = inTree.length ? inTree.map(({ node }) => node) : nodesOf(graph, loss.soiHID, "State");
        return !candidates.some((node) => hids(graph, node.hid, "VALID_IN").some((hid) => environments.includes(hid)));
      })
      .map((loss) => loss.hid),
  );
}

export const RELATED: NodeLabel[] = ["State", "Countermeasure", "Hazard", "Requirement"];
