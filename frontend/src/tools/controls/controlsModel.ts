import type {
  ControlsBaselineControl as Control,
  ControlsBaselinePayload,
  CoreNode,
  ReferenceNode,
} from "@/types/models";
import type { ControlsRequest } from "@/api/client";
import type { CommitPreview } from "@/components/drawer/drawerTypes";
import { classifyControl, exportSrtm, validateTailoring } from "@/domain/controlsEngine";
import { NODE_SCHEMA } from "@/domain/schema";
import { tableExport } from "@/domain/sysmlFormat";
import { compareHid, prop, type GraphIndex } from "../loss/support/graph";
import type { TreeFinding } from "../loss/lossDraft";
import { referenceKey } from "../reference/referenceData";
import type { Taxonomy } from "./taxonomy";

export const STAGES = ["DRAFT", "REVIEWED", "BASELINED", "APPROVED"] as const;
export type Stage = (typeof STAGES)[number];
export const isStage = (value: unknown): value is Stage => STAGES.includes(value as Stage);
export const SOURCES = ["CNSSI1253", "Overlay", "CSA", "CyberResilience", "UserAdded"] as const;

export type Approach = ControlsBaselinePayload["resilience"]["selectedApproaches"][number];
export type Attribute = ControlsBaselinePayload["survivability"]["selectedCSA"][number];
/** Editable copy of the stored baseline. */
export type Baseline = Omit<ControlsBaselinePayload, "baselineNode">;

export function baselineFrom(payload: ControlsBaselinePayload): Baseline {
  const { baselineNode: _, ...rest } = payload;
  return { ...rest, lifecycleState: isStage(rest.lifecycleState) ? rest.lifecycleState : "DRAFT" };
}

/* -------------------------------------------------------------- controls */

/** A control joined with Reference Data and live Core Data. */
export interface ControlRow {
  control: Control;
  name: string;
  /** Absent from imported NIST SP 800-53. */
  unknown: boolean;
  mapped: CoreNode | undefined;
  /** Mapping comes from a matching ControlID and is saved on the next commit. */
  matched: boolean;
  requirements: CoreNode[];
  status: Control["status"];
}

export function controlRows(baseline: Baseline, live: GraphIndex, taxonomy: Taxonomy): ControlRow[] {
  const candidates = live.list("SecurityControl");
  return baseline.controls
    .map((control): ControlRow => {
      const explicit = control.mappedControlHID ? live.node(control.mappedControlHID) : undefined;
      const missing = Boolean(control.mappedControlHID) && !explicit;
      // The service applies the same match when a control has no mapping.
      const match = control.mappedControlHID
        ? undefined
        : candidates.find((node) => prop(node, "ControlID") === control.controlId || prop(node, "ReferenceID") === control.controlId);
      const mapped = explicit ?? match;
      const requirements = mapped ? live.out(mapped.hid, "HAS_REQUIREMENT").flatMap((edge) => live.node(edge.targetHID) ?? []) : [];
      const reference = taxonomy.nist(control.controlId);
      const unknown = !reference && !taxonomy.isLoading;
      return {
        control,
        name: control.controlName || reference?.name || "",
        unknown,
        mapped,
        matched: !explicit && Boolean(match),
        requirements,
        status:
          unknown || missing
            ? "Error"
            : classifyControl({ ...control, mappedControlHID: mapped?.hid ?? null, requirementCount: requirements.length }),
      };
    })
    .sort((a, b) => compareHid(a.control.controlId, b.control.controlId));
}
export const isActive = (control: Control) => control.selected && !control.tailoredOut;

export const setControl = (baseline: Baseline, controlId: string, patch: Partial<Control>): Baseline => ({
  ...baseline,
  controls: baseline.controls.map((control) => (control.controlId === controlId ? { ...control, ...patch } : control)),
});

/* ------------------------------------------------------------ generation */

export function generateRequest(baseline: Baseline, soiHID: string): ControlsRequest {
  const { categorization, overlays, survivability, resilience } = baseline;
  return {
    soiHID,
    confidentialityImpact: categorization.confidentiality,
    integrityImpact: categorization.integrity,
    availabilityImpact: categorization.availability,
    categorizationRationale: categorization.rationale,
    overlayIds: overlays.ids,
    overlayRationale: overlays.rationale,
    selectedCSA: survivability.selectedCSA.map((item) => item.csaId),
    survivabilityRationale: survivability.rationale,
    selectedApproaches: resilience.selectedApproaches.map((item) => item.approachId),
    resilienceRationale: resilience.rationale,
    userAdded: baseline.controls.filter((control) => control.sources.includes("UserAdded")).map((control) => control.controlId),
  };
}

/** Analyst decisions survive regeneration; provenance comes from the generated control. */
const carry = (generated: Control, previous: Control | undefined): Control =>
  previous
    ? {
        ...generated,
        tailoredOut: previous.tailoredOut,
        tailorReason: previous.tailorReason,
        mappedControlHID: previous.mappedControlHID,
        requirementCount: previous.requirementCount,
        status: previous.status,
      }
    : generated;

export interface MergeResult {
  baseline: Baseline;
  added: string[];
  removed: string[];
}
/** Replaces the generated union. Controls stored without provenance cannot be attributed, so they stay. */
export function applyGenerated(baseline: Baseline, generated: Control[]): MergeResult {
  const previous = new Map(baseline.controls.map((control) => [control.controlId, control]));
  const next = new Set(generated.map((control) => control.controlId));
  const kept = baseline.controls.filter((control) => !next.has(control.controlId) && control.sources.length === 0);
  const retained = new Set([...next, ...kept.map((control) => control.controlId)]);
  return {
    baseline: { ...baseline, controls: [...generated.map((control) => carry(control, previous.get(control.controlId))), ...kept] },
    added: generated.filter((control) => !previous.has(control.controlId)).map((control) => control.controlId),
    removed: baseline.controls.filter((control) => !retained.has(control.controlId)).map((control) => control.controlId),
  };
}
/** Adds chosen candidates and merges provenance into controls already present. */
export function addCandidates(baseline: Baseline, candidates: Control[]): Baseline {
  const incoming = new Map(candidates.map((control) => [control.controlId, control]));
  const known = new Set(baseline.controls.map((control) => control.controlId));
  const reason = (item: Control["selectedBy"][number]) => JSON.stringify(Object.entries(item).sort());
  return {
    ...baseline,
    controls: [
      ...baseline.controls.map((control) => {
        const extra = incoming.get(control.controlId);
        if (!extra) return control;
        const seen = new Set(control.selectedBy.map(reason));
        return {
          ...control,
          controlName: control.controlName || extra.controlName,
          selected: true,
          sources: [...new Set([...control.sources, ...extra.sources])],
          selectedBy: [...control.selectedBy, ...extra.selectedBy.filter((item) => !seen.has(reason(item)))],
        };
      }),
      ...candidates.filter((control) => !known.has(control.controlId)),
    ],
  };
}
/** Reference items that contributed a control, e.g. `CSA CSA-03`. */
export const provenance = (control: Control) =>
  control.selectedBy.map((item) => {
    const source = (item as { SourceID?: string }).SourceID;
    return [item.basis, item.impactLevel && item.impactLevel !== "NONE" ? item.impactLevel : "", item.allocationSymbol, source]
      .filter(Boolean)
      .join(" ");
  });

/* ------------------------------------------------------------ validation */

export function baselineFindings(baseline: Baseline, rows: ControlRow[], taxonomy: Taxonomy): TreeFinding[] {
  const found: TreeFinding[] = [];
  const add = (severity: TreeFinding["severity"], hid: string, message: string) => found.push({ severity, hid, message });
  for (const item of validateTailoring(baseline.controls)) add("ERROR", item.controlId, item.message);
  for (const { control, unknown, mapped, requirements } of rows) {
    if (unknown) add("ERROR", control.controlId, "Not in imported NIST SP 800-53 Reference Data");
    if (control.mappedControlHID && !mapped) add("ERROR", control.controlId, `Mapped SecurityControl ${control.mappedControlHID} no longer exists`);
    if (!isActive(control) || unknown) continue;
    if (!mapped) add("WARNING", control.controlId, "No mapped SecurityControl");
    else if (requirements.length === 0) add("WARNING", control.controlId, `${mapped.hid} has no Requirement`);
  }
  const { categorization, survivability, resilience } = baseline;
  if (
    [categorization.confidentiality, categorization.integrity, categorization.availability].some((level) => level !== "NONE") &&
    !categorization.rationale.trim()
  )
    add("WARNING", "", "CategorizationRationale is empty");
  if (baseline.overlays.ids.length > 0 && !baseline.overlays.rationale.trim()) add("WARNING", "", "OverlayRationale is empty");
  const ids = new Set(baseline.controls.map((control) => control.controlId));
  const covered = (key: string) => taxonomy.mapped(key, "NIST_800_53_R5").some((id) => ids.has(id));
  for (const item of survivability.selectedCSA) {
    if (!item.applicability?.trim() || !item.implementation?.trim()) add("WARNING", item.csaId, "Applicability or implementation is empty");
    if (!taxonomy.isLoading && !covered(`CSA:${item.csaId}`)) add("WARNING", item.csaId, "No mapped NIST control in the baseline");
  }
  for (const item of resilience.selectedApproaches) {
    if (!item.strategy?.trim() || !item.implementation?.trim() || !item.rationale?.trim())
      add("WARNING", item.approachId, "Strategy, implementation or rationale is empty");
    if (!taxonomy.isLoading && !covered(`CREF:${item.approachId}`)) add("WARNING", item.approachId, "No mapped NIST control in the baseline");
  }
  return found;
}

/* ---------------------------------------------------------------- commit */

/** Wire body: identifier lists are derived from the captured Approaches. */
export function commitBody(baseline: Baseline, soiHID: string) {
  const unique = (values: string[]) => [...new Set(values.filter(Boolean))];
  const { selectedApproaches } = baseline.resilience;
  return {
    soiHID,
    ...baseline,
    resilience: {
      ...baseline.resilience,
      selectedPrinciples: unique(selectedApproaches.map((item) => item.principleId)),
      selectedTechniques: unique(selectedApproaches.map((item) => item.techniqueId)),
    },
  };
}

const text = (value: unknown) => JSON.stringify(value);
export function changedParts(draft: Baseline, base: Baseline): string[] {
  const before = new Map(base.controls.map((control) => [control.controlId, text(control)]));
  const after = new Set(draft.controls.map((control) => control.controlId));
  return [
    ...(["categorization", "overlays", "survivability", "resilience"] as const)
      .filter((key) => text(draft[key]) !== text(base[key]))
      .map((key) => `Update ${key}`),
    ...(draft.lifecycleState !== base.lifecycleState ? [`Lifecycle ${base.lifecycleState} → ${draft.lifecycleState}`] : []),
    ...draft.controls.flatMap((control) => {
      const old = before.get(control.controlId);
      if (old === undefined) return [`Add ${control.controlId}`];
      return old === text(control) ? [] : [`Update ${control.controlId}${control.tailoredOut ? " TailoredOut" : ""}`];
    }),
    ...base.controls.filter((control) => !after.has(control.controlId)).map((control) => `Remove ${control.controlId}`),
  ];
}

/** The service maps every active control and gives each SecurityControl a Requirement. */
export function commitPreview(rows: ControlRow[], changes: string[], exists: boolean, warnings: string[]): CommitPreview {
  const active = rows.filter((row) => isActive(row.control));
  const creating = active.filter((row) => !row.mapped);
  const mapped = [...new Map(active.flatMap((row) => (row.mapped ? [[row.mapped.hid, row] as const] : []))).values()];
  const without = mapped.filter((row) => row.requirements.length === 0);
  return {
    creates: creating.length * 2 + without.length + Number(!exists),
    updates: Number(exists),
    deletes: 0,
    relCreates: creating.length * 5 + without.length * 2,
    relDeletes: 0,
    items: [
      ...changes,
      ...creating.map((row) => `Create ${NODE_SCHEMA.SecurityControl.stereotype} ${row.control.controlId} ${row.name} with a Requirement`),
      ...without.map((row) => `Create Requirement for ${row.mapped!.hid}`),
    ],
    orphans: [],
    peerOwners: [],
    warnings,
  };
}

/* ---------------------------------------------------------- traceability */

export interface TraceRow {
  principle?: ReferenceNode;
  technique?: ReferenceNode;
  approach?: ReferenceNode;
  csa?: ReferenceNode;
  control: ControlRow;
  countermeasure?: CoreNode;
  requirements: CoreNode[];
}

/** Every provenance chain of each active control, SRS §6.5.17.5D. */
export function traceRows(baseline: Baseline, rows: ControlRow[], live: GraphIndex, taxonomy: Taxonomy): TraceRow[] {
  const approaches = baseline.resilience.selectedApproaches.flatMap((item) => {
    const node = taxonomy.find(`CREF:${item.approachId}`);
    if (!node) return [];
    const technique = item.techniqueId ? `CREF:${item.techniqueId}` : taxonomy.parents(referenceKey(node))[0];
    const principle = item.principleId ? `CREF:${item.principleId}` : technique && taxonomy.parents(technique)[0];
    return [{ approach: node, technique: technique ? taxonomy.find(technique) : undefined, principle: principle ? taxonomy.find(principle) : undefined }];
  });
  const attributes = baseline.survivability.selectedCSA.flatMap((item) => taxonomy.find(`CSA:${item.csaId}`) ?? []);
  const reaches = (node: ReferenceNode, controlId: string) => taxonomy.mapped(referenceKey(node), "NIST_800_53_R5").includes(controlId);
  return rows
    .filter((row) => isActive(row.control))
    .flatMap((row): TraceRow[] => {
      const id = row.control.controlId;
      const chains: Array<Pick<TraceRow, "principle" | "technique" | "approach" | "csa">> = [];
      const viaApproach = new Set<string>();
      for (const chain of approaches) {
        // Expansion follows an Approach through every CSA it maps to, selected or not.
        const linked = taxonomy.csa.filter(
          (csa) => taxonomy.mapped(referenceKey(chain.approach), "CSA").includes(csa.externalId) && reaches(csa, id),
        );
        for (const csa of linked) {
          viaApproach.add(csa.externalId);
          chains.push({ ...chain, csa });
        }
        if (linked.length === 0 && reaches(chain.approach, id)) chains.push(chain);
      }
      for (const csa of attributes) if (!viaApproach.has(csa.externalId) && reaches(csa, id)) chains.push({ csa });
      if (chains.length === 0) chains.push({});
      const satisfiedBy = row.mapped
        ? live.in(row.mapped.hid, "SATISFIES").flatMap((edge) => live.node(edge.sourceHID) ?? [])
        : [];
      return chains.flatMap((chain) =>
        (satisfiedBy.length > 0 ? satisfiedBy : [undefined]).map((countermeasure) => ({
          ...chain,
          control: row,
          countermeasure,
          requirements: [
            ...new Map(
              [
                ...row.requirements,
                ...(countermeasure ? live.out(countermeasure.hid, "HAS_REQUIREMENT").flatMap((edge) => live.node(edge.targetHID) ?? []) : []),
              ].map((node) => [node.hid, node]),
            ).values(),
          ],
        })),
      );
    });
}

const cite = (node?: ReferenceNode) => (node ? `${node.externalId} ${node.name}` : "");
const core = (node?: CoreNode) => (node ? `${node.hid} ${node.name}` : "");
export const TRACE_HEADERS = ["Principle", "Technique", "Approach", "CSA", "NIST Control", "SecurityControl", "Countermeasure", "Requirement"];
export const traceExport = (rows: TraceRow[], format: "csv" | "md") =>
  tableExport(
    [
      TRACE_HEADERS,
      ...rows.map((row) => [
        cite(row.principle),
        cite(row.technique),
        cite(row.approach),
        cite(row.csa),
        `${row.control.control.controlId} ${row.control.name}`,
        core(row.control.mapped),
        core(row.countermeasure),
        row.requirements.map(core).join(", "),
      ]),
    ],
    format,
  );
/** Security Requirements Traceability Matrix with live mappings and requirement counts. */
export const srtm = (rows: ControlRow[], format: "csv" | "md") =>
  exportSrtm(
    rows.map((row) => ({
      ...row.control,
      controlName: row.name,
      mappedControlHID: row.mapped?.hid ?? row.control.mappedControlHID,
      requirementCount: row.requirements.length,
    })),
    format,
  );
