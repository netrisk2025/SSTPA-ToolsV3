import type { ToolLaunchContext, ToolSlug, CoreNode, CoreRelationship, NodeLabel } from "@/types/models";
import { NODE_PROPERTY_GROUPS, NODE_SCHEMA, relationshipRule, relationshipStereotype } from "@/domain/schema";
import type { DiagramEdge, DiagramEdgeKind, SysMLNodeSpec } from "@/components/sysml";

export interface ToolProps {
  context: ToolLaunchContext;
  onOpenNode?: (hid: string) => void;
  onOpenTool?: (slug: ToolSlug, focusHid?: string, mode?: string) => void;
}

/* ------------------------------------------------------------ graph index */

export interface GraphIndex {
  get: (hid: string) => CoreNode | undefined;
  list: (label: NodeLabel) => CoreNode[];
  out: (hid: string, type?: string) => CoreRelationship[];
  in: (hid: string, type?: string) => CoreRelationship[];
  /** Nodes at the far end of outgoing relationships of a type. */
  targets: (hid: string, type: string, label?: NodeLabel) => CoreNode[];
  sources: (hid: string, type: string, label?: NodeLabel) => CoreNode[];
}

const NONE: never[] = [];

export function indexGraph(nodes: CoreNode[] = NONE, relationships: CoreRelationship[] = NONE): GraphIndex {
  const byHid = new Map(nodes.map((node) => [node.hid, node]));
  const byLabel = new Map<NodeLabel, CoreNode[]>();
  for (const node of nodes) {
    const list = byLabel.get(node.label);
    if (list) list.push(node);
    else byLabel.set(node.label, [node]);
  }
  const outgoing = new Map<string, CoreRelationship[]>();
  const incoming = new Map<string, CoreRelationship[]>();
  const push = (map: Map<string, CoreRelationship[]>, key: string, value: CoreRelationship) => {
    const list = map.get(key);
    if (list) list.push(value);
    else map.set(key, [value]);
  };
  for (const relationship of relationships) {
    push(outgoing, relationship.sourceHID, relationship);
    push(incoming, relationship.targetHID, relationship);
  }
  const pick = (map: Map<string, CoreRelationship[]>, hid: string, type?: string) => {
    const list = map.get(hid) ?? NONE;
    return type ? list.filter((relationship) => relationship.type === type) : list;
  };
  const resolve = (hids: string[], label?: NodeLabel) =>
    [...new Set(hids)].flatMap((hid) => {
      const node = byHid.get(hid);
      return node && (!label || node.label === label) ? [node] : [];
    });
  return {
    get: (hid) => byHid.get(hid),
    list: (label) => byLabel.get(label) ?? NONE,
    out: (hid, type) => pick(outgoing, hid, type),
    in: (hid, type) => pick(incoming, hid, type),
    targets: (hid, type, label) => resolve(pick(outgoing, hid, type).map((r) => r.targetHID), label),
    sources: (hid, type, label) => resolve(pick(incoming, hid, type).map((r) => r.sourceHID), label),
  };
}

/** Natural HID order: `EL_1.1.2_2` before `EL_1.1.2_10`. */
export const compareHid = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

export function stateSequence(node: CoreNode): number | null {
  const value = node.properties.StateSequence;
  return typeof value === "number" ? value : null;
}

/** `StateSequence` ascending, unset last, then HID (§6.5.8.7). */
export function compareStates(a: CoreNode, b: CoreNode): number {
  return (stateSequence(a) ?? Infinity) - (stateSequence(b) ?? Infinity) || compareHid(a.hid, b.hid);
}

/* ------------------------------------------- criticality and assurance */

const assetFields = (group: string) => NODE_PROPERTY_GROUPS.Asset.find((item) => item.name === group)?.fields ?? [];

/** `Safety`, `Mission`, `Flight`, `Security`, as the domain schema orders them. */
export const CRITICALITIES = assetFields("Criticality")
  .filter((field) => field.key.endsWith("Critical"))
  .map((field) => field.key.slice(0, -"Critical".length));
export const CRITICALITY_KEYS = assetFields("Criticality").map((field) => field.key);
export const ASSURANCES = assetFields("Assurances").map((field) => field.key);

/** Labels the Backend uses in protection Requirement statements. */
const ASSURANCE_LABEL: Record<string, string> = { NonRepudiation: "Non-Repudiation", Trustworthy: "Trustworthiness" };
export const assuranceLabel = (key: string) => ASSURANCE_LABEL[key] ?? key;

type Properties = Record<string, unknown>;
export const criticalitiesOf = (properties: Properties) => CRITICALITIES.filter((name) => properties[`${name}Critical`] === true);
export const assurancesOf = (properties: Properties) => ASSURANCES.filter((name) => properties[name] === true);

export const isDerived = (asset: CoreNode) =>
  asset.label === "DerivedAsset" || asset.properties.AssetType === "Derived" || asset.properties.IsPrimary === false;

/* ---------------------------------------------------------------- notation */

export const notationOf = (label: NodeLabel) => NODE_SCHEMA[label];

export function nodeSpec(node: Pick<CoreNode, "label" | "hid" | "name">, extra: Partial<SysMLNodeSpec> = {}): SysMLNodeSpec {
  return { notation: NODE_SCHEMA[node.label], hid: node.hid, name: node.name, ...extra };
}

/** Attribute rows for the properties that carry a value. */
export function attributeRows(properties: Properties, keys: string[]) {
  return keys.flatMap((name) => {
    const value = properties[name];
    if (value === null || value === undefined || value === "" || value === false) return [];
    return [{ name, value: typeof value === "object" ? JSON.stringify(value) : (value as string | number | boolean) }];
  });
}

export function connectorStereotype(type: string, source: NodeLabel, target: NodeLabel): string {
  const rule = relationshipRule(type, source, target);
  return rule ? relationshipStereotype(rule) : type;
}

/** Relationship as a diagram connector with its canonical classifier. */
export function connectorEdge(relationship: CoreRelationship, kind: DiagramEdgeKind = "directed"): DiagramEdge {
  return {
    id: relationship.id,
    sourceId: relationship.sourceHID,
    targetId: relationship.targetHID,
    kind,
    stereotype: connectorStereotype(relationship.type, relationship.sourceLabel, relationship.targetLabel),
  };
}

/* ------------------------------------------------------------------ files */

export const fileName = (...parts: string[]) => {
  const extension = parts.pop();
  return `${parts.join("-").replace(/[^\w.-]+/g, "_")}.${extension}`;
};

export function saveBlob(blob: Blob, name: string) {
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(blob);
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

export const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
