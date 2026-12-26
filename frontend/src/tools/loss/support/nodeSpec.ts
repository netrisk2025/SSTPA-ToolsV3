import type { CoreNode } from "@/types/models";
import type { SysMLFeatureRow, SysMLNodeSpec } from "@/components/sysml";
import { NODE_SCHEMA } from "@/domain/schema";
import { isDraftId, prop } from "./graph";

/** Properties whose values are enumeration literals in the SSTPA KerML profile. */
const ENUMERATIONS = new Set(["AttackLevel", "AttackTreeStatus", "AssetType"]);

export function featureRow(node: CoreNode, key: string): SysMLFeatureRow | null {
  const value = key === "ShortDescription" ? node.shortDescription : node.properties[key];
  if (value === null || value === undefined || value === "") return null;
  if (ENUMERATIONS.has(key)) return { name: key, type: `${key}Kind`, value: `${key}Kind::${String(value)}` };
  if (typeof value === "number" || typeof value === "boolean") return { name: key, value };
  return { name: key, value: typeof value === "string" ? value : JSON.stringify(value) };
}

/** KerML compartment card for a Core node. Draft nodes always carry the uncommitted badge. */
export function cardSpec(node: CoreNode, features: string[], extra: Partial<SysMLNodeSpec> = {}): SysMLNodeSpec {
  const framework = prop(node, "ReferenceFramework");
  const externalId = prop(node, "ReferenceID");
  const staged = isDraftId(node.hid);
  return {
    notation: NODE_SCHEMA[node.label],
    hid: staged ? null : node.hid,
    name: node.name || null,
    // Loss Tool amendment 22.7: every card is a rounded compartment.
    shape: node.label === "State" ? "state" : "compartment",
    attributes: features.flatMap((key) => featureRow(node, key) ?? []),
    externalRefs:
      framework && externalId ? [{ framework, externalId, sourceUri: prop(node, "ReferenceURL") || null }] : undefined,
    staged,
    ...extra,
  };
}
