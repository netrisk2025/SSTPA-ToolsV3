import type { LogicOperator, LossTypeColorChannel, NodeLabel, SysMLNotationMeta } from "@/types/models";

/** Supplies the canonical notation for a label. Owned by the domain layer. */
export type NotationResolver = (label: NodeLabel) => SysMLNotationMeta;

/** Four user-editable channels: font, box fill, connector line, border. */
export type DiagramColors = Partial<LossTypeColorChannel>;

export type Tone = "neutral" | "accent" | "success" | "warning" | "error" | "info";

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Rect extends Point, Size {}

/** Outline an edge attaches to, in node-local coordinates. */
export interface AnchorOutline extends Rect {
  type: "rect" | "ellipse" | "parallelogram";
  /** Horizontal lean of a parallelogram's sides. */
  skew?: number;
}

export interface NodeBadge {
  label: string;
  tone?: Tone;
}

/** Interaction state shared by every node renderer. */
export interface NodePresentation {
  selected?: boolean;
  /** Search or validity emphasis without selection. */
  emphasized?: boolean;
  /** De-emphasised but still present, e.g. tailored out. */
  muted?: boolean;
}

/** One feature row: `^in 'name' : Type = value`. */
export interface SysMLFeatureRow {
  name: string;
  type?: string | null;
  value?: string | number | boolean | null;
  direction?: "in" | "out" | "inout";
  /** Renders the `^` inherited-member prefix. */
  inherited?: boolean;
  tone?: Tone;
}

export interface SysMLExternalRef {
  framework: string;
  externalId: string;
  sourceUri?: string | null;
}

/** Any other standard compartment (`ports`, `state actions`, `require constraints`…). */
export interface SysMLCompartment {
  title: string;
  rows: Array<string | SysMLFeatureRow>;
}

export interface SysMLNodeSpec {
  notation: SysMLNotationMeta;
  hid: string | null;
  name: string | null;
  /** Defaults to `notation.shape`. */
  shape?: "compartment" | "port" | "state" | "oval" | "package";
  /**
   * SysML v2 §8.2.3 border: usages rounded, definitions sharp-cornered,
   * `ref` usages dashed rounded, annotations dog-eared.
   */
  form?: "usage" | "definition" | "reference" | "annotation";
  /** Draws a port as the small boundary square with its label alongside. */
  portSquare?: boolean;
  portDirection?: "in" | "out" | "inout";
  /** Owner boundary the square sits on; its label extends inward, clear of edges. */
  portSide?: "left" | "right";
  attributes?: SysMLFeatureRow[];
  doc?: string | null;
  metrics?: SysMLFeatureRow[];
  externalRefs?: SysMLExternalRef[];
  compartments?: SysMLCompartment[];
  /** `StateSequence` ordinal. */
  ordinal?: number | null;
  badges?: NodeBadge[];
  /** Uncommitted node; shows "not yet committed". */
  staged?: boolean;
  /** Hidden descendants when the branch is rolled up. */
  foldedCount?: number;
  colors?: DiagramColors;
  minWidth?: number;
  maxWidth?: number;
}

export type GsnShape = "gsn-goal" | "gsn-strategy" | "gsn-solution" | "gsn-context" | "gsn-ellipse";

export interface GsnEvidenceItem {
  id: string;
  hid: string;
  stereotype: string;
  name?: string | null;
}

export interface GsnNodeSpec {
  notation: SysMLNotationMeta;
  /** Visible GSN identifier, e.g. `G1`. */
  gsnId: string;
  statement: string | null;
  /** Letter on ellipse symbols. */
  ellipseBadge?: "A" | "J";
  undeveloped?: boolean;
  evidence?: GsnEvidenceItem[];
  staged?: boolean;
  foldedCount?: number;
  colors?: DiagramColors;
  maxTextWidth?: number;
}

export interface ActorNodeSpec {
  name: string;
  /** Omit for a human actor (stick figure); otherwise a boxed `«type»`. */
  stereotype?: string;
}

export interface FrameNodeSpec extends Size {
  /** `«view»`, `package`… Omit for a plain system boundary. */
  stereotype?: string;
  name: string;
  variant?: "boundary" | "view" | "package";
}

/** Clause 8.2.3.17–18 control nodes. */
export type ControlNodeKind = "start" | "done" | "terminate" | "fork" | "join" | "decision" | "merge";

interface DiagramNodeBase extends Point, NodePresentation {
  id: string;
  /** Accessible name; defaults to HID and name. */
  ariaLabel?: string;
  /** `false` pins the node. */
  draggable?: boolean;
}

export type DiagramNode =
  | (DiagramNodeBase & { kind: "sysml"; spec: SysMLNodeSpec })
  | (DiagramNodeBase & { kind: "gsn"; spec: GsnNodeSpec })
  | (DiagramNodeBase & { kind: "actor"; spec: ActorNodeSpec })
  | (DiagramNodeBase & { kind: "frame"; spec: FrameNodeSpec })
  | (DiagramNodeBase & { kind: "control"; spec: { control: ControlNodeKind; vertical?: boolean } });

/** SysML v2.0 Clause 8.2.3 connectors plus the two GSN v3 connectors. */
export type DiagramEdgeKind =
  | "composition"
  | "reference"
  | "membership"
  | "specialization"
  | "subsetting"
  | "definition"
  | "reference-subsetting"
  | "redefinition"
  | "dependency"
  | "succession"
  | "transition"
  | "directed"
  | "flow"
  | "succession-flow"
  | "message"
  | "connection"
  | "binding"
  | "annotation"
  | "gsn-support"
  | "gsn-context";

export interface DiagramEdge {
  id: string;
  sourceId: string;
  targetId: string;
  kind: DiagramEdgeKind;
  /** Guillemet label, e.g. `«parents»`. */
  stereotype?: string;
  /** Plain label, e.g. `Trigger [Guard]`. */
  label?: string;
  operator?: LogicOperator;
  /** Zero-based SAND order. */
  sequence?: number | null;
  /** Absolute route including both ends. Dropped while an endpoint is dragged. */
  points?: Point[];
  color?: string;
  selected?: boolean;
  muted?: boolean;
  strokeWidth?: number;
  ariaLabel?: string;
}

export interface Viewport extends Point {
  zoom: number;
}

export type DiagramTarget =
  | { type: "node"; id: string }
  | { type: "edge"; id: string }
  | { type: "canvas" };

export interface DiagramContextMenuEvent {
  target: DiagramTarget;
  /** Viewport pixels, for menu placement. */
  clientX: number;
  clientY: number;
  /** Scene coordinates, for placing a new node. */
  scene: Point;
}

