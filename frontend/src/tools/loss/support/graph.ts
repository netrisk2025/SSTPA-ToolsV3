import type { CoreNode, CoreRelationship, NodeLabel } from "@/types/models";

/** Read-only lookups over one SoI graph. */
export interface GraphIndex {
  nodes: CoreNode[];
  relationships: CoreRelationship[];
  node: (hid: string | null | undefined) => CoreNode | undefined;
  list: (...labels: NodeLabel[]) => CoreNode[];
  out: (hid: string, ...types: string[]) => CoreRelationship[];
  in: (hid: string, ...types: string[]) => CoreRelationship[];
}

export function indexGraph(nodes: CoreNode[], relationships: CoreRelationship[]): GraphIndex {
  const byHid = new Map(nodes.map((node) => [node.hid, node]));
  const outgoing = new Map<string, CoreRelationship[]>();
  const incoming = new Map<string, CoreRelationship[]>();
  const push = (map: Map<string, CoreRelationship[]>, key: string, relationship: CoreRelationship) => {
    const list = map.get(key);
    if (list) list.push(relationship);
    else map.set(key, [relationship]);
  };
  for (const relationship of relationships) {
    push(outgoing, relationship.sourceHID, relationship);
    push(incoming, relationship.targetHID, relationship);
  }
  const pick = (map: Map<string, CoreRelationship[]>, hid: string, types: string[]) =>
    (map.get(hid) ?? []).filter((relationship) => types.length === 0 || types.includes(relationship.type));
  return {
    nodes,
    relationships,
    node: (hid) => (hid ? byHid.get(hid) : undefined),
    list: (...labels) => nodes.filter((node) => labels.includes(node.label)).sort((a, b) => compareHid(a.hid, b.hid)),
    out: (hid, ...types) => pick(outgoing, hid, types),
    in: (hid, ...types) => pick(incoming, hid, types),
  };
}

export const compareHid = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });

export const ENTITY_LABELS: NodeLabel[] = ["Interface", "SystemFunction", "Component"];
export const TRACE_TYPES = ["HOLDS", "TRANSPORTS", "USES"];

export const isCurrentTrace = (relationship: CoreRelationship) =>
  TRACE_TYPES.includes(relationship.type) && relationship.properties.TraceStatus === "CURRENT";

/** Property as text; null and undefined become "". */
export function prop(node: Pick<CoreNode, "properties"> | null | undefined, key: string): string {
  const value = node?.properties[key];
  return value === null || value === undefined ? "" : String(value);
}

/** Numeric entries of a `MetricsJSON` property. */
export function readMetrics(node: Pick<CoreNode, "properties"> | null | undefined): Record<string, number> {
  const raw = node?.properties.MetricsJSON;
  let data: unknown = raw;
  if (typeof raw === "string") {
    try {
      data = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return {};
  return Object.fromEntries(
    Object.entries(data as Record<string, unknown>).filter((entry): entry is [string, number] => Number.isFinite(entry[1])),
  );
}

const CRITICALITIES = ["Safety", "Mission", "Flight", "Security"];
const ASSURANCES = ["Confidentiality", "Availability", "Authenticity", "NonRepudiation", "Certifiable", "Privacy", "Trustworthy"];

export const criticalities = (node: CoreNode) => CRITICALITIES.filter((name) => node.properties[`${name}Critical`] === true);
export const assurances = (node: CoreNode) => ASSURANCES.filter((name) => node.properties[name] === true);

/** Shape a node that exists only in a draft. `hid` carries the temporary ID. */
export function draftNode(tempId: string, label: NodeLabel, soiHID: string, properties: Record<string, unknown>): CoreNode {
  const value = (key: string) => (typeof properties[key] === "string" ? (properties[key] as string) : null);
  return {
    uuid: "",
    hid: tempId,
    label,
    typeName: label,
    soiHID,
    name: value("Name") ?? "",
    shortDescription: value("ShortDescription"),
    longDescription: value("LongDescription"),
    owner: "",
    ownerEmail: "",
    creator: "",
    creatorEmail: "",
    created: "",
    lastTouch: "",
    versionId: "",
    properties,
  };
}
export const isDraftId = (hid: string) => hid.startsWith("$");
export const newDraftId = () => `$${crypto.randomUUID().slice(0, 8)}`;
