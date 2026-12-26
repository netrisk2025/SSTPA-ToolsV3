import type {
  AttackLevel,
  CommitNodeCreate,
  CommitRelCreate,
  CommitRequest,
  CoreNode,
  CoreRelationship,
  NodeLabel,
} from "@/types/models";
import { NODE_SCHEMA } from "@/domain/schema";
import { tableExport } from "@/domain/sysmlFormat";
import {
  compareHid,
  draftNode,
  ENTITY_LABELS,
  indexGraph,
  isCurrentTrace,
  prop,
  readMetrics,
  type GraphIndex,
} from "../loss/support/graph";

export const LEVELS: AttackLevel[] = ["STRATEGY", "TACTIC", "PROCEDURE"];
export const levelOf = (attack: CoreNode) => (prop(attack, "AttackLevel") || "TACTIC") as AttackLevel;
export const byLevel = (a: CoreNode, b: CoreNode) =>
  LEVELS.indexOf(levelOf(a)) - LEVELS.indexOf(levelOf(b)) || compareHid(a.hid, b.hid);

/** Staged Attack Tool edits. Keys and endpoints use HIDs or `$` temporary IDs. */
export interface AttackDraft {
  creates: CommitNodeCreate[];
  updates: Record<string, Record<string, unknown>>;
  relCreates: CommitRelCreate[];
  relDeletes: string[];
  deletes: string[];
}
export const EMPTY_DRAFT: AttackDraft = { creates: [], updates: {}, relCreates: [], relDeletes: [], deletes: [] };
export const draftSize = (draft: AttackDraft) =>
  draft.creates.length +
  Object.keys(draft.updates).length +
  draft.relCreates.length +
  draft.relDeletes.length +
  draft.deletes.length;

export function draftRequest(draft: AttackDraft, soiHID: string): CommitRequest {
  return {
    toolId: "sstpa.attack",
    soiHID,
    createNodes: draft.creates,
    updateNodes: Object.entries(draft.updates).map(([id, properties]) => ({ id, properties })),
    createRelationships: draft.relCreates,
    deleteRelationships: draft.relDeletes.map((id) => ({ id })),
    deleteNodes: draft.deletes.map((id) => ({ id, confirmOrphans: true })),
  };
}

/** Live graph with staged edits applied. */
export function applyDraft(live: GraphIndex, draft: AttackDraft, soiHID: string): GraphIndex {
  if (draftSize(draft) === 0) return live;
  const removed = new Set(draft.deletes);
  const nodes = [
    ...live.nodes
      .filter((node) => !removed.has(node.hid))
      .map((node) => {
        const edit = draft.updates[node.hid];
        if (!edit) return node;
        const value = (key: string, fallback: string | null) => (key in edit ? ((edit[key] as string | null) ?? null) : fallback);
        return {
          ...node,
          name: value("Name", node.name) ?? "",
          shortDescription: value("ShortDescription", node.shortDescription),
          longDescription: value("LongDescription", node.longDescription),
          properties: { ...node.properties, ...edit },
        };
      }),
    ...draft.creates.map((create) => draftNode(create.tempId, create.label, soiHID, create.properties)),
  ];
  const labels = new Map(nodes.map((node) => [node.hid, node.label]));
  const dropped = new Set(draft.relDeletes);
  const relationships: CoreRelationship[] = [
    ...live.relationships.filter(
      (edge) => !dropped.has(edge.id) && !removed.has(edge.sourceHID) && !removed.has(edge.targetHID),
    ),
    ...draft.relCreates.map((edge) => ({
      id: stagedEdgeId(edge),
      type: edge.type,
      sourceId: edge.sourceId,
      sourceHID: edge.sourceId,
      sourceLabel: labels.get(edge.sourceId) as NodeLabel,
      targetId: edge.targetId,
      targetHID: edge.targetId,
      targetLabel: labels.get(edge.targetId) as NodeLabel,
      properties: edge.properties ?? {},
    })),
  ];
  return indexGraph(nodes, relationships);
}
export const stagedEdgeId = (edge: Pick<CommitRelCreate, "sourceId" | "type" | "targetId">) =>
  `staged:${edge.sourceId}:${edge.type}:${edge.targetId}`;

/* ------------------------------------------------------ draft operations */

export function addRelationship(draft: AttackDraft, live: GraphIndex, sourceId: string, type: string, targetId: string): AttackDraft {
  const existing = live.out(sourceId, type).find((edge) => edge.targetHID === targetId);
  if (existing) return { ...draft, relDeletes: draft.relDeletes.filter((id) => id !== existing.id) };
  if (draft.relCreates.some((edge) => edge.sourceId === sourceId && edge.type === type && edge.targetId === targetId)) return draft;
  return { ...draft, relCreates: [...draft.relCreates, { sourceId, type, targetId }] };
}
export function removeRelationship(draft: AttackDraft, edge: CoreRelationship): AttackDraft {
  return edge.id.startsWith("staged:")
    ? { ...draft, relCreates: draft.relCreates.filter((item) => stagedEdgeId(item) !== edge.id) }
    : { ...draft, relDeletes: [...draft.relDeletes, edge.id] };
}
export function setProperties(draft: AttackDraft, hid: string, properties: Record<string, unknown>): AttackDraft {
  if (draft.creates.some((create) => create.tempId === hid))
    return {
      ...draft,
      creates: draft.creates.map((create) =>
        create.tempId === hid ? { ...create, properties: { ...create.properties, ...properties } } : create,
      ),
    };
  return { ...draft, updates: { ...draft.updates, [hid]: { ...draft.updates[hid], ...properties } } };
}
export function removeAttack(draft: AttackDraft, live: GraphIndex, hid: string): AttackDraft {
  const { [hid]: _, ...updates } = draft.updates;
  const edges = new Set([...live.out(hid), ...live.in(hid)].map((edge) => edge.id));
  return {
    creates: draft.creates.filter((create) => create.tempId !== hid),
    updates,
    relCreates: draft.relCreates.filter((edge) => edge.sourceId !== hid && edge.targetId !== hid),
    relDeletes: draft.relDeletes.filter((id) => !edges.has(id)),
    deletes: live.node(hid) ? [...draft.deletes, hid] : draft.deletes,
  };
}
export function setParent(draft: AttackDraft, live: GraphIndex, view: GraphIndex, child: string, parent: string | null): AttackDraft {
  let next = draft;
  for (const edge of view.out(child, "SUBORDINATE_TO")) if (edge.targetHID !== parent) next = removeRelationship(next, edge);
  return parent ? addRelationship(next, live, child, "SUBORDINATE_TO", parent) : next;
}

/* ------------------------------------------------------------- hierarchy */

export const parentOf = (view: GraphIndex, hid: string) => view.node(view.out(hid, "SUBORDINATE_TO")[0]?.targetHID);
export const childrenOf = (view: GraphIndex, hid: string) =>
  view
    .in(hid, "SUBORDINATE_TO")
    .flatMap((edge) => view.node(edge.sourceHID) ?? [])
    .sort(byLevel);

/** Null when `parent` may own `child`. Levels strictly descend, so the result is acyclic and at most three deep. */
export function parentError(child: CoreNode, parent: CoreNode): string | null {
  const expected = LEVELS[LEVELS.indexOf(levelOf(child)) - 1];
  if (!expected) return "A STRATEGY attack is a hierarchy root.";
  return levelOf(parent) === expected ? null : `A ${levelOf(child)} attack is subordinate to a ${expected} attack.`;
}

/* ----------------------------------------------------------- association */

export const exploitsOf = (view: GraphIndex, hid: string) =>
  view
    .in(hid, "EXPLOITS")
    .flatMap((edge) => view.node(edge.sourceHID) ?? [])
    .sort(byLevel);
export const isTraced = (view: GraphIndex, hid: string) => view.out(hid).some(isCurrentTrace);

export type Readiness = "Ready" | "No attacks" | "Not traced";
/** Whether auto-build can place this entity with an Attack branch. */
export const readinessOf = (view: GraphIndex, hid: string): Readiness =>
  !isTraced(view, hid) ? "Not traced" : view.in(hid, "EXPLOITS").length > 0 ? "Ready" : "No attacks";

export interface Scope {
  entities: Set<string>;
  attacks: Set<string>;
}
const attacksOn = (view: GraphIndex, entities: Set<string>) =>
  [...entities].flatMap((hid) => view.in(hid, "EXPLOITS").map((edge) => edge.sourceHID));

/** Entities with a CURRENT trace to the Asset, and attacks reached by EXPLOITS or a threatening Hazard. */
export function assetScope(view: GraphIndex, assetHID: string): Scope {
  const entities = new Set(
    view
      .in(assetHID)
      .filter((edge) => isCurrentTrace(edge) && ENTITY_LABELS.includes(edge.sourceLabel))
      .map((edge) => edge.sourceHID),
  );
  const hazards = view.in(assetHID, "THREATENS").map((edge) => edge.sourceHID);
  return {
    entities,
    attacks: new Set([
      ...attacksOn(view, entities),
      ...hazards.flatMap((hid) => view.out(hid, "USES_ATTACK").map((edge) => edge.targetHID)),
    ]),
  };
}
/** Entities traced to the Loss's Asset in a State valid in the Loss's Environment. */
export function lossScope(view: GraphIndex, lossHID: string): Scope {
  const environment = view.out(lossHID, "HAS_ENVIRONMENT")[0]?.targetHID;
  const asset = view.in(lossHID, "HAS_LOSS").find((edge) => edge.sourceLabel === "Asset")?.sourceHID;
  const states = new Set(environment ? view.in(environment, "VALID_IN").map((edge) => edge.sourceHID) : []);
  const entities = new Set(
    (asset ? view.in(asset) : [])
      .filter(
        (edge) =>
          isCurrentTrace(edge) &&
          ENTITY_LABELS.includes(edge.sourceLabel) &&
          states.has(String(edge.properties.TraceStateHID)),
      )
      .map((edge) => edge.sourceHID),
  );
  return { entities, attacks: new Set(attacksOn(view, entities)) };
}

/** Metric names defined by Losses of the Assets the attacked entities are traced to. */
export function applicableMetrics(view: GraphIndex, attackHID: string): Set<string> {
  const names = new Set<string>();
  const targeted = view.out(attackHID, "TARGETS_LOSS").map((edge) => edge.targetHID);
  const losses = view
    .out(attackHID, "EXPLOITS")
    .flatMap((edge) => view.out(edge.targetHID).filter(isCurrentTrace))
    .flatMap((edge) => view.out(edge.targetHID, "HAS_LOSS").map((loss) => loss.targetHID));
  for (const hid of new Set([...targeted, ...losses])) {
    try {
      const raw = view.node(hid)?.properties.MetricDefinitionsJSON;
      const definitions = (typeof raw === "string" ? JSON.parse(raw) : raw) as Array<Record<string, unknown>> | null;
      for (const definition of definitions ?? []) names.add(String(definition.MetricName ?? definition.metricName));
    } catch {
      // The Loss Tool reports malformed definitions.
    }
  }
  return names;
}

/** Non-blocking findings for one Attack. */
export function attackWarnings(view: GraphIndex, attack: CoreNode): string[] {
  const warnings: string[] = [];
  const metrics = Object.keys(readMetrics(attack));
  if (view.out(attack.hid, "EXPLOITS").length === 0) warnings.push("Unassociated — cannot appear in Attack Tree");
  if (metrics.length > 0) {
    const defined = applicableMetrics(view, attack.hid);
    const unknown = metrics.filter((name) => !defined.has(name));
    if (unknown.length > 0) warnings.push(`No related Loss defines: ${unknown.join(", ")}`);
  } else if (levelOf(attack) === "PROCEDURE") warnings.push("No metrics; LeafDefault applies");
  return warnings;
}

/* --------------------------------------------------------------- exports */

const hids = (edges: CoreRelationship[], end: "sourceHID" | "targetHID") => edges.map((edge) => edge[end]).join(", ");

export function coverageCsv(view: GraphIndex) {
  return tableExport(
    [
      ["Entity HID", "Entity", "Type", "Traced", "Attacks", "Strategy", "Tactic", "Procedure", "Loss Tool readiness", "Attack HIDs"],
      ...ENTITY_LABELS.flatMap((label) => view.list(label)).map((entity) => {
        const attacks = exploitsOf(view, entity.hid);
        return [
          entity.hid,
          entity.name,
          NODE_SCHEMA[entity.label].displayName,
          isTraced(view, entity.hid),
          attacks.length,
          ...LEVELS.map((level) => attacks.filter((attack) => levelOf(attack) === level).length),
          readinessOf(view, entity.hid),
          attacks.map((attack) => attack.hid).join(", "),
        ];
      }),
    ],
    "csv",
  );
}
export function catalogExport(view: GraphIndex, format: "csv" | "md") {
  return tableExport(
    [
      ["HID", "Name", "AttackLevel", "AttackEventKind", "IsRVCandidate", "Exploits", "SubordinateTo", "Blocked by", "ReferenceFramework", "ReferenceID", "ReferenceURL", "MetricsJSON", "ShortDescription"],
      ...view.list("Attack").map((attack) => [
        attack.hid,
        attack.name,
        levelOf(attack),
        prop(attack, "AttackEventKind"),
        attack.properties.IsRVCandidate === true,
        hids(view.out(attack.hid, "EXPLOITS"), "targetHID"),
        hids(view.out(attack.hid, "SUBORDINATE_TO"), "targetHID"),
        hids(view.in(attack.hid, "BLOCKS"), "sourceHID"),
        prop(attack, "ReferenceFramework"),
        prop(attack, "ReferenceID"),
        prop(attack, "ReferenceURL"),
        prop(attack, "MetricsJSON"),
        attack.shortDescription,
      ]),
    ],
    format,
  );
}
const inline = (text: string) => text.replace(/\s+/g, " ").replace(/([\\`*_[\]<>])/g, "\\$1");
export function hierarchyMarkdown(view: GraphIndex, soiHID: string) {
  const lines = [`# Attack hierarchy ${soiHID}`, ""];
  const visit = (attack: CoreNode, depth: number) => {
    lines.push(`${"  ".repeat(depth)}- ${levelOf(attack)} \`${attack.hid}\` ${inline(attack.name)}`);
    for (const child of childrenOf(view, attack.hid)) visit(child, depth + 1);
  };
  for (const attack of view.list("Attack").sort(byLevel)) if (!parentOf(view, attack.hid)) visit(attack, 0);
  return lines.join("\n") + "\n";
}
