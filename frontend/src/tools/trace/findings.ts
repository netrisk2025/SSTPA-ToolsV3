import type { CoreNode, CoreRelationship, TraceStatus } from "@/types/models";
import { ASSURANCES, assuranceLabel, compareHid, CRITICALITIES, criticalitiesOf, assurancesOf, type GraphIndex } from "../assets/toolkit/graph";

export const TRACE_TYPES = ["HOLDS", "TRANSPORTS", "USES"];
/** Matrix row groups, in the order §6.5.9.5 gives them. */
export const ENTITY_LABELS = ["Interface", "SystemFunction", "Component"] as const;

export const FINDING_CATEGORIES = [
  "Unassigned Entities",
  "Entities Without Requirements",
  "Invalidated Relationships",
  "Superseded Relationships",
  "Criticality Inconsistency",
  "Orphaned Requirements",
  "Duplicate Protection Requirements",
  "Loss Trees With No Trace Data",
  "Loss Trees With Partial Trace Data",
  "States Not Assigned to Any Environment",
] as const;
export type FindingCategory = (typeof FINDING_CATEGORIES)[number];

export interface TraceFinding {
  category: FindingCategory;
  severity: "ERROR" | "WARNING" | "INFO";
  node: CoreNode;
  message: string;
  asset?: CoreNode;
  relationship?: CoreRelationship;
}

export const entitiesOf = (index: GraphIndex) =>
  ENTITY_LABELS.flatMap((label) => [...index.list(label)].sort((a, b) => compareHid(a.hid, b.hid)));

/** Stored status, or INVALIDATED when the State the connector names is gone (§6.5.9.9). */
export function traceStatusOf(relationship: CoreRelationship, index: GraphIndex): TraceStatus {
  const status = relationship.properties.TraceStatus as TraceStatus;
  return status === "CURRENT" && !index.get(String(relationship.properties.TraceStateHID)) ? "INVALIDATED" : status;
}

/** Flags on which an entity differs from the OR-union of its CURRENT Assets, and Levels from their maximum. */
export function criticalityMismatch(entity: CoreNode, assets: CoreNode[]): string[] {
  const flag = (key: string) => assets.some((asset) => asset.properties[key] === true) !== (entity.properties[key] === true);
  const level = (key: string) => {
    const levels = assets.flatMap((asset) => (typeof asset.properties[key] === "number" ? [asset.properties[key]] : []));
    return (levels.length > 0 ? Math.max(...levels) : null) !== (entity.properties[key] ?? null);
  };
  return [
    ...CRITICALITIES.filter((name) => flag(`${name}Critical`)),
    ...CRITICALITIES.filter((name) => level(`${name}Level`)).map((name) => `${name} Level`),
    ...ASSURANCES.filter(flag).map(assuranceLabel),
  ];
}

const isProtection = (requirement: CoreNode) => / SHALL protect the .+ of .+\.$/.test(String(requirement.properties.RStatement ?? ""));

export function traceFindings(index: GraphIndex): TraceFinding[] {
  const findings: TraceFinding[] = [];
  const traces = entitiesOf(index).map((entity) => ({
    entity,
    links: index
      .out(entity.hid)
      .filter((relationship) => TRACE_TYPES.includes(relationship.type))
      .map((relationship) => ({ relationship, status: traceStatusOf(relationship, index), asset: index.get(relationship.targetHID) })),
  }));

  for (const { entity, links } of traces) {
    const current = links.filter((link) => link.status === "CURRENT");
    const assets = [...new Set(current.flatMap((link) => link.asset ?? []))];
    if (current.length === 0) findings.push({ category: "Unassigned Entities", severity: "INFO", node: entity, message: "No current connector to an Asset" });
    if (assets.length > 0 && index.out(entity.hid, "HAS_REQUIREMENT").length === 0)
      findings.push({ category: "Entities Without Requirements", severity: "WARNING", node: entity, message: "Traced to an Asset without a Requirement" });
    const mismatch = criticalityMismatch(entity, assets);
    if (mismatch.length > 0)
      findings.push({ category: "Criticality Inconsistency", severity: "ERROR", node: entity, message: `Differs from current Assets: ${mismatch.join(", ")}` });

    for (const { relationship, status, asset } of links) {
      const state = String(relationship.properties.TraceStateHID);
      const detail = `${relationship.type} ${relationship.targetHID} in ${state}`;
      if (status === "INVALIDATED" && relationship.properties.AcknowledgedInvalidation !== true)
        findings.push({ category: "Invalidated Relationships", severity: "WARNING", node: entity, asset, relationship, message: detail });
      const replaced = links.some(
        (other) => other.status === "CURRENT" && other.relationship.targetHID === relationship.targetHID && other.relationship.properties.TraceStateHID === state,
      );
      if (status === "SUPERSEDED" && !replaced)
        findings.push({ category: "Superseded Relationships", severity: "INFO", node: entity, asset, relationship, message: `${detail} has no current replacement` });
    }

    const statements = new Map<string, CoreNode>();
    for (const requirement of index.targets(entity.hid, "HAS_REQUIREMENT", "Requirement").filter(isProtection)) {
      const statement = String(requirement.properties.RStatement);
      const first = statements.get(statement);
      if (first)
        findings.push({ category: "Duplicate Protection Requirements", severity: "WARNING", node: requirement, message: `Repeats ${first.hid} on ${entity.hid}` });
      else statements.set(statement, requirement);
    }
  }

  for (const requirement of index.list("Requirement"))
    if (requirement.properties.Orphan === true && isProtection(requirement))
      findings.push({ category: "Orphaned Requirements", severity: "WARNING", node: requirement, message: String(requirement.properties.RStatement) });

  for (const asset of index.list("Asset")) {
    const statuses = traces.map(({ links }) => links.filter((link) => link.asset === asset).map((link) => link.status)).filter((list) => list.length > 0);
    const ready = statuses.filter((list) => list.includes("CURRENT")).length;
    if (ready === statuses.length && ready > 0) continue;
    for (const loss of index.targets(asset.hid, "HAS_LOSS"))
      findings.push(
        ready === 0
          ? { category: "Loss Trees With No Trace Data", severity: "WARNING", node: loss, asset, message: `${asset.hid} has no current connector` }
          : {
              category: "Loss Trees With Partial Trace Data",
              severity: "WARNING",
              node: loss,
              asset,
              message: `${statuses.length - ready} of ${statuses.length} traced entities have no current connector to ${asset.hid}`,
            },
      );
  }

  for (const state of index.list("State"))
    if (index.out(state.hid, "VALID_IN").length === 0)
      findings.push({ category: "States Not Assigned to Any Environment", severity: "WARNING", node: state, message: "No ValidIn connector" });
  return findings;
}

/** `Mission, Confidentiality` for tables and reports. */
export const flagNames = (node: CoreNode) => [...criticalitiesOf(node.properties), ...assurancesOf(node.properties).map(assuranceLabel)];
