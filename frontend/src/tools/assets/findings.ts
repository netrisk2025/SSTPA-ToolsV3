import type { CoreNode } from "@/types/models";
import {
  assuranceLabel,
  assurancesOf,
  criticalitiesOf,
  CRITICALITY_KEYS,
  isDerived,
  type GraphIndex,
} from "./toolkit/graph";

export type AssetFindingKind =
  | "PARENT"
  | "INHERITANCE"
  | "NO_CRITICALITY"
  | "NO_ASSURANCE"
  | "NO_REGIME"
  | "NO_GOAL"
  | "LOSS_ENVIRONMENT"
  | "LOSS_INVALIDATED"
  | "LOSS_MISSING"
  | "LOSS_UNSUPPORTED";

export interface AssetFinding {
  kind: AssetFindingKind;
  severity: "ERROR" | "WARNING" | "INFO";
  asset: CoreNode;
  /** Set on findings about one Loss. */
  loss?: CoreNode;
  message: string;
}

/** Parent named by `AssetParent`, which may be a HID or uuid. */
export function assetParent(asset: CoreNode, index: GraphIndex): CoreNode | undefined {
  const id = asset.properties.AssetParent;
  if (typeof id !== "string" || !id) return undefined;
  return index.list("Asset").find((node) => node.hid === id || node.uuid === id);
}

/** Criticality flags, levels and descriptions a DERIVED Asset takes from its parent (§6.5.7.6). */
export const inheritedCriticality = (parent: CoreNode) =>
  Object.fromEntries(CRITICALITY_KEYS.map((key) => [key, parent.properties[key] ?? (key.endsWith("Critical") ? false : null)]));

const hasPair = (loss: CoreNode, criticality: string, assurance: string) =>
  loss.properties[`${criticality}Critical`] === true && loss.properties[assurance] === true;

/** Asset Manager validation findings (§6.5.7.5, §6.5.7.9). */
export function assetFindings(asset: CoreNode, index: GraphIndex): AssetFinding[] {
  const findings: AssetFinding[] = [];
  const add = (kind: AssetFindingKind, severity: AssetFinding["severity"], message: string, loss?: CoreNode) =>
    findings.push({ kind, severity, asset, message, loss });
  const criticalities = criticalitiesOf(asset.properties);
  const assurances = assurancesOf(asset.properties);
  const losses = index.targets(asset.hid, "HAS_LOSS");

  if (isDerived(asset)) {
    const parent = assetParent(asset, index);
    if (!parent) add("PARENT", "ERROR", "Derived Asset has no parent Asset");
    else if (Object.entries(inheritedCriticality(parent)).some(([key, value]) => (asset.properties[key] ?? null) !== value && (value || asset.properties[key])))
      add("INHERITANCE", "WARNING", `Criticality differs from ${parent.hid}`);
  }
  if (criticalities.length === 0) add("NO_CRITICALITY", "WARNING", "No Criticality set");
  if (assurances.length === 0) add("NO_ASSURANCE", "WARNING", "No Assurance set");

  const regimes = index.targets(asset.hid, "HAS_REGIME");
  for (const criticality of criticalities)
    if (!regimes.some((regime) => regime.properties[`${criticality}Critical`] === true))
      add("NO_REGIME", "WARNING", `No Regime for ${criticality} Criticality`);
  if (index.targets(asset.hid, "HAS_GOAL").length === 0) add("NO_GOAL", "WARNING", "No Root Goal");

  for (const criticality of criticalities)
    for (const assurance of assurances)
      if (!losses.some((loss) => hasPair(loss, criticality, assurance)))
        add("LOSS_MISSING", "INFO", `No Loss for ${criticality}, ${assuranceLabel(assurance)}`);

  for (const loss of losses) {
    if (index.out(loss.hid, "HAS_ENVIRONMENT").length === 0) add("LOSS_ENVIRONMENT", "INFO", `${loss.hid} has no Environment`, loss);
    if (loss.properties.AttackTreeStatus === "INVALIDATED") add("LOSS_INVALIDATED", "WARNING", `${loss.hid} Attack Tree is invalidated`, loss);
    if (!criticalities.some((criticality) => assurances.some((assurance) => hasPair(loss, criticality, assurance))))
      add("LOSS_UNSUPPORTED", "WARNING", `${loss.hid} is not supported by the Asset's Criticality and Assurance`, loss);
  }
  return findings;
}
