import type {
  CoreNode,
  CoreRelationship,
  LossPathsPayload,
  HealthPayload,
  LossTreePayload,
  MetricDefinition,
  ControlsBaselinePayload,
  ControlsBaselineControl,
  ReferenceNode,
  TraceMatrixPayload,
  TraceCell,
} from "@/types/models";
import { NODE_SCHEMA } from "@/domain/schema";
import { traceReadiness } from "@/domain/traceEngine";
import { pathSummary, evaluateCapacity } from "@/domain/lossEngine";

// GraphStore returns compact nodes with canonical properties. Preserve the original
// properties and projected fields if the server already supplied a full DTO.
type Bag = Record<string, unknown>;
const object = (value: unknown): value is Bag => !!value && typeof value === "object" && !Array.isArray(value);
const labels = new Map(Object.values(NODE_SCHEMA).map((m) => [m.hidPrefix, m.label]));
function labelFor(id: string) {
  return labels.get(id.split("_")[0]);
}
function core(raw: Bag, props: Bag) {
  const n = raw as unknown as CoreNode;
  return {
    ...n,
    name: n.name ?? String(props.Name ?? ""),
    typeName: n.typeName ?? String(props.TypeName ?? n.label),
    shortDescription: n.shortDescription ?? props.ShortDescription ?? null,
    longDescription: n.longDescription ?? props.LongDescription ?? null,
    owner: n.owner ?? props.Owner,
    ownerEmail: n.ownerEmail ?? props.OwnerEmail,
    creator: n.creator ?? props.Creator,
    creatorEmail: n.creatorEmail ?? props.CreatorEmail,
    created: n.created ?? props.Created,
    lastTouch: n.lastTouch ?? props.LastTouch,
    versionId: n.versionId ?? props.VersionID,
  };
}
function reference(raw: Bag, p: Bag) {
  return {
    ...raw,
    externalId: raw.externalId ?? p.ExternalID,
    externalType: raw.externalType ?? p.ExternalType ?? raw.label,
    frameworkName: raw.frameworkName ?? p.FrameworkName,
    frameworkVersion: raw.frameworkVersion ?? p.FrameworkVersion,
    frameworkDomain: raw.frameworkDomain ?? p.FrameworkDomain,
    name: raw.name ?? p.Name,
    shortDescription: raw.shortDescription ?? p.ShortDescription,
    longDescription: raw.longDescription ?? p.LongDescription,
    sourceUri: raw.sourceUri ?? p.SourceURI,
    isDeprecated: raw.isDeprecated ?? p.IsDeprecated ?? false,
    isRevoked: raw.isRevoked ?? p.IsRevoked ?? false,
  } as ReferenceNode;
}
export function projectGraph(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(projectGraph);
  if (!object(value)) return value;
  if (typeof value.messageId === "string") {
    return {
      ...value,
      relatedNodeHIDs: value.relatedNodeHIDs ?? [],
      relatedRelationshipTypes: value.relatedRelationshipTypes ?? [],
      replyToId: value.replyToId ?? value.replyTo ?? null,
    };
  }
  if (
    typeof value.sourceId === "string" &&
    typeof value.targetId === "string" &&
    typeof value.type === "string"
  ) {
    const r = value as unknown as CoreRelationship;
    return {
      ...r,
      properties: r.properties ?? {},
      sourceHID: r.sourceHID ?? r.sourceId,
      targetHID: r.targetHID ?? r.targetId,
      sourceLabel: r.sourceLabel ?? labelFor(r.sourceId),
      targetLabel: r.targetLabel ?? labelFor(r.targetId),
    };
  }
  if (typeof value.label === "string" && object(value.properties)) {
    if (Object.hasOwn(NODE_SCHEMA, value.label)) return core(value, value.properties);
    if (value.properties.ExternalID) return reference(value, value.properties);
  }
  for (const key of Object.keys(value))
    if (!["properties", "goalStructure", "view", "snapshot", "metrics", "features"].includes(key))
      value[key] = projectGraph(value[key]);
  return value;
}
export function healthPayload(data: HealthPayload) {
  const counts = data.nodeCounts as Record<string, number>;
  if (String(data.status) === "ok") data.status = "UP";
  if (counts && counts.core === undefined) {
    data.nodeCounts = {
      ...counts,
      core: Object.entries(counts).reduce(
        (sum, [key, n]) => sum + (Object.hasOwn(NODE_SCHEMA, key) ? n : 0),
        0,
      ),
      reference: counts.reference ?? 0,
      tool: counts.tool ?? 0,
    };
  }
  return data;
}
function readJson<T>(v: unknown, fallback: T): T {
  if (v == null || v === "") return fallback;
  return typeof v === "string" ? JSON.parse(v) : (v as T);
}
export function lossPayload(data: LossTreePayload) {
  const p = data.loss.properties;
  const envelope = readJson<Bag>(p.AttackTreeJSON, {});
  const profile = readJson<Bag>(p.AnalysisProfileJSON, {});
  const defs = readJson<Bag[]>(p.MetricDefinitionsJSON, []);
  data.metricDefinitions ??= defs.map(
    (d) =>
      ({
        metricName: d.metricName ?? d.MetricName,
        metricDirection: d.metricDirection ?? d.MetricDirection,
        leafDefault: d.leafDefault ?? d.LeafDefault,
        andFormula: d.andFormula ?? d.ANDFormula,
        orFormula: d.orFormula ?? d.ORFormula,
        sandFormula: d.sandFormula ?? d.SANDFormula,
        thresholdDirection: d.thresholdDirection ?? d.ThresholdDirection,
        acceptanceThreshold: d.acceptanceThreshold ?? d.AcceptanceThreshold,
        description: d.description ?? d.Description,
      }) as MetricDefinition,
  );
  data.analysisProfile ??= {
    ...profile,
    mode: String(profile.mode).toUpperCase() === "SCENARIO" ? "SCENARIO" : "SCALAR",
    scenarioBudget: Number(profile.scenarioBudget ?? 1000),
  };
  data.view = {
    schemaVersion: "1.0",
    direction: "DOWN",
    viewport: { x: 0, y: 0, zoom: 1 },
    positions: {},
    collapsedNodeIds: [],
    visibleNodeProps: [],
    visibleMetricProps: [],
    typeColors: {},
    ...(data.view as Partial<LossTreePayload["view"]>),
  };
  data.findings ??= [];
  data.edges ??= [];
  data.nodes ??= [];
  if (!data.capacity || data.capacity.nodeCount == null) data.capacity = evaluateCapacity(data);
  data.pathCountExact ??= String(envelope.pathCountExact ?? pathSummary(data).totalExact);
  data.pathCountSaturated ??= Boolean(
    envelope.pathCountSaturated ?? BigInt(data.pathCountExact) > 9223372036854775807n,
  );
  return data;
}

type WireControl = ControlsBaselineControl & {
  ControlID?: string;
  ControlName?: string;
  SelectedBy?: Bag[];
  Selected?: boolean;
  TailoredOut?: boolean;
  TailorReason?: string;
  MappedControl?: string;
  RequirementCount?: number;
  Status?: ControlsBaselineControl["status"];
};
export function controlsPayload(
  data: ControlsBaselinePayload & { node?: CoreNode; baseline?: Bag },
): ControlsBaselinePayload {
  const b = data.baseline ?? data;
  const cat = (b.categorization ?? {}) as Bag,
    overlays = (b.overlays ?? {}) as Bag,
    survival = (b.survivability ?? {}) as Bag,
    resilience = (b.resilience ?? {}) as Bag;
  const baselineNode = data.baselineNode ?? data.node ?? null;
  const controls = (data.controls ?? b.controls ?? []) as WireControl[];
  const selectedCSA = (survival.selectedCSA ?? []) as (
    | string
    | ControlsBaselinePayload["survivability"]["selectedCSA"][number]
  )[];
  const selectedApproaches = (resilience.selectedApproaches ?? []) as (
    | string
    | ControlsBaselinePayload["resilience"]["selectedApproaches"][number]
  )[];
  return {
    ...data,
    baselineNode,
    lifecycleState: data.lifecycleState ?? baselineNode?.properties.Status ?? "DRAFT",
    categorization: {
      ...cat,
      confidentiality: cat.confidentiality ?? cat.confidentialityImpact ?? "NONE",
      integrity: cat.integrity ?? cat.integrityImpact ?? "NONE",
      availability: cat.availability ?? cat.availabilityImpact ?? "NONE",
      rationale: cat.rationale ?? cat.categorizationRationale ?? "",
    },
    overlays: {
      ...overlays,
      ids: overlays.ids ?? overlays.overlayIds ?? [],
      rationale: overlays.rationale ?? overlays.overlayRationale ?? "",
    },
    survivability: {
      ...survival,
      rationale: survival.rationale ?? survival.survivabilityRationale ?? "",
      selectedCSA: selectedCSA.map((x) =>
        typeof x === "string"
          ? {
              csaId: x,
              csaName: "",
              applicability: "",
              implementation: "",
              relatedAssetHIDs: [],
              relatedControlHIDs: [],
              relatedLossHIDs: [],
            }
          : x,
      ),
    },
    resilience: {
      ...resilience,
      rationale: resilience.rationale ?? resilience.resilienceRationale ?? "",
      selectedApproaches: selectedApproaches.map((x) =>
        typeof x === "string"
          ? {
              approachId: x,
              approachName: "",
              principleId: "",
              techniqueId: "",
              strategy: "",
              implementation: "",
              rationale: "",
            }
          : x,
      ),
    },
    controls: controls.map((c) => {
      if (c.controlId) return c;
      return {
        controlId: c.ControlID,
        controlName: c.ControlName,
        family: c.ControlID?.split("-")[0],
        sources: c.sources ?? [],
        selectedBy: (c.SelectedBy ?? []).map((s) => ({
          ...s,
          basis: s.Basis,
          securityObjective: s.SecurityObjective,
          impactLevel: s.ImpactLevel,
          allocationSymbol: s.AllocationSymbol,
        })),
        selected: c.Selected,
        tailoredOut: c.TailoredOut,
        tailorReason: c.TailorReason ?? null,
        mappedControlHID: c.MappedControl ?? null,
        requirementCount: c.RequirementCount ?? 0,
        status: c.Status,
      };
    }),
  } as ControlsBaselinePayload;
}
export function tracePayload(data: TraceMatrixPayload) {
  data.cells = (data.cells ?? []).map((c: TraceCell | CoreRelationship) => {
    if ("entityHID" in c) return c;
    const p = c.properties;
    return {
      entityHID: c.sourceHID,
      stateHID: p.TraceStateHID,
      relType: c.type,
      status: p.TraceStatus,
      relationshipId: c.id,
      traceVersion: p.TraceVersion,
      traceDate: p.TraceDate,
      traceNote: p.TraceNote,
      acknowledgedInvalidation: p.AcknowledgedInvalidation,
    } as TraceCell;
  });
  if (!object(data.readiness)) data.readiness = traceReadiness(data);
  data.status = data.cells.some((c) => c.status === "INVALIDATED")
    ? "CONTAINS_INVALIDATIONS"
    : data.cells.length
      ? "PRIOR_TRACE_EXISTS"
      : "NEW_SESSION";
  return data;
}
export function pathsPayload(data: LossPathsPayload, page = 1, pageSize = 100) {
  data.page ??= page;
  data.pageSize ??= pageSize;
  data.paths = (data.paths ?? []).map((row, i) => {
    const raw = row as typeof row & {
      nodes?: string[];
      isRV?: boolean;
      allowedRV?: boolean;
      completeBlock?: boolean;
    };
    const nodeHIDs = row.nodeHIDs ?? raw.nodes ?? [];
    return {
      ...row,
      index: row.index ?? (page - 1) * pageSize + i + 1,
      nodeHIDs,
      nodeNames: row.nodeNames ?? nodeHIDs,
      leafName: row.leafName ?? row.leafHID,
      status:
        row.status ??
        (raw.isRV
          ? raw.allowedRV
            ? "RV_ALLOWED"
            : "RV"
          : raw.completeBlock || labelFor(row.leafHID) === "Countermeasure"
            ? "BLOCKED"
            : "DERIVED"),
      passFail: row.passFail ?? {},
      metrics: row.metrics ?? {},
    };
  });
  return data;
}
export function controlsCommitRequest(body: Partial<ControlsBaselinePayload> & { soiHID: string }) {
  const c = body.categorization,
    o = body.overlays,
    s = body.survivability,
    r = body.resilience;
  const controls = body.controls?.map(({ mappedControlHID, ...rest }) => ({
    ...rest,
    mappedControl: mappedControlHID,
  }));
  return {
    soiHID: body.soiHID,
    status: body.lifecycleState,
    controls,
    baseline: c
      ? {
          schema: "SSTPA-CB-1.0",
          categorization: {
            confidentialityImpact: c.confidentiality,
            integrityImpact: c.integrity,
            availabilityImpact: c.availability,
            categorizationRationale: c.rationale,
          },
          overlays: { ...o, overlayIds: o?.ids, overlayRationale: o?.rationale },
          survivability: { ...s, survivabilityRationale: s?.rationale },
          resilience: { ...r, resilienceRationale: r?.rationale },
          controls,
        }
      : undefined,
  };
}
export function goalPayload<T extends { goalStructure: unknown }>(graph: T) {
  // Leave malformed/future snapshots intact for repair. Never overwrite an unreadable view.
  if (typeof graph.goalStructure === "string") {
    try {
      graph.goalStructure = JSON.parse(graph.goalStructure);
    } catch {
      graph.goalStructure = { unparsedSnapshot: graph.goalStructure, readOnly: true };
    }
  }
  return graph;
}
