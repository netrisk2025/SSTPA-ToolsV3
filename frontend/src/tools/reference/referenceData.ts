import { useMemo } from "react";
import type { AttackLevel, NodeLabel, ReferenceNode } from "@/types/models";
import { useReferenceNodes } from "@/api/queries";

export const FRAMEWORKS = ["ATT&CK", "ATLAS", "NIST_800_53_R5", "EMB3D", "CREF", "CSA", "CNSSI_1253"] as const;
/** Largest page the backend serves. */
export const FRAMEWORK_LIMIT = 5000;

/** §3.4.6.1 authorized Core-to-Reference pairs, by reference item type. */
export const REFERENCE_TARGETS: Partial<Record<NodeLabel, string[]>> = {
  Attack: ["AK_Technique", "AT_Technique"],
  Countermeasure: ["AK_Mitigation", "AK_DetectionStrategy", "AK_Analytic", "AT_Mitigation", "EMB3D_CourseOfAction"],
  SecurityControl: ["NIST_Control", "NIST_Enhancement"],
  Component: ["AK_Software", "AK_Asset", "EMB3D_Device"],
  Hazard: ["AK_Technique", "AT_Technique", "EMB3D_Vulnerability"],
  System: ["AK_Group", "AK_Campaign"],
};
export const labelsForType = (type: string) =>
  (Object.keys(REFERENCE_TARGETS) as NodeLabel[]).filter((label) => REFERENCE_TARGETS[label]!.includes(type));

/** Identifier of a reference item inside the reference partition. */
export const referenceKey = (node: Pick<ReferenceNode, "frameworkName" | "externalId">) =>
  `${node.frameworkName}:${node.externalId}`;
export function splitReferenceKey(key: string) {
  const at = key.indexOf(":");
  return { framework: key.slice(0, at), externalId: key.slice(at + 1) };
}

const literal = (value: string) =>
  `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, "\\n")}"`;
/** Annotation the translator writes on a Core feature that references this item. */
export const externalRefText = (node: ReferenceNode) =>
  `#externalref(framework = ${literal(node.frameworkName)}, externalId = ${literal(node.externalId)}, sourceUri = ${literal(node.sourceUri ?? "")})`;

/** §6.5.16.7 mapping from reference item type to `AttackLevel`. */
export function attackLevelFor(node: ReferenceNode): AttackLevel {
  if (node.externalType === "AK_Tactic") return "STRATEGY";
  return node.externalType === "AK_Technique" && node.properties.IsSubTechnique === true ? "PROCEDURE" : "TACTIC";
}

/* Hierarchy edges. Anything else is a cross-reference and appears in the inspector. */
const PARENT_TO_CHILD = /CONTAINS$|_HAS_|_GUIDES$|_USES_TECHNIQUE$|^MAPS_TO$/;
const CHILD_TO_PARENT = /_SUBTECHNIQUE_OF$|_RELATES_TO_DEVICE$/;
export interface ReferenceEdges {
  incoming: Array<{ type: string; sourceId: string }>;
  outgoing: Array<{ type: string; targetId: string }>;
}
export function childKeys(node: ReferenceNode, edges: ReferenceEdges): string[] {
  const mitigated = node.externalType === "EMB3D_Vulnerability";
  return [
    ...edges.outgoing.filter((edge) => PARENT_TO_CHILD.test(edge.type)).map((edge) => edge.targetId),
    ...edges.incoming
      .filter((edge) => CHILD_TO_PARENT.test(edge.type) || (mitigated && edge.type === "EMB3D_MITIGATES"))
      .map((edge) => edge.sourceId),
  ];
}
const TOP_LEVEL = /(Tactic|NIST_Family|StrategicDesignPrinciple|EMB3D_Device|CSA_Attribute|CNSSI_Allocation|CNSSI1253Allocation|Overlay)$/;

/** Whole framework, for hierarchy names and type counts. */
export function useFramework(framework: string) {
  const query = useReferenceNodes({ framework, limit: FRAMEWORK_LIMIT });
  return useMemo(() => {
    const items = query.data?.items ?? [];
    const byKey = new Map(items.map((node) => [referenceKey(node), node]));
    const counts = new Map<string, number>();
    for (const node of items) counts.set(node.externalType, (counts.get(node.externalType) ?? 0) + 1);
    const top = items.filter((node) => TOP_LEVEL.test(node.externalType));
    return {
      items,
      byKey,
      total: query.data?.total ?? 0,
      version: items.find((node) => node.frameworkVersion)?.frameworkVersion ?? "",
      types: [...counts].sort(([a], [b]) => a.localeCompare(b)),
      roots: (top.length > 0 ? top : items).slice().sort(compareReference),
      isLoading: query.isLoading,
      error: query.error,
    };
  }, [query.data, query.isLoading, query.error]);
}
export const compareReference = (a: ReferenceNode, b: ReferenceNode) =>
  a.externalId.localeCompare(b.externalId, "en", { numeric: true });
