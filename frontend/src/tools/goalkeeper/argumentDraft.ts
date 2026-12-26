import type { CommitRequest, CoreNode, CoreRelationship, GsnGraphPayload, NodeLabel } from "@/types/models";
import { relationshipRule } from "@/domain/schema";
import { validateGsn, type ArgumentGraph } from "@/domain/gsnEngine";
import { draftNode, editDelta, type PropertyDelta } from "../assets/toolkit/delta";
import { commitRequest } from "../assets/toolkit/staging";

export const GSN_TYPES = ["Goal", "Strategy", "Solution", "Context", "Assumption", "Justification"] as const;
export type GsnType = (typeof GSN_TYPES)[number];
/** Identifier prefixes of GSN Community Standard v3. */
const PREFIX: Record<GsnType, string> = { Goal: "G", Strategy: "S", Solution: "Sn", Context: "C", Assumption: "A", Justification: "J" };
export const EVIDENCE_LABELS = ["Validation", "Verification", "Loss"] as const;

export const gsnLabel = (type: GsnType) => `Gsn${type}` as NodeLabel;
export const gsnType = (label: NodeLabel) => label.slice(3) as GsnType;
export const statementKey = (label: NodeLabel) => `${gsnType(label)}Statement`;
export const statementOf = (node: CoreNode) => String(node.properties[statementKey(node.label)] ?? "");
export const isStaged = (id: string) => id.startsWith("$");

/** Uncommitted semantic edits. Temporary ids start with `$`. */
export interface ArgumentDraft {
  created: CoreNode[];
  updated: Record<string, PropertyDelta>;
  deleted: string[];
  added: CoreRelationship[];
  /** Relationship ids. */
  removed: string[];
}
export const EMPTY_ARGUMENT: ArgumentDraft = { created: [], updated: {}, deleted: [], added: [], removed: [] };

export type Argument = Pick<GsnGraphPayload, "rootGoal" | "asset" | "loss" | "nodes" | "edges" | "evidence" | "goalStructure">;

const linkType = (source: NodeLabel, target: NodeLabel) =>
  ["SUPPORTED_BY", "IN_CONTEXT_OF", "HAS_ENVIRONMENT", ...EVIDENCE_LABELS.map((label) => `HAS_${label.toUpperCase()}`)].find((type) =>
    relationshipRule(type, source, target),
  );

/** Whether GSN v3 allows any connector from one node type to another. */
export const canLink = (source: NodeLabel, target: NodeLabel) => linkType(source, target) !== undefined;

/** `G1`, or `G+1` for the first staged Goal. Falls back to the HID when no number was assigned. */
export function visibleIds(nodes: CoreNode[]): Map<string, string> {
  const staged: Partial<Record<GsnType, number>> = {};
  return new Map(
    nodes.map((node) => {
      const type = gsnType(node.label);
      const number = node.properties[`${type}ID`];
      if (isStaged(node.hid)) return [node.hid, `${PREFIX[type]}+${(staged[type] = (staged[type] ?? 0) + 1)}`];
      return [node.hid, number == null ? node.hid : `${PREFIX[type]}${number}`];
    }),
  );
}

/** The stored argument with the draft applied. `lookup` resolves evidence and Environments outside it. */
export function applyDraft(base: Argument, draft: ArgumentDraft, lookup: (hid: string) => CoreNode | undefined): Argument {
  const deleted = new Set(draft.deleted);
  const removed = new Set(draft.removed);
  const stored = new Map(base.nodes.map((node) => [node.hid, node]));
  // A link to an existing node, e.g. a shared Goal, brings that node into the argument.
  const joined = draft.added.flatMap(({ targetHID, targetLabel }) => {
    const node = targetLabel.startsWith("Gsn") && !stored.has(targetHID) && !isStaged(targetHID) ? lookup(targetHID) : undefined;
    return node ? [node] : [];
  });
  const nodes = [...stored.values(), ...new Set(joined), ...draft.created]
    .filter((node) => !deleted.has(node.hid))
    .map((node) => {
      const delta = draft.updated[node.hid];
      return delta ? { ...node, name: String(delta.Name ?? node.name), properties: { ...node.properties, ...delta } } : node;
    });
  const present = new Set(nodes.map((node) => node.hid));
  const edges = [...base.edges, ...draft.added].filter(
    (edge) => !removed.has(edge.id) && present.has(edge.sourceHID) && !deleted.has(edge.targetHID),
  );
  const evidence = new Map(base.evidence.map((node) => [node.hid, node]));
  for (const { targetHID, targetLabel } of edges) {
    const node = targetLabel.startsWith("Gsn") ? undefined : (evidence.get(targetHID) ?? lookup(targetHID));
    if (node) evidence.set(targetHID, node);
  }
  const ids = visibleIds(nodes);
  return {
    ...base,
    rootGoal: nodes.find((node) => node.hid === base.rootGoal.hid) ?? base.rootGoal,
    nodes: nodes.map((node) => ({ ...node, properties: { ...node.properties, GsnID: ids.get(node.hid) } })),
    edges,
    evidence: [...evidence.values()].filter((node) => edges.some((edge) => edge.targetHID === node.hid)),
  };
}

const follows = (edge: CoreRelationship) => edge.type === "SUPPORTED_BY" || edge.type === "IN_CONTEXT_OF";

/** `start` and everything below it. */
export function descendants(edges: CoreRelationship[], start: Iterable<string>, skip?: string): Set<string> {
  const seen = new Set([...start].filter((hid) => hid !== skip));
  for (const hid of seen) for (const edge of edges) if (edge.sourceHID === hid && follows(edge) && edge.targetHID !== skip) seen.add(edge.targetHID);
  return seen;
}

/** `hid` and everything above it. */
export function ancestors(edges: CoreRelationship[], hid: string): Set<string> {
  const seen = new Set([hid]);
  for (const at of seen) for (const edge of edges) if (edge.targetHID === at && follows(edge)) seen.add(edge.sourceHID);
  return seen;
}

/** Shortest support path from the root to a node, or null when it is unreachable. */
export function pathToRoot(argument: Argument, hid: string): string[] | null {
  const from = new Map<string, string | null>([[argument.rootGoal.hid, null]]);
  for (const at of from.keys()) for (const edge of argument.edges) if (edge.sourceHID === at && !from.has(edge.targetHID)) from.set(edge.targetHID, at);
  if (!from.has(hid)) return null;
  const path: string[] = [];
  for (let at: string | null | undefined = hid; at; at = from.get(at)) path.unshift(at);
  return path;
}

/** Why a link may not be added, or null when it may. */
export function linkProblem(argument: Argument, source: CoreNode, target: CoreNode): string | null {
  const type = linkType(source.label, target.label);
  if (!type) return `${source.label} cannot link to ${target.label}`;
  if (argument.edges.some((edge) => edge.sourceHID === source.hid && edge.targetHID === target.hid && edge.type === type)) return "Already linked";
  if (target.hid === argument.rootGoal.hid) return "The root Goal cannot support another node";
  if (type === "SUPPORTED_BY" && descendants(argument.edges, [target.hid]).has(source.hid)) return "Creates a cycle";
  return null;
}

function relationship(source: CoreNode, target: CoreNode): CoreRelationship {
  const type = linkType(source.label, target.label)!;
  return {
    id: `$${type}/${source.hid}/${target.hid}`,
    type,
    sourceId: source.hid,
    sourceHID: source.hid,
    sourceLabel: source.label,
    targetId: target.hid,
    targetHID: target.hid,
    targetLabel: target.label,
    properties: {},
  };
}

export function addLink(draft: ArgumentDraft, base: Argument, source: CoreNode, target: CoreNode): ArgumentDraft {
  const link = relationship(source, target);
  // Restoring a removed connector keeps its stored identity.
  const stored = base.edges.find((edge) => edge.type === link.type && edge.sourceHID === source.hid && edge.targetHID === target.hid);
  return stored ? { ...draft, removed: draft.removed.filter((id) => id !== stored.id) } : { ...draft, added: [...draft.added, link] };
}

export function removeLink(draft: ArgumentDraft, id: string): ArgumentDraft {
  return isStaged(id) ? { ...draft, added: draft.added.filter((edge) => edge.id !== id) } : { ...draft, removed: [...draft.removed, id] };
}

export function addNode(draft: ArgumentDraft, parent: CoreNode, type: GsnType, name: string, statement: string): { draft: ArgumentDraft; hid: string } {
  const label = gsnLabel(type);
  const serial = Math.max(0, ...draft.created.map((node) => Number(node.hid.slice(1)))) + 1;
  const hid = `$${serial}`;
  const node: CoreNode = { ...draftNode(label), hid, uuid: hid, soiHID: parent.soiHID, name, properties: { [statementKey(label)]: statement } };
  return { draft: { ...draft, created: [...draft.created, node], added: [...draft.added, relationship(parent, node)] }, hid };
}

export function editNode(draft: ArgumentDraft, base: Argument, hid: string, key: string, value: unknown): ArgumentDraft {
  if (isStaged(hid))
    return {
      ...draft,
      created: draft.created.map((node) =>
        node.hid !== hid ? node : key === "Name" ? { ...node, name: String(value) } : { ...node, properties: { ...node.properties, [key]: value } },
      ),
    };
  const node = base.nodes.find((item) => item.hid === hid);
  if (!node) return draft;
  const { [hid]: previous, ...updated } = draft.updated;
  const delta = editDelta(node, previous ?? {}, key, value);
  return { ...draft, updated: Object.keys(delta).length > 0 ? { ...updated, [hid]: delta } : updated };
}

/**
 * A node plus everything only it connected to the root. Nodes that another
 * argument also uses, and whatever hangs from them, are kept.
 */
export function deletionSet(argument: Argument, hid: string, usedElsewhere: (hid: string) => boolean): string[] {
  const kept = descendants(argument.edges, [argument.rootGoal.hid], hid);
  const lost = [...descendants(argument.edges, [hid])].filter((at) => at !== hid && !kept.has(at));
  const shared = descendants(argument.edges, lost.filter(usedElsewhere));
  return [hid, ...lost.filter((at) => !shared.has(at))];
}

export function deleteNodes(draft: ArgumentDraft, hids: string[]): ArgumentDraft {
  const gone = new Set(hids);
  return {
    created: draft.created.filter((node) => !gone.has(node.hid)),
    updated: Object.fromEntries(Object.entries(draft.updated).filter(([hid]) => !gone.has(hid))),
    deleted: [...draft.deleted, ...hids.filter((hid) => !isStaged(hid))],
    added: draft.added.filter((edge) => !gone.has(edge.sourceHID) && !gone.has(edge.targetHID)),
    removed: draft.removed,
  };
}

/* ------------------------------------------------------------------- view */

export interface TypeColors {
  font?: string;
  box?: string;
  line?: string;
  border?: string;
}
export interface SavedView {
  positions: Record<string, { x: number; y: number }>;
  typeColors: Record<string, TypeColors>;
  viewport: { x: number; y: number; zoom: number } | null;
  /** Saved positions whose node is no longer in the argument. */
  stale: number;
  /** The snapshot could not be read and must not be overwritten. */
  unreadable: boolean;
}

const object = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const finite = (...values: unknown[]) => values.every((value) => typeof value === "number" && Number.isFinite(value));
const COLOR = /^#[0-9a-f]{6}$/i;

/** Reads the parts of `GoalStructure` this tool writes; anything else is left alone. */
export function readView(snapshot: Argument["goalStructure"], nodes: CoreNode[]): SavedView {
  const saved = object(snapshot);
  const known = new Set(nodes.map((node) => node.hid));
  const entries = Object.entries(object(saved.positions)).flatMap(([hid, value]) => {
    const { x, y } = object(value);
    return finite(x, y) ? [[hid, { x: x as number, y: y as number }] as const] : [];
  });
  const viewport = object(saved.viewport);
  return {
    positions: Object.fromEntries(entries.filter(([hid]) => known.has(hid))),
    stale: entries.filter(([hid]) => !known.has(hid)).length,
    typeColors: Object.fromEntries(
      Object.entries(object(saved.typeColors)).flatMap(([label, colors]) => {
        const clean = Object.fromEntries(Object.entries(object(colors)).filter(([, color]) => typeof color === "string" && COLOR.test(color)));
        return Object.keys(clean).length > 0 ? [[label, clean] as const] : [];
      }),
    ),
    viewport: finite(viewport.x, viewport.y, viewport.zoom) && (viewport.zoom as number) > 0 ? (viewport as unknown as SavedView["viewport"]) : null,
    unreadable: "unparsedSnapshot" in saved || (snapshot != null && (typeof snapshot !== "object" || Array.isArray(snapshot))),
  };
}

/** View edits. Absent parts are unchanged. */
export interface ViewDraft {
  positions?: Record<string, { x: number; y: number }>;
  typeColors?: Record<string, TypeColors>;
}

/* ----------------------------------------------------------------- commit */

export function argumentRequest(
  soiHID: string,
  base: Argument,
  draft: ArgumentDraft,
  view: ViewDraft,
  viewport: SavedView["viewport"] = null,
): CommitRequest | null {
  const updates = new Map(Object.entries(draft.updated).map(([id, properties]) => [id, { ...properties }]));
  const root = base.rootGoal.hid;
  const gone = new Set(draft.deleted);
  const stored = object(object(base.goalStructure).positions);
  // Deleting a placed node takes its saved position with it.
  const positions = view.positions ?? (draft.deleted.some((hid) => hid in stored) ? stored : undefined);
  if (positions || view.typeColors) {
    const structure = {
      ...(base.goalStructure ?? {}),
      ...(view.typeColors && { typeColors: view.typeColors }),
      // Staged nodes have no HID yet, so their positions cannot be saved with them.
      ...(positions && { positions: Object.fromEntries(Object.entries(positions).filter(([hid]) => !isStaged(hid) && !gone.has(hid))) }),
      ...(viewport && { viewport }),
    };
    updates.set(root, { ...updates.get(root), GoalStructure: structure });
  }
  // The link that first attaches a new node travels with it; the rest follow.
  const attached = new Set<string>();
  const createNodes = draft.created.map((node) => {
    const parent = draft.added.find((edge) => edge.targetHID === node.hid);
    if (parent) attached.add(parent.id);
    return {
      tempId: node.hid,
      label: node.label,
      ...(parent && { parentId: parent.sourceHID, parentRelType: parent.type }),
      properties: { Name: node.name, ...node.properties },
    };
  });
  return commitRequest(
    { toolId: "sstpa.goalkeeper", soiHID },
    {
      createNodes,
      updateNodes: [...updates].map(([id, properties]) => ({ id, properties })),
      deleteNodes: draft.deleted.map((id) => ({ id, confirmOrphans: true })),
      createRelationships: draft.added.filter((edge) => !attached.has(edge.id)).map((edge) => ({ sourceId: edge.sourceHID, targetId: edge.targetHID, type: edge.type })),
      deleteRelationships: draft.removed.map((id) => ({ id })),
    },
  );
}

/** Gaps that authoring passes through; they are reported but do not block a commit. */
const INCOMPLETE = new Set(["UNDEVELOPED", "NO_EVIDENCE"]);
export const isIncomplete = (code: string) => INCOMPLETE.has(code);

/** Structural violations the draft introduces. Existing ones stay repairable (§6.5.11.27). */
export function blockingFindings(working: ArgumentGraph, stored: ArgumentGraph) {
  return validateGsn(working, stored).newErrors.filter((finding) => !isIncomplete(finding.code));
}
