// Canonical TypeScript contracts shared across API, Domain Engines, and UI Views.
// Derived strictly from SSTPA Tool SRS V7 and docs/CONTRACTS.md.

export type ModelDomain = "SYSML" | "KERML" | "NONE";
export type ModelLanguage = "SYSML" | "KERML";
export type UserRole = "USER" | "ADMIN" | "ROOT_ADMIN";
export type AccountStatus = "ACTIVE" | "SUSPENDED" | "DISENROLLED";
export type ImpactLevel = "NONE" | "LOW" | "MODERATE" | "HIGH";
export type TransitionKind = "FUNCTIONAL" | "COUNTERMEASURE_REQUIRED" | "BOTH";
export type LogicOperator = "AND" | "OR" | "SAND";
export type AttackLevel = "STRATEGY" | "TACTIC" | "PROCEDURE";
export type AttackEventKind = "hostile" | "stochastic";
export type TraceStatus = "CURRENT" | "SUPERSEDED" | "INVALIDATED";
export type AttackTreeStatus =
  | "NOT_BUILT"
  | "AUTO_GENERATED"
  | "ANALYST_REFINED"
  | "BASELINED"
  | "EXPORTED"
  | "INVALIDATED";

export type NodeLabel =
  | "Project"
  | "Sandbox"
  | "System"
  | "Environment"
  | "Connection"
  | "Interface"
  | "SystemFunction"
  | "Component"
  | "State"
  | "Purpose"
  | "UseCase"
  | "Constraint"
  | "Requirement"
  | "Validation"
  | "Verification"
  | "Perspective"
  | "FunctionalFlow"
  | "ControlStructure"
  | "Security"
  | "ControlAlgorithm"
  | "ProcessModel"
  | "ControlAction"
  | "Feedback"
  | "ControlledProcess"
  | "Asset"
  | "DerivedAsset"
  | "Regime"
  | "Hazard"
  | "Loss"
  | "Attack"
  | "Countermeasure"
  | "SecurityControl"
  | "GsnGoal"
  | "GsnStrategy"
  | "GsnContext"
  | "GsnAssumption"
  | "GsnJustification"
  | "GsnSolution"
  | "ControlsBaseline";

export type ToolID =
  | "sstpa.main"
  | "sstpa.navigator"
  | "sstpa.requirements"
  | "sstpa.reports"
  | "sstpa.reference"
  | "sstpa.state"
  | "sstpa.flow"
  | "sstpa.assets"
  | "sstpa.context"
  | "sstpa.trace"
  | "sstpa.loss"
  | "sstpa.goalkeeper"
  | "sstpa.usecase"
  | "sstpa.connection"
  | "sstpa.messagecenter"
  | "sstpa.admin"
  | "sstpa.attack"
  | "sstpa.controls";

export type ToolSlug =
  | "workspace"
  | "navigator"
  | "requirements"
  | "reports"
  | "reference"
  | "state"
  | "flow"
  | "assets"
  | "context"
  | "trace"
  | "loss"
  | "goalkeeper"
  | "usecase"
  | "connection"
  | "messagecenter"
  | "admin"
  | "attack"
  | "controls";

export interface CoreNode {
  uuid: string;
  hid: string;
  label: NodeLabel;
  typeName: string;
  soiHID: string;
  name: string;
  shortDescription: string | null;
  longDescription: string | null;
  owner: string;
  ownerEmail: string;
  creator: string;
  creatorEmail: string;
  created: string;
  lastTouch: string;
  versionId: string;
  properties: Record<string, unknown>;
}

export interface CoreRelationship {
  id: string;
  type: string;
  sourceId: string;
  sourceHID: string;
  sourceLabel: NodeLabel;
  targetId: string;
  targetHID: string;
  targetLabel: NodeLabel;
  properties: Record<string, unknown>;
}

export interface GraphPayload {
  soi?: CoreNode;
  nodes: CoreNode[];
  relationships: CoreRelationship[];
  totalNodes?: number;
}

export interface HierarchyPayload {
  project: CoreNode | null;
  systems: CoreNode[];
  sandboxes: CoreNode[];
  nodes: CoreNode[];
  relationships: CoreRelationship[];
}

export interface NodeDetailPayload {
  node: CoreNode;
  soiHID: string;
  incoming: CoreRelationship[];
  outgoing: CoreRelationship[];
}

export interface NodeContextPayload {
  node: CoreNode;
  soi: CoreNode | null;
  pathToRoot: CoreNode[];
  parents: CoreNode[];
}

export interface UserSession {
  uuid: string;
  userName: string;
  displayName: string;
  email: string;
  role: UserRole;
  isAdmin: boolean;
}

export interface UserAccount {
  uuid: string;
  userName: string;
  displayName: string;
  email: string;
  role: UserRole;
  isAdmin: boolean;
  status: AccountStatus;
  created: string;
  lastTouch: string;
  ownedCoreCount: number;
  unreadMessages: number;
  disenrolledAt?: string | null;
  disenrolledBy?: string | null;
}

export interface CapabilitiesPayload {
  apiVersion: string;
  schemaVersion: string;
  features: Record<string, boolean>;
}

export interface HealthPayload {
  status: "UP" | "DEGRADED" | "DOWN";
  storeDriver: string;
  neo4jVersion: string;
  schemaVersion: string;
  uptimeSeconds: number;
  nodeCounts: {
    core: number;
    reference: number;
    tool: number;
  };
  activeSessions: number;
  lastBackup: string;
}

export interface ProductPayload {
  name: string;
  version: string;
  build: string;
  releaseDate: string;
  license: string;
  dataCopyright: string;
  ownerEmail: string;
  thirdPartyComponents: Array<{
    name: string;
    version: string;
    source: string;
    license: string;
    notice?: string;
    coveredSourceUrl?: string;
  }>;
}

export interface CommitNodeCreate {
  tempId: string;
  label: NodeLabel;
  parentId?: string;
  parentRelType?: string;
  properties: Record<string, unknown>;
}

export interface CommitNodeUpdate {
  id: string;
  properties: Record<string, unknown>;
  newOwnerUserName?: string | null;
}

export interface CommitNodeDelete {
  id: string;
  confirmOrphans?: boolean;
}

export interface CommitRelCreate {
  sourceId: string;
  targetId: string;
  type: string;
  properties?: Record<string, unknown>;
}

export interface CommitRelUpdate {
  id: string;
  properties: Record<string, unknown>;
}

export interface CommitRequest {
  toolId: ToolID;
  soiHID: string;
  expectedVersion?: number | null;
  dryRun?: boolean;
  createNodes?: CommitNodeCreate[];
  updateNodes?: CommitNodeUpdate[];
  deleteNodes?: CommitNodeDelete[];
  createRelationships?: CommitRelCreate[];
  updateRelationships?: CommitRelUpdate[];
  deleteRelationships?: Array<{ id: string }>;
}

export interface CommitResponse {
  commitId: string;
  createdNodes: Array<{ tempId: string; hid: string; uuid: string; node: CoreNode }>;
  updatedNodes: CoreNode[];
  deletedNodeHIDs: string[];
  createdRelationships: CoreRelationship[];
  updatedRelationships: CoreRelationship[];
  deletedRelationshipIds: string[];
  derivedChanges: {
    requirementsCreated: number;
    requirementsOrphaned: number;
    entitiesRecomputed: number;
    lossesInvalidated: string[];
  };
  notifications: {
    messagesGenerated: number;
    recipients: string[];
  };
  warnings: string[];
}

export interface ValidationResult {
  valid: boolean;
  reason?: string;
  ruleId?: string;
}

export interface ModelDiagnostic {
  line: number;
  col: number;
  ruleId: string;
  severity: "ERROR" | "WARNING" | "INFO";
  message: string;
  excerpt?: string;
}

export interface ModelValidateResponse {
  valid: boolean;
  diagnostics: ModelDiagnostic[];
  diffSummary: {
    creates: number;
    updates: number;
    deletes: number;
    relCreates: number;
    relDeletes: number;
    items: string[];
  };
}

export interface TraceCell {
  entityHID: string;
  stateHID: string;
  relType: "HOLDS" | "TRANSPORTS" | "USES" | null;
  status: TraceStatus | null;
  relationshipId?: string;
  traceVersion?: number;
  traceDate?: string;
  traceNote?: string | null;
  acknowledgedInvalidation?: boolean;
}

export interface TraceMatrixPayload {
  asset: CoreNode;
  states: CoreNode[];
  entities: CoreNode[];
  cells: TraceCell[];
  status: "NEW_SESSION" | "PRIOR_TRACE_EXISTS" | "CONTAINS_INVALIDATIONS";
  readiness: {
    ready: number;
    partial: number;
    notTraced: number;
  };
}

export interface MetricDefinition {
  metricName: string;
  metricDirection: "MINIMIZE" | "MAXIMIZE";
  leafDefault: number;
  andFormula: "SUM" | "PRODUCT" | "MIN" | "MAX";
  orFormula: "SUM" | "PRODUCT" | "MIN" | "MAX";
  sandFormula: "SUM" | "PRODUCT" | "MIN" | "MAX";
  acceptanceThreshold?: number | null;
  thresholdDirection?: "ABOVE" | "BELOW" | null;
  description?: string;
}

export interface LossFinding {
  findingType: string;
  severity: "ERROR" | "WARNING" | "INFO";
  affectedHID: string;
  description: string;
  detectedAt: string;
}

export interface LossTypeColorChannel {
  font: string;
  box: string;
  line: string;
  border: string;
}

export interface LossToolViewState {
  schemaVersion: string;
  direction: "DOWN" | "RIGHT";
  viewport: { x: number; y: number; zoom: number };
  positions: Record<string, { x: number; y: number }>;
  collapsedNodeIds: string[];
  visibleNodeProps: string[];
  visibleMetricProps: string[];
  typeColors: Record<string, LossTypeColorChannel>;
}

export interface LossTreePayload {
  loss: CoreNode;
  asset: CoreNode | null;
  environment: CoreNode | null;
  rootGoal: CoreNode | null;
  nodes: CoreNode[];
  edges: CoreRelationship[];
  metricDefinitions: MetricDefinition[];
  analysisProfile: {
    mode: "SCALAR" | "SCENARIO";
    scenarioBudget: number;
    notes?: string;
  };
  view: LossToolViewState;
  findings: LossFinding[];
  capacity: {
    nodeCount: number;
    depth: number;
    width: number;
    warnTriggered: boolean;
    limitExceeded: boolean;
    message?: string;
  };
  pathCountExact: string;
  pathCountSaturated: boolean;
}

export interface LossPathRow {
  index: number;
  nodeHIDs: string[];
  nodeNames: string[];
  status: "RV" | "RV_ALLOWED" | "BLOCKED" | "DERIVED";
  leafHID: string;
  leafName: string;
  metrics: Record<string, number>;
  passFail: Record<string, boolean>;
  allowedRVReason?: string | null;
}

export interface LossPathsPayload {
  totalExact: string;
  rvCountExact: string;
  truncated: boolean;
  maxMaterialized: number;
  saturated: boolean;
  page: number;
  pageSize: number;
  paths: LossPathRow[];
}

export interface GsnGraphPayload {
  rootGoal: CoreNode;
  asset: CoreNode | null;
  loss: CoreNode | null;
  nodes: CoreNode[];
  edges: CoreRelationship[];
  evidence: CoreNode[];
  goalStructure: Record<string, unknown> | null;
  validation: {
    valid: boolean;
    findings: Array<{ severity: "ERROR" | "WARNING"; nodeHID?: string; message: string }>;
  };
}

export interface ControlsBaselineControl {
  controlId: string;
  controlName: string;
  family: string;
  sources: string[];
  selectedBy: Array<{
    basis: string;
    securityObjective: string;
    impactLevel: string;
    allocationSymbol: string;
  }>;
  selected: boolean;
  tailoredOut: boolean;
  tailorReason: string | null;
  mappedControlHID: string | null;
  requirementCount: number;
  status: "Implemented" | "Incomplete" | "Tailored" | "Error";
}

export interface ControlsBaselinePayload {
  baselineNode: CoreNode | null;
  lifecycleState: "DRAFT" | "REVIEWED" | "BASELINED" | "APPROVED";
  categorization: {
    confidentiality: ImpactLevel;
    integrity: ImpactLevel;
    availability: ImpactLevel;
    rationale: string;
  };
  overlays: { ids: string[]; rationale: string };
  survivability: {
    selectedCSA: Array<{
      csaId: string;
      csaName: string;
      applicability: string;
      implementation: string;
      relatedAssetHIDs: string[];
      relatedLossHIDs: string[];
      relatedControlHIDs: string[];
    }>;
    rationale: string;
  };
  resilience: {
    selectedApproaches: Array<{
      approachId: string;
      approachName: string;
      principleId: string;
      techniqueId: string;
      strategy: string;
      implementation: string;
      rationale: string;
    }>;
    rationale: string;
  };
  controls: ControlsBaselineControl[];
}

export interface ReferenceFrameworkSummary {
  name: string;
  version: string;
  domain: string;
  nodeCount: number;
  attribution: string;
  license: string;
}

export interface ReferenceNode {
  externalId: string;
  frameworkName: string;
  frameworkVersion: string;
  frameworkDomain: string;
  externalType: string;
  label: string;
  name: string;
  shortDescription: string;
  longDescription: string;
  sourceUri: string;
  isDeprecated: boolean;
  isRevoked: boolean;
  properties: Record<string, unknown>;
}

export interface MessageItem {
  messageId: string;
  subject: string;
  body: string;
  messageType: "DIRECT" | "CHANGE_NOTIFICATION" | "SYSTEM";
  sentAt: string;
  readAt?: string | null;
  deletedAt?: string | null;
  sender: string;
  senderEmail: string;
  recipient: string;
  recipientEmail: string;
  relatedNodeHIDs: string[];
  relatedRelationshipTypes: string[];
  commitId?: string | null;
  isRead: boolean;
  isDeleted: boolean;
  replyToId?: string | null;
}

export interface ToolManifest {
  toolId: ToolID;
  slug: ToolSlug;
  name: string;
  shortName: string;
  group: "Explore & Spec" | "Security Analysis" | "Assurance & Output" | "Stewardship";
  version: string;
  modelTextLanguages: ModelLanguage[];
  modelTextEditable: boolean;
  modelTextOnDemandDialog?: boolean;
  supportedNodeContexts: NodeLabel[];
  requiredBackendCapabilities: string[];
  adminOnly?: boolean;
  mutatesData: boolean;
  changesCurrentSoI: boolean;
  supportedExportFormats: string[];
  sysmlSummary: string;
}

export interface ToolLaunchContext {
  user: UserSession;
  soiHID: string;
  soiName: string;
  focusNodeHID?: string | null;
  focusNodeLabel?: NodeLabel | null;
  launchMode?: string;
  readOnly: boolean;
}

export interface SysMLNotationMeta {
  label: NodeLabel;
  displayName: string;
  hidPrefix: string;
  domain: ModelDomain;
  /** Exact SysML v2 / KerML 1.0 graphical stereotype header, e.g. "«part» #element" or "«feature : Attack»" */
  stereotype: string;
  /** Exact textual keyword, e.g. "part", "port", "action", "state", "composite feature" */
  textualKeyword: string;
  /** Semantic accent family token name (no hardcoded hex slop) */
  accentToken: string;
  /** Graphical shape kind in SysML v2 / KerML 1.0 / GSN v3 */
  shape:
    | "compartment"
    | "port"
    | "state"
    | "oval"
    | "package"
    | "gsn-goal"
    | "gsn-strategy"
    | "gsn-solution"
    | "gsn-context"
    | "gsn-ellipse";
}
