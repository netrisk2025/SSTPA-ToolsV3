import type {
  ControlsBaselineControl as Control,
  ControlsBaselinePayload,
  ImpactLevel,
  ReferenceNode,
} from "@/types/models";
import { tableExport } from "./sysmlFormat";
export type Categorization = Pick<
  ControlsBaselinePayload["categorization"],
  "confidentiality" | "integrity" | "availability"
>;
type Source = "Overlay" | "CSA" | "CyberResilience" | "UserAdded";
type Extra = Pick<Control, "controlId" | "controlName" | "family"> & { source: Source; basis?: string };
export type Allocation = Pick<ReferenceNode, "name" | "externalId" | "properties">;
export function classifyControl(c: Control): Control["status"] {
  if (!c.controlId.trim() || !Number.isInteger(c.requirementCount) || c.requirementCount < 0) return "Error";
  if (c.tailoredOut) return c.tailorReason?.trim() ? "Tailored" : "Error";
  return c.mappedControlHID?.trim() && c.requirementCount > 0 ? "Implemented" : "Incomplete";
}
export function validateTailoring(controls: Control[]) {
  return controls
    .filter((c) => c.tailoredOut && !c.tailorReason?.trim())
    .map((c) => ({ controlId: c.controlId, message: "A tailoring rationale is required." }));
}
export function buildControlsBaseline(
  rows: Allocation[],
  impacts: Categorization,
  extras: Extra[] = [],
): Control[] {
  const controls = new Map<string, Control>();
  function select(
    controlId: string,
    controlName: string,
    family: string,
    source: string,
    reason: Control["selectedBy"][number],
  ) {
    let c = controls.get(controlId);
    if (!c) {
      c = {
        controlId,
        controlName,
        family,
        sources: [],
        selectedBy: [],
        selected: true,
        tailoredOut: false,
        tailorReason: null,
        mappedControlHID: null,
        requirementCount: 0,
        status: "Incomplete",
      };
      controls.set(controlId, c);
    }
    if (!c.sources.includes(source)) c.sources.push(source);
    if (
      !c.selectedBy.some(
        (r) =>
          r.basis === reason.basis &&
          r.securityObjective === reason.securityObjective &&
          r.impactLevel === reason.impactLevel &&
          r.allocationSymbol === reason.allocationSymbol,
      )
    )
      c.selectedBy.push(reason);
  }
  const axes = ["confidentiality", "integrity", "availability"] as const;
  if (axes.some((axis) => impacts[axis] !== "NONE"))
    for (const row of rows) {
      const p = row.properties;
      if (p.WithdrawnFlag === true) continue;
      const controlId = String(p.ControlID ?? row.externalId);
      function consider(basis: string, securityObjective: string, impactLevel: ImpactLevel, symbol: unknown) {
        const allocationSymbol = String(symbol ?? "").trim();
        if (allocationSymbol !== "X" && allocationSymbol !== "+") return;
        select(controlId, row.name, String(p.FamilyID ?? controlId.split("-")[0]), "CNSSI1253", {
          basis,
          securityObjective,
          impactLevel,
          allocationSymbol,
        });
      }
      const symbols = Object.fromEntries(
        Object.entries(p).map(([k, v]) => [k.toUpperCase().replaceAll("_", ""), v]),
      );
      consider("PrivacyBaseline", "Privacy", "NONE", symbols.PRIVACY ?? symbols.PRIVACYBASELINE);
      for (const objective of axes) {
        const level = impacts[objective],
          axis = objective[0].toUpperCase() + objective.slice(1);
        if (level !== "NONE")
          consider(axis, axis, level, symbols[axis.toUpperCase() + level] ?? symbols[axis[0] + level]);
      }
    }
  for (const x of extras)
    select(x.controlId, x.controlName, x.family, x.source, {
      basis: x.basis ?? x.source,
      securityObjective: "",
      impactLevel: "NONE",
      allocationSymbol: "",
    });
  return [...controls.values()];
}
export const generateCnssiBaseline = buildControlsBaseline;
export function exportSrtm(controls: Control[], format: "csv" | "md" = "csv") {
  return tableExport(
    [
      [
        "Control ID",
        "Control name",
        "Family",
        "Sources",
        "Selected by",
        "Selected",
        "Tailored out",
        "Tailor reason",
        "Mapped control",
        "Requirements",
        "Status",
      ],
      ...controls.map((c) => [
        c.controlId,
        c.controlName,
        c.family,
        c.sources.join(", "),
        c.selectedBy
          .map((s) => [s.basis, s.securityObjective, s.impactLevel, s.allocationSymbol].join(" "))
          .join(", "),
        c.selected,
        c.tailoredOut,
        c.tailorReason,
        c.mappedControlHID,
        c.requirementCount,
        classifyControl(c),
      ]),
    ],
    format,
  );
}
