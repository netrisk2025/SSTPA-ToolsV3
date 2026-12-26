import type {
  CommitNodeCreate,
  CommitRelCreate,
  CommitRequest,
  CoreNode,
  CoreRelationship,
  NodeLabel,
} from "@/types/models";
import { NODE_SCHEMA, relationshipRule } from "@/domain/schema";

/** Staged delta. Lives in the workspace store, so it survives tab switches. */
export type Draft = Partial<CommitRequest>;
export type StageStep = (draft: Draft) => Draft;

const STAGED_NODE = "$";
const STAGED_REL = "~";
/** Backend-managed properties that accept writes only as an update by the owning tool. */
const LAYOUT_KEYS = new Set(["UseCaseDiagramJSON", "FunctionalFlowJSON", "ControlStructureJSON"]);

export const newTempId = () => STAGED_NODE + crypto.randomUUID();
export const isStaged = (id: string) => id.startsWith(STAGED_NODE) || id.startsWith(STAGED_REL);

/** Null, absent and empty text are the same stored value. */
const same = (a: unknown, b: unknown) => (a ?? "") === (b ?? "");

export function countStaged(draft: Draft) {
  return Object.values(draft).reduce((sum: number, value) => sum + (Array.isArray(value) ? value.length : 0), 0);
}

export const createNode =
  (node: CommitNodeCreate): StageStep =>
  (draft) => ({ ...draft, createNodes: [...(draft.createNodes ?? []), node] });

export const createRel =
  (rel: CommitRelCreate): StageStep =>
  (draft) => ({ ...draft, createRelationships: [...(draft.createRelationships ?? []), rel] });

export const chain =
  (...steps: StageStep[]): StageStep =>
  (draft) =>
    steps.reduce((next, step) => step(next), draft);

/** `base` is the committed node; values equal to it are un-staged. */
export const updateNode =
  (id: string, properties: Record<string, unknown>, base?: CoreNode | null): StageStep =>
  (draft) => {
    const layout = Object.keys(properties).some((key) => LAYOUT_KEYS.has(key));
    if (isStaged(id) && !layout) {
      return {
        ...draft,
        createNodes: draft.createNodes?.map((node) =>
          node.tempId === id ? { ...node, properties: { ...node.properties, ...properties } } : node,
        ),
      };
    }
    const updates = draft.updateNodes ?? [];
    const current = updates.find((entry) => entry.id === id);
    const merged = { ...current?.properties, ...properties };
    if (base) for (const key of Object.keys(merged)) if (same(merged[key], base.properties[key])) delete merged[key];
    const rest = updates.filter((entry) => entry.id !== id);
    return { ...draft, updateNodes: Object.keys(merged).length ? [...rest, { ...current, id, properties: merged }] : rest };
  };

const stagedRelIndex = (id: string) => Number(id.slice(STAGED_REL.length));

export const updateRel =
  (id: string, properties: Record<string, unknown>, base?: CoreRelationship | null): StageStep =>
  (draft) => {
    if (isStaged(id)) {
      const index = stagedRelIndex(id);
      return {
        ...draft,
        createRelationships: draft.createRelationships?.map((rel, i) =>
          i === index ? { ...rel, properties: { ...rel.properties, ...properties } } : rel,
        ),
      };
    }
    const updates = draft.updateRelationships ?? [];
    const merged = { ...updates.find((entry) => entry.id === id)?.properties, ...properties };
    if (base) for (const key of Object.keys(merged)) if (same(merged[key], base.properties[key])) delete merged[key];
    const rest = updates.filter((entry) => entry.id !== id);
    return { ...draft, updateRelationships: Object.keys(merged).length ? [...rest, { id, properties: merged }] : rest };
  };

export const deleteRel =
  (id: string): StageStep =>
  (draft) => {
    if (isStaged(id)) {
      const index = stagedRelIndex(id);
      return { ...draft, createRelationships: draft.createRelationships?.filter((_, i) => i !== index) };
    }
    return {
      ...draft,
      updateRelationships: draft.updateRelationships?.filter((entry) => entry.id !== id),
      deleteRelationships: [...(draft.deleteRelationships ?? []), { id }],
    };
  };

export const deleteNode =
  (id: string): StageStep =>
  (draft) => {
    const gone = new Set([id]);
    // Nodes staged underneath a removed node go with it.
    for (let grew = true; grew; ) {
      grew = false;
      for (const node of draft.createNodes ?? [])
        if (node.parentId && gone.has(node.parentId) && !gone.has(node.tempId)) {
          gone.add(node.tempId);
          grew = true;
        }
    }
    const next: Draft = {
      ...draft,
      createNodes: draft.createNodes?.filter((node) => !gone.has(node.tempId)),
      updateNodes: draft.updateNodes?.filter((entry) => !gone.has(entry.id)),
      createRelationships: draft.createRelationships?.filter((rel) => !gone.has(rel.sourceId) && !gone.has(rel.targetId)),
    };
    return isStaged(id) ? next : { ...next, deleteNodes: [...(draft.deleteNodes ?? []), { id, confirmOrphans: true }] };
  };

export interface ModelGraph {
  nodes: CoreNode[];
  relationships: CoreRelationship[];
  byHid: Map<string, CoreNode>;
  out: Map<string, CoreRelationship[]>;
  in: Map<string, CoreRelationship[]>;
  /** Committed state, for diffing staged values. */
  base: Map<string, CoreNode>;
  baseRels: Map<string, CoreRelationship>;
  /** HIDs of nodes and ids of relationships with staged edits. */
  changed: Set<string>;
}

const text = (value: unknown) => (typeof value === "string" ? value : null);

/** Committed graph with the staged delta applied. Staged nodes use their temporary id as HID. */
export function applyDraft(nodes: CoreNode[], relationships: CoreRelationship[], draft: Draft, owner = ""): ModelGraph {
  const base = new Map(nodes.map((node) => [node.hid, node]));
  const baseRels = new Map(relationships.map((rel) => [rel.id, rel]));
  const byHid = new Map(base);
  const changed = new Set<string>();

  for (const { tempId, label, parentId, properties } of draft.createNodes ?? []) {
    byHid.set(tempId, {
      hid: tempId,
      uuid: tempId,
      label,
      typeName: label,
      soiHID: byHid.get(parentId ?? "")?.soiHID ?? draft.soiHID ?? "",
      name: text(properties.Name) ?? "",
      shortDescription: text(properties.ShortDescription),
      longDescription: text(properties.LongDescription),
      owner,
      ownerEmail: "",
      creator: owner,
      creatorEmail: "",
      created: "",
      lastTouch: "",
      versionId: "",
      properties,
    });
  }
  for (const { id, properties } of draft.updateNodes ?? []) {
    const node = byHid.get(id);
    if (!node) continue;
    byHid.set(id, {
      ...node,
      name: "Name" in properties ? (text(properties.Name) ?? "") : node.name,
      shortDescription: "ShortDescription" in properties ? text(properties.ShortDescription) : node.shortDescription,
      properties: { ...node.properties, ...properties },
    });
    if (!isStaged(id)) changed.add(id);
  }
  for (const { id } of draft.deleteNodes ?? []) byHid.delete(id);

  const removed = new Set(draft.deleteRelationships?.map(({ id }) => id));
  const edits = new Map(draft.updateRelationships?.map(({ id, properties }) => [id, properties]));
  const rels = relationships
    .filter((rel) => !removed.has(rel.id))
    .map((rel) => {
      const edit = edits.get(rel.id);
      if (!edit) return rel;
      changed.add(rel.id);
      return { ...rel, properties: { ...rel.properties, ...edit } };
    });
  const staged = (id: string, sourceId: string, targetId: string, type: string, properties: Record<string, unknown> = {}) => {
    const source = byHid.get(sourceId);
    const target = byHid.get(targetId);
    if (source && target)
      rels.push({
        id,
        type,
        sourceId,
        sourceHID: sourceId,
        sourceLabel: source.label,
        targetId,
        targetHID: targetId,
        targetLabel: target.label,
        properties,
      });
  };
  for (const { tempId, parentId, parentRelType } of draft.createNodes ?? [])
    if (parentId && parentRelType) staged(`${STAGED_REL}own${tempId}`, parentId, tempId, parentRelType);
  draft.createRelationships?.forEach((rel, index) =>
    staged(STAGED_REL + index, rel.sourceId, rel.targetId, rel.type, rel.properties),
  );

  const outgoing = new Map<string, CoreRelationship[]>();
  const incoming = new Map<string, CoreRelationship[]>();
  const live = rels.filter((rel) => byHid.has(rel.sourceHID) && byHid.has(rel.targetHID));
  const index = (map: Map<string, CoreRelationship[]>, key: string, rel: CoreRelationship) => {
    const list = map.get(key);
    if (list) list.push(rel);
    else map.set(key, [rel]);
  };
  for (const rel of live) {
    index(outgoing, rel.sourceHID, rel);
    index(incoming, rel.targetHID, rel);
  }
  return { nodes: [...byHid.values()], relationships: live, byHid, out: outgoing, in: incoming, base, baseRels, changed };
}

/** Implied by its staged child, so it cannot be removed on its own. */
export const isOwnershipOfStaged = (rel: CoreRelationship) => rel.id.startsWith(`${STAGED_REL}own`);

export function linked(
  graph: ModelGraph,
  hid: string,
  type: string | readonly string[],
  direction: "out" | "in" = "out",
): Array<{ rel: CoreRelationship; node: CoreNode }> {
  const types = typeof type === "string" ? [type] : type;
  return ((direction === "out" ? graph.out : graph.in).get(hid) ?? [])
    .filter((rel) => types.includes(rel.type))
    .flatMap((rel) => {
      const node = graph.byHid.get(direction === "out" ? rel.targetHID : rel.sourceHID);
      return node ? [{ rel, node }] : [];
    });
}

/** Stands in for an unset SoI: no node belongs to it, whereas "" selects the whole project. */
export const NO_SOI = "-";

export const nodesOf = (graph: ModelGraph, soi: string, ...labels: NodeLabel[]) =>
  graph.nodes
    .filter((node) => labels.includes(node.label) && (!soi || node.soiHID === soi))
    .sort((a, b) => compareHid(a.hid, b.hid));

const collator = new Intl.Collator("en", { numeric: true });
export const compareHid = (a: string, b: string) => collator.compare(a, b);

/** Whether `to` is reachable from `from` over one relationship type. */
export function reaches(graph: ModelGraph, from: string, to: string, type: string): boolean {
  const seen = new Set([from]);
  const queue = [from];
  while (queue.length) {
    const hid = queue.pop()!;
    if (hid === to) return true;
    for (const { node } of linked(graph, hid, type))
      if (!seen.has(node.hid)) {
        seen.add(node.hid);
        queue.push(node.hid);
      }
  }
  return false;
}

/** HID index segment: `REQ_1.1.2_4` → `1.1.2`. */
export const hidIndex = (hid: string) => hid.split("_")[1] ?? "";

const LABEL_OF_PREFIX = new Map(Object.values(NODE_SCHEMA).map((meta) => [meta.hidPrefix, meta.label]));
export const labelOfHid = (hid: string | null | undefined): NodeLabel | null => LABEL_OF_PREFIX.get(hid?.split("_")[0] ?? "") ?? null;

/** Sub-graph hops from the Capability; 0 for Project-level nodes. */
export function tierOf(node: Pick<CoreNode, "hid" | "soiHID">): number {
  const index = hidIndex(node.soiHID || node.hid);
  return /^\d/.test(index) ? index.split(".").length : 0;
}

export const canRelate = (type: string, source: CoreNode, target: CoreNode) =>
  source.hid !== target.hid &&
  Boolean(relationshipRule(type, source.label, target.label, source.soiHID !== target.soiHID));

const holdsStagedId = (value: unknown) => typeof value === "string" && /\$[0-9a-f]{8}-[0-9a-f-]{27}/.test(value);

/**
 * JSON properties (ActorList, diagram layouts) cite HIDs as text, which the
 * backend cannot resolve from temporary ids. Returns the draft without them,
 * for a first dry run that reveals the HIDs, or null when nothing needs it.
 */
export function withoutStagedReferences(draft: Draft): Draft | null {
  let found = false;
  const strip = (properties: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(properties).filter(([, value]) => {
        const cites = holdsStagedId(value);
        found ||= cites;
        return !cites;
      }),
    );
  const next = {
    ...draft,
    createNodes: draft.createNodes?.map((node) => ({ ...node, properties: strip(node.properties) })),
    updateNodes: draft.updateNodes?.map((node) => ({ ...node, properties: strip(node.properties) })),
  };
  return found ? next : null;
}

export function resolveStagedReferences(draft: Draft, hids: Map<string, string>): Draft {
  const replace = (properties: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(properties).map(([key, value]) => [
        key,
        holdsStagedId(value) ? [...hids].reduce((out, [temp, hid]) => out.replaceAll(temp, hid), String(value)) : value,
      ]),
    );
  return {
    ...draft,
    createNodes: draft.createNodes?.map((node) => ({ ...node, properties: replace(node.properties) })),
    updateNodes: draft.updateNodes?.map((node) => ({ ...node, properties: replace(node.properties) })),
  };
}
