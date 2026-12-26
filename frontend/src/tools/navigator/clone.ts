import { NODE_PROPERTY_GROUPS, NODE_SCHEMA, REL_SCHEMA } from "@/domain/schema";
import type { CoreNode, NodeLabel } from "@/types/models";
import { chain, createNode, createRel, newTempId, type StageStep } from "./toolkit";

/** Types whose mandatory relationships a clone, which carries none, cannot satisfy. */
const NOT_CLONEABLE: Partial<Record<NodeLabel, string>> = {
  Project: "One Capability per project",
  Sandbox: "Sandboxes are not cloned",
  System: "A System is created from its parent Element",
  Connection: "A Connection needs two participating Interfaces",
  Loss: "A Loss needs an Environment",
  ControlsBaseline: "Managed by the Controls Tool",
};
export const cloneBlocker = (label: NodeLabel) => NOT_CLONEABLE[label] ?? null;

/** Valid containment for the clone: owning membership first, else the relationships that introduce the type. */
export function parentRules(label: NodeLabel) {
  const rules = REL_SCHEMA.filter((rule) => rule.targets.includes(label) && !rule.sources.includes(label) && rule.type !== "REFERENCES");
  const owning = rules.filter((rule) => rule.stereotype === "«owning membership»");
  return owning.length ? owning : rules.filter((rule) => rule.type.startsWith("HAS_") || rule.type === "USES_ATTACK");
}

/** Reference provenance is written only by the Reference Tool. */
const MANAGED = new Set(["ReferenceFramework", "ReferenceID", "ReferenceURL"]);

export function cloneProperties(node: CoreNode): Record<string, unknown> {
  const editable = NODE_PROPERTY_GROUPS[node.label].flatMap((group) => group.fields.filter((field) => field.editable).map((field) => field.key));
  const fallback: Record<string, unknown> = {
    Name: node.name,
    ShortDescription: node.shortDescription,
    LongDescription: node.longDescription,
  };
  const properties: Record<string, unknown> = {};
  for (const key of [...editable, "ShortDescription", "LongDescription"]) {
    const value = node.properties[key] ?? fallback[key];
    if (value !== null && value !== undefined && !MANAGED.has(key)) properties[key] = value;
  }
  // Actor links cite Interfaces of the source SoI; relationships are not cloned.
  if (node.label === "UseCase" && typeof properties.ActorList === "string") {
    try {
      const actors = JSON.parse(properties.ActorList);
      properties.ActorList = Array.isArray(actors)
        ? JSON.stringify(actors.map((actor: Record<string, unknown>) => ({ ...actor, InterfaceHIDs: [] })))
        : "[]";
    } catch {
      properties.ActorList = "[]";
    }
  }
  return properties;
}

export interface CloneRequest {
  source: CoreNode;
  parentHID: string;
  parentRelType: string;
  /** Requirements to copy; empty for Properties Only. */
  requirements: CoreNode[];
  /** Destination Purpose that owns the cloned Requirements. */
  purposeHID: string | null;
}

export function cloneStep({ source, parentHID, parentRelType, requirements, purposeHID }: CloneRequest): StageStep {
  const tempId = newTempId();
  const steps = [createNode({ tempId, label: source.label, parentId: parentHID, parentRelType, properties: cloneProperties(source) })];
  if (purposeHID)
    for (const requirement of requirements) {
      const copy = newTempId();
      steps.push(
        createNode({
          tempId: copy,
          label: "Requirement",
          parentId: purposeHID,
          parentRelType: "HAS_REQUIREMENT",
          properties: cloneProperties(requirement),
        }),
        createRel({ sourceId: tempId, targetId: copy, type: "HAS_REQUIREMENT" }),
      );
    }
  return chain(...steps);
}

export const cloneLabel = (label: NodeLabel) => NODE_SCHEMA[label].displayName;
