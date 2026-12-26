import type { CoreNode, NodeLabel } from "@/types/models";

export type PropertyDelta = Record<string, unknown>;

/** Adds one edit to a delta, dropping it again when it matches the stored value. */
export function editDelta(node: CoreNode, delta: PropertyDelta, key: string, value: unknown): PropertyDelta {
  const stored = key === "Name" ? node.name : (node.properties[key] ?? null);
  const next = { ...delta };
  if (value === stored || (value === false && stored === null)) delete next[key];
  else next[key] = value;
  return next;
}

/** Empty node that lets schema-driven forms collect a new node's properties. */
export function draftNode(label: NodeLabel): CoreNode {
  return {
    uuid: "",
    hid: "",
    label,
    typeName: label,
    soiHID: "",
    name: "",
    shortDescription: null,
    longDescription: null,
    owner: "",
    ownerEmail: "",
    creator: "",
    creatorEmail: "",
    created: "",
    lastTouch: "",
    versionId: "",
    properties: {},
  };
}
