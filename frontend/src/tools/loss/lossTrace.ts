import type { CoreNode, CoreRelationship } from "@/types/models";
import { compareHid, ENTITY_LABELS, isCurrentTrace, prop, TRACE_TYPES, type GraphIndex } from "./support/graph";

export interface TraceCoverage {
  asset: CoreNode | undefined;
  environment: CoreNode | undefined;
  /** States valid in the Loss Environment, in StateSequence order. */
  states: CoreNode[];
  entities: CoreNode[];
  cells: Map<string, CoreRelationship[]>;
  /** HIDs of States with at least one CURRENT entity trace. */
  covered: Set<string>;
  /** Entities with at least one CURRENT trace in a valid State. */
  traced: Set<string>;
  level: "none" | "partial" | "full";
}
export const cellKey = (entityHID: string, stateHID: string) => `${entityHID} ${stateHID}`;

export function traceCoverage(index: GraphIndex, lossHID: string): TraceCoverage {
  const asset = index.node(index.in(lossHID, "HAS_LOSS")[0]?.sourceHID);
  const environment = index.node(index.out(lossHID, "HAS_ENVIRONMENT")[0]?.targetHID);
  const sequence = (state: CoreNode) => {
    const value = state.properties.StateSequence;
    return typeof value === "number" ? value : Infinity;
  };
  const states = index
    .list("State")
    .filter((state) => index.out(state.hid, "VALID_IN").some((edge) => edge.targetHID === environment?.hid))
    .sort((a, b) => (sequence(a) === sequence(b) ? compareHid(a.hid, b.hid) : sequence(a) - sequence(b)));
  const valid = new Set(states.map((state) => state.hid));
  const cells = new Map<string, CoreRelationship[]>();
  const covered = new Set<string>();
  const traced = new Set<string>();
  for (const edge of asset ? index.in(asset.hid, ...TRACE_TYPES) : []) {
    const state = prop(edge, "TraceStateHID");
    if (!ENTITY_LABELS.includes(edge.sourceLabel) || !valid.has(state)) continue;
    const key = cellKey(edge.sourceHID, state);
    cells.set(key, [...(cells.get(key) ?? []), edge]);
    if (!isCurrentTrace(edge)) continue;
    covered.add(state);
    traced.add(edge.sourceHID);
  }
  return {
    asset,
    environment,
    states,
    entities: ENTITY_LABELS.flatMap((label) => index.list(label)),
    cells,
    covered,
    traced,
    level: covered.size === 0 ? "none" : covered.size < states.length ? "partial" : "full",
  };
}
export const hasAttacks = (index: GraphIndex, coverage: TraceCoverage) =>
  [...coverage.traced].some((hid) => index.in(hid, "EXPLOITS").length > 0);
