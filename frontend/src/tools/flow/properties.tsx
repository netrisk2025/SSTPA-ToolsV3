import { Input, Select } from "@/components/ui/Primitives";
import type { CoreRelationship } from "@/types/models";
import type { LegendItem } from "../navigator/toolkit";

/** Properties shared by FLOWS_TO_*, CONNECTS and PARTICIPATES_IN. */
export interface FlowProperties {
  RelationshipNature: string;
  PhysicalType: string;
  LogicalLayer: string;
  Protocol: string;
  FlowDirectionality: string;
  TimingClass: string;
  SecurityClass: string;
}
export const DEFAULT_FLOW: FlowProperties = {
  RelationshipNature: "LOGICAL",
  PhysicalType: "",
  LogicalLayer: "N/A",
  Protocol: "",
  FlowDirectionality: "Unidirectional",
  TimingClass: "",
  SecurityClass: "",
};

const choices = (...values: string[]) => values.map((value) => ({ value, label: value }));
const NATURES = choices("PHYSICAL", "LOGICAL", "BOTH");
export const DIRECTIONALITY = choices("Unidirectional", "Bidirectional", "Multicast");
// Spelled as the backend enumerates them.
const LAYERS = choices(
  "N/A",
  "Layer 1: Physical",
  "Layer2: Data Link",
  "Layer 3: Network",
  "Layer 4: Transport",
  "Layer 5 Session",
  "Layer 6: Presentation",
  "Layer 7: Application",
);

export const flowProperties = (rel: CoreRelationship): FlowProperties =>
  Object.fromEntries(
    Object.entries(DEFAULT_FLOW).map(([key, fallback]) => [key, String(rel.properties[key] ?? fallback)]),
  ) as unknown as FlowProperties;

/** Unset text is stored as null; enumerations always hold a value. */
export const storedFlow = (value: Partial<FlowProperties>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(value).map(([key, text]) => [key, text || null]));

const NATURE_STYLE: Record<string, { color: string; strokeWidth: number }> = {
  PHYSICAL: { color: "var(--sysml-structure)", strokeWidth: 2.25 },
  LOGICAL: { color: "var(--sysml-behavior)", strokeWidth: 1.25 },
  BOTH: { color: "var(--diagram-edge)", strokeWidth: 2.25 },
};
export const natureStyle = (rel: CoreRelationship) => NATURE_STYLE[flowProperties(rel).RelationshipNature] ?? NATURE_STYLE.LOGICAL;
export const NATURE_LEGEND: LegendItem[] = Object.entries(NATURE_STYLE).map(([label, { color, strokeWidth }]) => ({
  label,
  color,
  width: strokeWidth,
  line: "solid",
}));

/** Characterisation shown on the connector, e.g. `S-band radio / CCSDS Space Packet`. */
export function flowLabel(rel: CoreRelationship) {
  const { RelationshipNature, PhysicalType, LogicalLayer, Protocol } = flowProperties(rel);
  return [
    RelationshipNature !== "LOGICAL" && PhysicalType,
    RelationshipNature !== "PHYSICAL" && LogicalLayer !== "N/A" && LogicalLayer,
    Protocol,
  ]
    .filter(Boolean)
    .join(" / ");
}

export function FlowFields({
  value,
  disabled,
  onChange,
}: {
  value: FlowProperties;
  disabled?: boolean;
  onChange: (change: Partial<FlowProperties>) => void;
}) {
  const text = (key: "PhysicalType" | "Protocol" | "TimingClass" | "SecurityClass") => (
    <Input label={key} value={value[key]} disabled={disabled} onChange={(event) => onChange({ [key]: event.target.value })} />
  );
  const choice = (key: "RelationshipNature" | "LogicalLayer" | "FlowDirectionality", options: typeof NATURES) => (
    <Select label={key} options={options} value={value[key]} disabled={disabled} onChange={(event) => onChange({ [key]: event.target.value })} />
  );
  return (
    <>
      {choice("RelationshipNature", NATURES)}
      {value.RelationshipNature !== "LOGICAL" && text("PhysicalType")}
      {value.RelationshipNature !== "PHYSICAL" && choice("LogicalLayer", LAYERS)}
      {text("Protocol")}
      {choice("FlowDirectionality", DIRECTIONALITY)}
      {text("TimingClass")}
      {text("SecurityClass")}
    </>
  );
}
