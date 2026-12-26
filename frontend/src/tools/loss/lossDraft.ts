import type {
  CommitNodeCreate,
  CommitRelCreate,
  CoreNode,
  CoreRelationship,
  LogicOperator,
  LossTreePayload,
  MetricDefinition,
  NodeLabel,
} from "@/types/models";
import type { CommitPreview } from "@/components/drawer/drawerTypes";
import type { LossRequest } from "@/api/client";
import { evaluateCapacity, type LossGraph } from "@/domain/lossEngine";
import { NODE_SCHEMA } from "@/domain/schema";
import { compareHid, draftNode, ENTITY_LABELS, isDraftId, prop, type GraphIndex } from "./support/graph";

export type LossView = LossTreePayload["view"];
export type AnalysisProfile = LossTreePayload["analysisProfile"];
export type TreeEdge = CoreRelationship;

/** Staged Loss Tool edits. Endpoints use Core HIDs or `$` temporary IDs. */
export interface LossDraft {
  /** `AttackTreeVersion` this draft started from. */
  baseVersion: number;
  /** Complete `[:AT_RELATES_TO]` set for the Loss. */
  edges: TreeEdge[];
  creates: CommitNodeCreate[];
  relCreates: CommitRelCreate[];
  updates: Record<string, Record<string, unknown>>;
  metricDefinitions: MetricDefinition[];
  analysisProfile: AnalysisProfile;
  view: LossView;
}

const TREE_EDGE = "AT_RELATES_TO";
export const DEFAULT_NODE_PROPS = ["AttackLevel", "AttackEventKind"];
/** The API fills a missing view with an identity viewport, which a fitted canvas never saves. */
export const isSavedView = (view: LossView) => view.viewport.x !== 0 || view.viewport.y !== 0 || view.viewport.zoom !== 1;
export const treeVersion = (tree: LossTreePayload) => Number(tree.loss.properties.AttackTreeVersion ?? 0);

export function draftFrom(tree: LossTreePayload): LossDraft {
  return {
    baseVersion: treeVersion(tree),
    edges: tree.edges.filter((edge) => edge.type === TREE_EDGE),
    creates: [],
    relCreates: [],
    updates: {},
    metricDefinitions: tree.metricDefinitions,
    analysisProfile: tree.analysisProfile,
    view: isSavedView(tree.view) ? tree.view : { ...tree.view, visibleNodeProps: DEFAULT_NODE_PROPS },
  };
}

/* ----------------------------------------------------------- tree reading */

export interface TreeModel {
  loss: CoreNode;
  nodes: CoreNode[];
  node: (hid: string) => CoreNode | undefined;
  /** Tree edges plus projected `DERIVED_FROM` terminals. */
  edges: TreeEdge[];
  out: (hid: string) => TreeEdge[];
  in: (hid: string) => TreeEdge[];
  /** Domain engine input. */
  graph: LossGraph & { metricDefinitions: MetricDefinition[]; analysisProfile: AnalysisProfile };
}
export const isTailored = (edge: TreeEdge) => edge.properties.TailoredOut === true;
export const isProjected = (edge: TreeEdge) => edge.type === "DERIVED_FROM";
const isContext = (edge: TreeEdge) => edge.targetLabel === "Environment";
const gateMember = (edge: TreeEdge) => !isTailored(edge) && !isContext(edge);
const defaultGate = (source: NodeLabel): LogicOperator => (source === "Attack" ? "AND" : "OR");

export function gateOf(edges: TreeEdge[], sourceHID: string, sourceLabel: NodeLabel): LogicOperator {
  const edge = edges.find((item) => item.sourceHID === sourceHID && gateMember(item));
  return (edge?.properties.LogicOperator as LogicOperator | undefined) ?? defaultGate(sourceLabel);
}

const groupBy = (edges: TreeEdge[], key: "sourceHID" | "targetHID") => {
  const groups = new Map<string, TreeEdge[]>();
  for (const edge of edges) {
    const group = groups.get(edge[key]);
    if (group) group.push(edge);
    else groups.set(edge[key], [edge]);
  }
  return groups;
};

/** The draft joined with live Core nodes. */
export function treeModel(tree: LossTreePayload, draft: LossDraft, index: GraphIndex): TreeModel {
  const nodes = new Map<string, CoreNode>();
  const known = new Map(tree.nodes.map((node) => [node.hid, node]));
  const drafted = new Map(
    draft.creates.map((create) => [create.tempId, draftNode(create.tempId, create.label, tree.loss.soiHID, create.properties)]),
  );
  const resolve = (hid: string) => {
    const node = drafted.get(hid) ?? index.node(hid) ?? known.get(hid);
    const edit = draft.updates[hid];
    return node && edit ? { ...node, properties: { ...node.properties, ...edit } } : node;
  };
  const include = (hid: string) => {
    const node = nodes.has(hid) ? undefined : resolve(hid);
    if (node) nodes.set(hid, node);
  };
  nodes.set(tree.loss.hid, tree.loss);
  for (const edge of draft.edges) {
    include(edge.sourceHID);
    include(edge.targetHID);
  }
  // A dedicated DerivedAsset terminates a branch through its canonical link to the Countermeasure.
  const derived: TreeEdge[] = [...nodes.values()]
    .filter((node) => node.label === "Countermeasure")
    .flatMap((node) => {
      const live = index
        .in(node.hid, "DERIVED_FROM")
        .filter((edge) => edge.sourceLabel === "DerivedAsset")
        .map((edge) => ({ id: edge.id, hid: edge.sourceHID }));
      const staged = draft.relCreates
        .filter((edge) => edge.type === "DERIVED_FROM" && edge.targetId === node.hid)
        .map((edge) => ({ id: `staged:${edge.sourceId}`, hid: edge.sourceId }));
      const gate = gateOf(draft.edges, node.hid, "Countermeasure");
      const op = draft.edges.some((edge) => edge.sourceHID === node.hid && gateMember(edge)) ? gate : "AND";
      return [...live, ...staged].map(({ id, hid }) => {
        include(hid);
        return makeEdge(node, nodes.get(hid)!, { LogicOperator: op }, id, "DERIVED_FROM");
      });
    });
  const edges = [...draft.edges, ...derived];
  const outgoing = groupBy(edges, "sourceHID");
  const incoming = groupBy(edges, "targetHID");
  return {
    loss: tree.loss,
    nodes: [...nodes.values()],
    node: (hid) => nodes.get(hid),
    edges,
    out: (hid) => outgoing.get(hid) ?? [],
    in: (hid) => incoming.get(hid) ?? [],
    graph: {
      nodes: [...nodes.values()],
      // The engine reads gates from properties; `type` would exclude projected terminals.
      edges: edges.map(({ id, sourceHID, targetHID, properties }) => ({ id, sourceHID, targetHID, properties })),
      loss: tree.loss,
      metricDefinitions: draft.metricDefinitions,
      analysisProfile: draft.analysisProfile,
    },
  };
}

/** Attack with no active child: the only node that accepts metric inputs and AllowedRV. */
export const isTerminal = (edges: TreeEdge[], hid: string) =>
  !edges.some((edge) => edge.sourceHID === hid && gateMember(edge));
export const acceptsMetrics = (model: TreeModel, node: CoreNode) =>
  ["Attack", "Asset", "DerivedAsset"].includes(node.label) && model.out(node.hid).length === 0;

/* ------------------------------------------------------- draft operations */

export function makeEdge(
  source: Pick<CoreNode, "hid" | "label">,
  target: Pick<CoreNode, "hid" | "label">,
  properties: Record<string, unknown>,
  id = `staged:${source.hid}:${target.hid}`,
  type = TREE_EDGE,
): TreeEdge {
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
const withProps = (edge: TreeEdge, properties: Record<string, unknown>): TreeEdge => ({
  ...edge,
  properties: { ...edge.properties, ...properties },
});
const sequenceOf = (edge: TreeEdge) => {
  const value = edge.properties.SANDSequence;
  return typeof value === "number" ? value : Infinity;
};
const members = (edges: TreeEdge[], sourceHID: string) =>
  edges
    .filter((edge) => edge.sourceHID === sourceHID && gateMember(edge))
    .sort((a, b) => sequenceOf(a) - sequenceOf(b) || 0);

/** Rewrites one sibling group: a single gate and zero-based contiguous SAND order. */
function setGroup(edges: TreeEdge[], sourceHID: string, gate: LogicOperator, order: TreeEdge[] = members(edges, sourceHID)) {
  const position = new Map(order.map((edge, at) => [edge.id, at]));
  return edges.map((edge) => {
    if (edge.sourceHID !== sourceHID || isContext(edge)) return edge;
    const sequence = gate === "SAND" ? (position.get(edge.id) ?? null) : null;
    if (edge.properties.LogicOperator === gate && (edge.properties.SANDSequence ?? null) === sequence) return edge;
    return withProps(edge, { LogicOperator: gate, SANDSequence: sequence });
  });
}

/** Restores invariants after a structural change: reachability, terminal-only AllowedRV and metric edits. */
function settle(draft: LossDraft, lossHID: string): LossDraft {
  const outgoing = groupBy(draft.edges, "sourceHID");
  const reached = new Set([lossHID]);
  for (const hid of reached) for (const edge of outgoing.get(hid) ?? []) reached.add(edge.targetHID);
  const edges = draft.edges
    .filter((edge) => reached.has(edge.sourceHID))
    .map((edge) =>
      edge.properties.AllowedRV === true && (outgoing.get(edge.targetHID) ?? []).some(gateMember)
        ? withProps(edge, { AllowedRV: false, AllowedRVReason: null })
        : edge,
    );
  const branch = (hid: string) => (outgoing.get(hid) ?? []).length > 0;
  for (const edge of draft.relCreates)
    if (edge.type === "DERIVED_FROM" && reached.has(edge.targetId)) reached.add(edge.sourceId);
  const withoutMetrics = ({ MetricsJSON: _, ...rest }: Record<string, unknown>) => rest;
  const creates = draft.creates
    .filter((create) => reached.has(create.tempId))
    .map((create) => (branch(create.tempId) ? { ...create, properties: withoutMetrics(create.properties) } : create));
  const kept = (id: string) => !isDraftId(id) || reached.has(id);
  const updates = Object.fromEntries(
    Object.entries(draft.updates)
      .map(([hid, edit]) => [hid, branch(hid) ? withoutMetrics(edit) : edit] as const)
      .filter(([, edit]) => Object.keys(edit).length > 0),
  );
  return {
    ...draft,
    edges,
    creates,
    updates,
    relCreates: draft.relCreates.filter((edge) => kept(edge.sourceId) && kept(edge.targetId)),
  };
}

/** The gate a click moves to: AND → OR → SAND → AND, within what the parent permits. */
export function nextGate(model: TreeModel, edge: TreeEdge): LogicOperator | null {
  if (isContext(edge) || isTailored(edge)) return null;
  const current = edge.properties.LogicOperator as LogicOperator;
  if (edge.sourceLabel === "Loss") return current === "SAND" ? "OR" : "SAND";
  const next = ({ AND: "OR", OR: "SAND", SAND: "AND" } as const)[current];
  // A projected derived asset has no SANDSequence, so it cannot join a SAND group.
  return next === "SAND" && model.out(edge.sourceHID).some(isProjected) ? "AND" : next;
}
export function setGate(draft: LossDraft, model: TreeModel, sourceHID: string, gate: LogicOperator): LossDraft {
  const order = members(draft.edges, sourceHID);
  if (sourceHID === model.loss.hid) {
    const state = (edge: TreeEdge) => {
      const value = model.node(edge.targetHID)?.properties.StateSequence;
      return typeof value === "number" ? value : Infinity;
    };
    order.sort((a, b) => sequenceOf(a) - sequenceOf(b) || state(a) - state(b) || compareHid(a.targetHID, b.targetHID));
  }
  return { ...draft, edges: setGroup(draft.edges, sourceHID, gate, order) };
}
export function moveInSequence(draft: LossDraft, edge: TreeEdge, delta: -1 | 1): LossDraft {
  const order = members(draft.edges, edge.sourceHID);
  const at = order.findIndex((item) => item.id === edge.id);
  if (at < 0 || !order[at + delta]) return draft;
  [order[at], order[at + delta]] = [order[at + delta], order[at]];
  return { ...draft, edges: setGroup(draft.edges, edge.sourceHID, "SAND", order) };
}
export const sequenceLength = (draft: LossDraft, edge: TreeEdge) => members(draft.edges, edge.sourceHID).length;

export type EdgeDecision = "TailoredOut" | "CompleteBlock" | "AllowedRV";
export const DECISION_REASON = {
  TailoredOut: "TailorReason",
  CompleteBlock: "CompleteBlockReason",
  AllowedRV: "AllowedRVReason",
} as const;
export function decide(draft: LossDraft, lossHID: string, edge: TreeEdge, decision: EdgeDecision, reason: string | null): LossDraft {
  // The restored edge rejoins whatever gate its siblings use now.
  const gate = gateOf(draft.edges.filter((item) => item.id !== edge.id), edge.sourceHID, edge.sourceLabel);
  const siblings = draft.edges.some((item) => item.id !== edge.id && item.sourceHID === edge.sourceHID && gateMember(item));
  let edges = draft.edges.map((item) =>
    item.id === edge.id ? withProps(item, { [decision]: reason !== null, [DECISION_REASON[decision]]: reason }) : item,
  );
  if (decision === "TailoredOut")
    edges = setGroup(edges, edge.sourceHID, siblings ? gate : (edge.properties.LogicOperator as LogicOperator));
  return settle({ ...draft, edges }, lossHID);
}

export function removeEdge(draft: LossDraft, lossHID: string, edge: TreeEdge): LossDraft {
  if (isProjected(edge))
    return settle(
      {
        ...draft,
        creates: draft.creates.filter((create) => create.tempId !== edge.targetHID),
        relCreates: draft.relCreates.filter((item) => item.sourceId !== edge.targetHID),
      },
      lossHID,
    );
  const edges = draft.edges.filter((item) => item.id !== edge.id);
  return settle(
    { ...draft, edges: setGroup(edges, edge.sourceHID, gateOf(edges, edge.sourceHID, edge.sourceLabel)) },
    lossHID,
  );
}

export function setNodeProperties(draft: LossDraft, live: GraphIndex, hid: string, properties: Record<string, unknown>): LossDraft {
  if (isDraftId(hid))
    return {
      ...draft,
      creates: draft.creates.map((create) =>
        create.tempId === hid ? { ...create, properties: { ...create.properties, ...properties } } : create,
      ),
    };
  const node = live.node(hid);
  const same = (key: string, value: unknown) => {
    const current = node?.properties[key] ?? null;
    return (typeof current === "object" && current ? JSON.stringify(current) : current) === value;
  };
  const edit = Object.fromEntries(
    Object.entries({ ...draft.updates[hid], ...properties }).filter(([key, value]) => !same(key, value)),
  );
  const { [hid]: _, ...updates } = draft.updates;
  return { ...draft, updates: Object.keys(edit).length > 0 ? { ...updates, [hid]: edit } : updates };
}

export interface NewChild {
  /** Existing Core HID, or a node to create. */
  target: { hid: string; label: NodeLabel } | CommitNodeCreate;
  /** Canonical relationships committed with the tree edge. `$self` stands for the child. */
  relationships: CommitRelCreate[];
}
export function addChild(draft: LossDraft, model: TreeModel, live: GraphIndex, parentHID: string, child: NewChild): LossDraft {
  const parent = model.node(parentHID)!;
  const created = "tempId" in child.target;
  const hid = "tempId" in child.target ? child.target.tempId : child.target.hid;
  const exists = (edge: CommitRelCreate) =>
    live.out(edge.sourceId, edge.type).some((item) => item.targetHID === edge.targetId) ||
    draft.relCreates.some((item) => item.type === edge.type && item.sourceId === edge.sourceId && item.targetId === edge.targetId);
  const relationships = child.relationships
    .map((edge) => ({
      ...edge,
      sourceId: edge.sourceId === "$self" ? hid : edge.sourceId,
      targetId: edge.targetId === "$self" ? hid : edge.targetId,
    }))
    .filter((edge) => !exists(edge));
  const next: LossDraft = {
    ...draft,
    creates: created ? [...draft.creates, child.target as CommitNodeCreate] : draft.creates,
    relCreates: [...draft.relCreates, ...relationships],
  };
  if (child.target.label === "DerivedAsset") return next;
  const siblings = draft.edges.some((edge) => edge.sourceHID === parentHID && gateMember(edge));
  // A derived asset already on this Countermeasure fixes the group at AND.
  const gate = siblings ? gateOf(draft.edges, parentHID, parent.label) : model.out(parentHID).some(isProjected) ? "AND" : defaultGate(parent.label);
  const edges = [...draft.edges, makeEdge(parent, { hid, label: child.target.label }, { LogicOperator: gate })];
  return settle({ ...next, edges: setGroup(edges, parentHID, gate) }, model.loss.hid);
}

/** Adding `child` under `parent` must keep the tree a DAG without duplicate edges. */
export function canAttach(model: TreeModel, parentHID: string, childHID: string): boolean {
  if (parentHID === childHID || model.out(parentHID).some((edge) => edge.targetHID === childHID)) return false;
  const below = new Set([childHID]);
  for (const hid of below) for (const edge of model.out(hid)) below.add(edge.targetHID);
  return !below.has(parentHID);
}

/** Attacks an analyst may place for this Loss: unscoped, or scoped to it by TARGETS_LOSS. */
export const inLossScope = (live: GraphIndex, attackHID: string, lossHID: string) => {
  const targets = live.out(attackHID, "TARGETS_LOSS");
  return targets.length === 0 || targets.some((edge) => edge.targetHID === lossHID);
};

/** Adds canonical sub-attacks, following SUBORDINATE_TO for the three permitted levels. */
export function expandSubAttacks(
  draft: LossDraft,
  model: TreeModel,
  live: GraphIndex,
  attackHID: string,
  rebuild: (draft: LossDraft) => TreeModel,
): LossDraft {
  let next = draft;
  let current = model;
  let level = [attackHID];
  for (let depth = 0; depth < 2 && level.length > 0; depth++) {
    const below: string[] = [];
    for (const parent of level)
      for (const { sourceHID } of live.in(parent, "SUBORDINATE_TO")) {
        if (!inLossScope(live, sourceHID, model.loss.hid)) continue;
        below.push(sourceHID);
        if (!canAttach(current, parent, sourceHID)) continue;
        next = addChild(next, current, live, parent, { target: { hid: sourceHID, label: "Attack" }, relationships: [] });
        current = rebuild(next);
      }
    level = below;
  }
  return next;
}

/* --------------------------------------------------------------- commit */

const EDGE_PROPERTIES = [
  "LogicOperator",
  "SANDSequence",
  "TailoredOut",
  "TailorReason",
  "CompleteBlock",
  "CompleteBlockReason",
  "AllowedRV",
  "AllowedRVReason",
];
/** Writable edge properties with unset values omitted. */
const edgeProperties = (edge: TreeEdge) =>
  Object.fromEntries(
    EDGE_PROPERTIES.flatMap((key) => {
      const value = edge.properties[key];
      return value === undefined || value === null || value === false ? [] : [[key, value]];
    }),
  );
const pair = (edge: TreeEdge) => `${edge.sourceHID} ${edge.targetHID}`;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export interface DraftChanges {
  added: TreeEdge[];
  updated: TreeEdge[];
  removed: TreeEdge[];
  metrics: boolean;
  profile: boolean;
  view: boolean;
  /** Changes that alter paths, metrics or Core data. */
  semantic: number;
  total: number;
}
const presentation = ({ viewport: _, ...view }: LossView) => view;
export function changesOf(draft: LossDraft, base: LossDraft): DraftChanges {
  const before = new Map(base.edges.map((edge) => [pair(edge), edge]));
  const after = new Set(draft.edges.map(pair));
  const added = draft.edges.filter((edge) => !before.has(pair(edge)));
  const updated = draft.edges.filter((edge) => {
    const old = before.get(pair(edge));
    return old !== undefined && old !== edge && !same(edgeProperties(old), edgeProperties(edge));
  });
  const removed = base.edges.filter((edge) => !after.has(pair(edge)));
  const metrics = !same(draft.metricDefinitions, base.metricDefinitions);
  const profile = !same(draft.analysisProfile, base.analysisProfile);
  const view = !same(presentation(draft.view), presentation(base.view));
  const semantic =
    added.length +
    updated.length +
    removed.length +
    draft.creates.length +
    draft.relCreates.length +
    Object.keys(draft.updates).length +
    Number(metrics) +
    Number(profile);
  return { added, updated, removed, metrics, profile, view, semantic, total: semantic + Number(view) };
}

export function commitRequest(draft: LossDraft, changes: DraftChanges, loss: CoreNode, viewport: LossView["viewport"]): LossRequest {
  const structural = changes.added.length + changes.updated.length + changes.removed.length > 0;
  const saved = (hid: string) => !isDraftId(hid);
  return {
    toolId: "sstpa.loss",
    soiHID: loss.soiHID,
    expectedVersion: draft.baseVersion,
    createNodes: draft.creates,
    updateNodes: Object.entries(draft.updates).map(([id, properties]) => ({ id, properties })),
    createRelationships: draft.relCreates,
    // The service replaces the whole edge set, so it is sent complete or not at all.
    edges: structural
      ? draft.edges.map((edge) => ({ ...edge, properties: { ...edgeProperties(edge), LossHID: loss.hid } }))
      : undefined,
    metricDefinitions: changes.metrics ? draft.metricDefinitions : undefined,
    analysisProfile: changes.profile ? draft.analysisProfile : undefined,
    view: {
      ...draft.view,
      viewport,
      positions: Object.fromEntries(Object.entries(draft.view.positions).filter(([hid]) => saved(hid))),
      collapsedNodeIds: draft.view.collapsedNodeIds.filter(saved),
    },
  };
}

export function commitPreview(draft: LossDraft, changes: DraftChanges, model: TreeModel, warnings: string[]): CommitPreview {
  const id = (hid: string) => (isDraftId(hid) ? `(not yet committed) ${model.node(hid)?.name ?? ""}`.trim() : hid);
  const text = (edge: TreeEdge) => {
    const decisions = (Object.keys(DECISION_REASON) as EdgeDecision[]).filter((key) => edge.properties[key] === true);
    return `${id(edge.sourceHID)} ${edge.type} ${id(edge.targetHID)} ${[edge.properties.LogicOperator, ...decisions].join(", ")}`;
  };
  const owners = new Map<string, string[]>();
  for (const hid of Object.keys(draft.updates)) {
    const owner = model.node(hid)?.owner;
    if (owner) owners.set(owner, [...(owners.get(owner) ?? []), hid]);
  }
  return {
    creates: draft.creates.length,
    updates: Object.keys(draft.updates).length + Number(changes.metrics || changes.profile),
    deletes: 0,
    relCreates: changes.added.length + draft.relCreates.length,
    relUpdates: changes.updated.length,
    relDeletes: changes.removed.length,
    items: [
      ...draft.creates.map((create) => `Create ${NODE_SCHEMA[create.label].stereotype} ${String(create.properties.Name)}`),
      ...Object.entries(draft.updates).map(([hid, edit]) => `Update ${hid} ${Object.keys(edit).join(", ")}`),
      ...draft.relCreates.map((edge) => `Add ${id(edge.sourceId)} ${edge.type} ${id(edge.targetId)}`),
      ...changes.added.map((edge) => `Add ${text(edge)}`),
      ...changes.updated.map((edge) => `Update ${text(edge)}`),
      ...changes.removed.map((edge) => `Remove ${text(edge)}`),
      ...(changes.metrics ? ["Update MetricDefinitionsJSON"] : []),
      ...(changes.profile ? ["Update AnalysisProfileJSON"] : []),
      ...(changes.view ? ["Update AttackTreeJSON.lossToolView"] : []),
    ],
    orphans: [],
    peerOwners: [...owners].map(([owner, hids]) => ({ owner, hids })),
    warnings,
  };
}

/* ------------------------------------------------------------ validation */

export interface TreeFinding {
  severity: "ERROR" | "WARNING" | "INFO";
  hid: string;
  message: string;
}

/** Rules the service enforces on commit, evaluated on the draft. */
export function blockingFindings(model: TreeModel, draft: LossDraft, live: GraphIndex): TreeFinding[] {
  const found: TreeFinding[] = [];
  const error = (hid: string, message: string) => found.push({ severity: "ERROR", hid, message });
  const { loss } = model;
  const environment = live.out(loss.hid, "HAS_ENVIRONMENT")[0]?.targetHID;
  const roots = model.out(loss.hid);
  if (!roots.some((edge) => isContext(edge) && edge.targetHID === environment)) error(loss.hid, "Environment precondition required");
  for (const [hid, edges] of groupBy(draft.edges, "sourceHID")) {
    const active = edges.filter(gateMember);
    const gates = new Set(active.map((edge) => edge.properties.LogicOperator));
    if (gates.size > 1) error(hid, "Sibling connectors use different gates");
    for (const edge of edges) {
      if (isContext(edge) && (edge.properties.LogicOperator !== "AND" || isTailored(edge)))
        error(edge.targetHID, "Environment connector must be an active AND");
      if (!isContext(edge) && hid === loss.hid && edge.properties.LogicOperator === "AND")
        error(edge.targetHID, "State connector must be OR or SAND");
      if (edge.properties.AllowedRV === true && [...prop(edge, "AllowedRVReason").trim()].length < 20)
        error(edge.targetHID, "AllowedRVReason must be at least 20 characters");
      if (!model.node(edge.targetHID)) error(edge.targetHID, "Node no longer exists");
    }
    if (gates.has("SAND")) {
      if (members(edges, hid).some((edge, at) => edge.properties.SANDSequence !== at))
        error(hid, "SANDSequence must be contiguous from zero");
      if (model.out(hid).some(isProjected)) error(hid, "Derived asset cannot join a SAND group");
    }
  }
  for (const node of model.nodes) {
    if (isDraftId(node.hid) && !node.name.trim()) error(node.hid, "Name required");
    if (
      node.label === "Attack" &&
      live.out(node.hid, "EXPLOITS").length === 0 &&
      !draft.relCreates.some((edge) => edge.type === "EXPLOITS" && edge.sourceId === node.hid)
    )
      error(node.hid, "Attack has no EXPLOITS relationship");
  }
  return found;
}

/** Non-blocking checks on the draft tree. */
export function advisoryFindings(model: TreeModel, live: GraphIndex, assetHID: string | undefined): TreeFinding[] {
  const found: TreeFinding[] = [];
  const warn = (hid: string, message: string) => found.push({ severity: "WARNING", hid, message });
  const environment = live.out(model.loss.hid, "HAS_ENVIRONMENT")[0]?.targetHID;
  for (const edge of model.edges.filter(gateMember)) {
    if (edge.targetLabel === "State" && !live.out(edge.targetHID, "VALID_IN").some((item) => item.targetHID === environment))
      warn(edge.targetHID, "State is not VALID_IN the Loss Environment");
    if (
      ENTITY_LABELS.includes(edge.targetLabel) &&
      !tracesTo(live, edge.targetHID, assetHID).some((trace) => prop(trace, "TraceStateHID") === edge.sourceHID)
    )
      warn(edge.targetHID, `No CURRENT trace in ${edge.sourceHID}`);
    if (edge.targetLabel === "Attack" && edge.properties.AllowedRV !== true && isTerminal(model.edges, edge.targetHID))
      warn(edge.targetHID, `Unaddressed residual vulnerability from ${edge.sourceHID}`);
  }
  return found;
}
export const tracesTo = (live: GraphIndex, entityHID: string, assetHID: string | undefined) =>
  live
    .out(entityHID, "HOLDS", "TRANSPORTS", "USES")
    .filter((edge) => edge.targetHID === assetHID && edge.properties.TraceStatus === "CURRENT");

/** Capacity of the complete tree; an unreadable tree has no measurement. */
export function capacityOf(model: TreeModel) {
  try {
    return evaluateCapacity(model.graph);
  } catch {
    return null;
  }
}
