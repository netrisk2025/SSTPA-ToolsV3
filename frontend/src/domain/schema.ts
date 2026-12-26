import type { CoreNode, NodeLabel, SysMLNotationMeta, LogicOperator } from "@/types/models";

type Meta = SysMLNotationMeta;
function notation(
  label: NodeLabel,
  hidPrefix: string,
  domain: Meta["domain"],
  keyword: string,
  stereotype: string,
  shape: Meta["shape"] = "compartment",
  displayName = label.replace(/([a-z])([A-Z])/g, "$1 $2"),
): Meta {
  return {
    label,
    hidPrefix,
    displayName,
    domain,
    textualKeyword: keyword,
    stereotype,
    shape,
    accentToken: "node-" + label.replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase(),
  };
}
function sys(
  label: NodeLabel,
  prefix: string,
  keyword: string,
  tag = "",
  shape?: Meta["shape"],
  name?: string,
) {
  return notation(label, prefix, "SYSML", keyword, "«" + keyword + "»" + (tag ? " #" + tag : ""), shape, name);
}
function k(label: NodeLabel, prefix: string, kind = "feature", shape?: Meta["shape"], name?: string) {
  return notation(
    label,
    prefix,
    "KERML",
    ["step", "flow"].includes(kind) ? kind : "composite feature",
    "«" + kind + " : " + label + "»",
    shape,
    name,
  );
}

export const NODE_SCHEMA: Record<NodeLabel, Meta> = {
  Project: sys("Project", "CAP", "package", "capability", "package", "Capability"),
  Sandbox: sys("Sandbox", "SB", "package", "sandbox", "package"),
  System: sys("System", "SYS", "part", "system"),
  Environment: sys("Environment", "ENV", "part", "environment"),
  Connection: sys("Connection", "CNN", "connection"),
  Interface: sys("Interface", "INT", "port", "", "port"),
  SystemFunction: sys("SystemFunction", "FUN", "action", "", undefined, "Function"),
  Component: sys("Component", "EL", "part", "element", undefined, "Element"),
  State: sys("State", "ST", "state", "", "state"),
  Purpose: sys("Purpose", "PUR", "concern", "purpose"),
  UseCase: sys("UseCase", "UC", "use case", "", "oval"),
  Constraint: sys("Constraint", "CST", "constraint"),
  Requirement: sys("Requirement", "REQ", "requirement"),
  Validation: sys("Validation", "VAL", "verification", "validation"),
  Verification: sys("Verification", "VER", "verification"),
  Perspective: notation("Perspective", "PRS", "NONE", "", "", "package", "Views"),
  FunctionalFlow: sys("FunctionalFlow", "FF", "view"),
  Security: notation("Security", "SEC", "KERML", "package", "«package»", "package"),
  ControlStructure: notation("ControlStructure", "CS", "KERML", "package", "«package»", "package"),
  ControlAlgorithm: k("ControlAlgorithm", "CAL", "behavior"),
  ProcessModel: k("ProcessModel", "PM", "struct"),
  ControlAction: k("ControlAction", "ACT", "step"),
  Feedback: k("Feedback", "FB", "flow"),
  ControlledProcess: k("ControlledProcess", "CP", "behavior"),
  Asset: k("Asset", "AST"),
  DerivedAsset: k("DerivedAsset", "DA"),
  Regime: k("Regime", "REG"),
  Hazard: k("Hazard", "HAZ"),
  Loss: k("Loss", "LOS"),
  Attack: k("Attack", "ATK"),
  Countermeasure: k("Countermeasure", "CM"),
  SecurityControl: k("SecurityControl", "CTRL", "feature", undefined, "Control"),
  GsnGoal: k("GsnGoal", "G", "feature", "gsn-goal", "Goal"),
  GsnStrategy: k("GsnStrategy", "SGY", "feature", "gsn-strategy", "Strategy"),
  GsnContext: k("GsnContext", "CX", "feature", "gsn-context", "Context"),
  GsnJustification: k("GsnJustification", "JUS", "feature", "gsn-ellipse", "Justification"),
  GsnAssumption: k("GsnAssumption", "ASM", "feature", "gsn-ellipse", "Assumption"),
  GsnSolution: k("GsnSolution", "SOL", "feature", "gsn-solution", "Solution"),
  ControlsBaseline: k("ControlsBaseline", "CBL"),
};

export const PRIMARY_SECTIONS = (
  [
    ["Environment", "ACTS_IN"],
    ["Connection", "HAS_CONNECTION"],
    ["Interface", "HAS_INTERFACE"],
    ["SystemFunction", "HAS_FUNCTION"],
    ["Component", "HAS_ELEMENT"],
    ["Purpose", "REALIZES"],
    ["State", "EXHIBITS"],
    ["Perspective", "HAS_PERSPECTIVE"],
    ["Asset", "HAS_ASSET"],
    ["Security", "HAS_SECURITY"],
  ] as const
).map(([label, relType]) => ({
  label,
  name: NODE_SCHEMA[label].displayName,
  relType,
  parentLabel: label === "Security" ? "Perspective" : "System",
}));

export interface RelationshipRule {
  type: string;
  sources: NodeLabel[];
  targets: (NodeLabel | "Reference")[];
  crossSoI: boolean;
  stereotype: string;
}
const entity: NodeLabel[] = ["Component", "Interface", "SystemFunction"];
const roles: NodeLabel[] = ["ControlAlgorithm", "ControlledProcess"];
const owning = "«owning membership»";
const connector = (name: string) => "«connector : " + name + "»";
function rel(
  type: string,
  source: NodeLabel | NodeLabel[],
  target: NodeLabel | "Reference" | (NodeLabel | "Reference")[],
  stereotype?: string,
  crossSoI = false,
): RelationshipRule {
  return {
    type,
    sources: Array.isArray(source) ? source : [source],
    targets: Array.isArray(target) ? target : [target],
    crossSoI,
    stereotype:
      stereotype ??
      connector(type.toLowerCase().replace(/(?:^|_)([a-z])/g, (_, letter: string) => letter.toUpperCase())),
  };
}
// Keep overloads separate. A Cartesian product of all endpoints would authorize invalid pairs.
export const REL_SCHEMA: RelationshipRule[] = [
  rel("HAS_SYSTEM", ["Project", "Sandbox"], "System", owning, true),
  ...PRIMARY_SECTIONS.map(({ relType, label }) =>
    rel(relType, label === "Security" ? "Perspective" : "System", label, owning),
  ),
  rel("PARENTS", "Component", "System", owning, true),
  rel("PARENTS", "Requirement", "Requirement", "«dependency» #parents", true),
  rel("HAS_HAZARD", ["Environment", "State"], "Hazard"),
  rel("VALID_IN", "State", "Environment"),
  rel("TRANSITIONS_TO", "State", "State", "«transition»"),
  ...["HOLDS", "TRANSPORTS", "USES"].map((t) => rel(t, [...entity, "State"], "Asset")),
  rel("PARTICIPATES_IN", "Interface", "Connection", "«end»", true),
  rel("CONNECTS", "Interface", "SystemFunction", "«binding»"),
  rel("FLOWS_TO_FUNCTION", "SystemFunction", "SystemFunction", "«succession flow»"),
  rel("FLOWS_TO_INTERFACE", "SystemFunction", "Interface", "«succession flow»"),
  rel("CONTAINS", "FunctionalFlow", [...entity, "Connection", "Asset"], "«expose»"),
  rel("ALLOCATED_TO", ["SystemFunction", "Interface"], "Component", "«allocation»"),
  rel("HAS_CONSTRAINT", "Purpose", "Constraint", owning),
  rel("HAS_USECASE", "Purpose", "UseCase", owning),
  rel("HAS_VALIDATION", "Purpose", "Validation", owning),
  rel("HAS_FUNCTIONAL_FLOW", "Purpose", "FunctionalFlow", owning),
  rel("HAS_CONTROL_STRUCTURE", ["Purpose", "Perspective"], "ControlStructure", owning),
  rel("INCLUDES", "UseCase", "SystemFunction", "«perform»"),
  rel("INVOLVES", "UseCase", "Interface", "«dependency» #involves"),
  rel("EXTENDS", "UseCase", "UseCase", "«specialization» #extend"),
  rel("INCLUDES_UC", "UseCase", "UseCase", "«include use case»"),
  rel("VERIFIED_BY", "Requirement", "Verification", "«verify»"),
  rel("HAS_REQUIREMENT", ["Project", "Purpose", "Connection", ...entity, "Constraint"], "Requirement", owning),
  rel("HAS_REQUIREMENT", ["Countermeasure", "SecurityControl"], "Requirement"),
  rel("HAS_CONTROL", "Security", "SecurityControl", owning),
  rel("HAS_COUNTERMEASURE", "Security", "Countermeasure", owning),
  rel("ENFORCES", "SecurityControl", "Constraint"),
  rel("MITIGATES", "SecurityControl", "Hazard"),
  rel("SATISFIES", "Countermeasure", "SecurityControl"),
  ...(["SystemFunction", "Interface", "Component", "State", "Feedback"] as const).map((t) =>
    rel("APPLIES_TO_" + NODE_SCHEMA[t].displayName.toUpperCase(), "Countermeasure", t, connector("AppliesTo")),
  ),
  rel("BLOCKS", "Countermeasure", "Attack"),
  rel("VIOLATES", "Hazard", "Constraint"),
  rel("THREATENS", "Hazard", "Asset"),
  rel("USES_ATTACK", "Hazard", "Attack"),
  rel("SUBORDINATE_TO", "Attack", "Attack"),
  rel("EXPLOITS", "Attack", entity),
  rel("DEFEATS", "Attack", "Countermeasure"),
  rel("TARGETS_LOSS", "Attack", "Loss"),
  rel("HAS_REGIME", "Asset", "Regime"),
  rel("HAS_LOSS", "Asset", "Loss"),
  rel("HAS_GOAL", "Asset", "GsnGoal"),
  rel("HAS_ENVIRONMENT", "Loss", "Environment", connector("LossEnvironment")),
  rel("DERIVES", "Asset", ["Asset", "DerivedAsset"]),
  rel("DERIVED_FROM", "DerivedAsset", ["Asset", "Countermeasure"], connector("Derives")),
  rel("AT_RELATES_TO", "Loss", "Environment", connector("AtAnd")),
  rel("AT_RELATES_TO", "Loss", "State", connector("AtOr")),
  rel("AT_RELATES_TO", "State", entity, connector("AtOr")),
  rel("AT_RELATES_TO", entity, "Attack", connector("AtOr")),
  rel("AT_RELATES_TO", "Attack", "Attack", connector("AtOr")),
  rel("AT_RELATES_TO", "Attack", "Countermeasure", connector("AtAnd")),
  rel("AT_RELATES_TO", "Countermeasure", "Attack", connector("AtOr")),
  rel("AT_RELATES_TO", "Countermeasure", "Asset", connector("AtAnd")),
  ...(["ControlAlgorithm", "ControlledProcess", "ControlAction", "ProcessModel", "Feedback"] as const).map(
    (t) =>
      rel(
        "HAS_" + NODE_SCHEMA[t].displayName.toUpperCase().replaceAll(" ", "_"),
        "ControlStructure",
        t,
        owning,
      ),
  ),
  rel("IMPLEMENTS", "Interface", roles),
  rel("IMPLEMENTS", "SystemFunction", [...roles, "ProcessModel"]),
  rel("GENERATES", "ControlAlgorithm", "ControlAction"),
  rel("COMMANDS", "ControlAction", "ControlledProcess"),
  rel("CAUSES", "ControlAction", "Hazard"),
  rel("PRODUCES", "ControlledProcess", "Feedback"),
  rel("INFORMS", "Feedback", "ProcessModel"),
  rel("TUNES", "ProcessModel", "ControlAlgorithm"),
  rel("SUPPORTED_BY", "GsnGoal", ["GsnGoal", "GsnStrategy", "GsnSolution"]),
  rel("SUPPORTED_BY", "GsnStrategy", "GsnGoal"),
  rel("IN_CONTEXT_OF", ["GsnGoal", "GsnStrategy"], ["GsnContext", "GsnAssumption", "GsnJustification"]),
  rel("HAS_ENVIRONMENT", "GsnContext", "Environment", connector("HasEnvironment")),
  ...(["Validation", "Verification", "Loss"] as const).map((t) =>
    rel("HAS_" + t.toUpperCase(), "GsnSolution", t, connector("SolutionEvidence")),
  ),
  rel(
    "REFERENCES",
    ["SecurityControl", "Component", "System", "Hazard", "Attack", "Countermeasure"],
    "Reference",
    "#externalref",
  ),
  rel("HAS_CONTROLS_BASELINE", "System", "ControlsBaseline"),
  rel("IMPLEMENTS_BY", "ControlsBaseline", "SecurityControl"),
];
export function relationshipRule(
  type: string,
  source: NodeLabel,
  target: NodeLabel | "Reference",
  crossSoI = false,
) {
  return REL_SCHEMA.find(
    (r) =>
      r.type === type && r.sources.includes(source) && r.targets.includes(target) && (!crossSoI || r.crossSoI),
  );
}
export function relationshipStereotype(rule: RelationshipRule, gate?: LogicOperator) {
  return rule.type === "AT_RELATES_TO" && gate && !rule.targets.includes("Environment")
    ? connector({ AND: "AtAnd", OR: "AtOr", SAND: "AtSand" }[gate])
    : rule.stereotype;
}

export interface PropertyField {
  key: string;
  label: string;
  type: "text" | "integer" | "boolean" | "enum" | "json";
  editable: boolean;
  options?: string[];
  condition?: "untraced" | "leaf" | "primary";
  min?: number;
}
export interface PropertyGroup {
  name: string;
  fields: PropertyField[];
}
function field(key: string, type: PropertyField["type"] = "text", options?: string[]): PropertyField {
  return {
    key,
    label: key.replaceAll("_", " ").replace(/([a-z])([A-Z])/g, "$1 $2"),
    type,
    options,
    editable: true,
  };
}
const group = (name: string, ...fields: (string | PropertyField)[]): PropertyGroup => ({
  name,
  fields: fields.map((f) => (typeof f === "string" ? field(f) : f)),
});
const fixed = (...keys: string[]) => keys.map((key) => ({ ...field(key), editable: false }));
const choice = (key: string, ...options: string[]) => field(key, "enum", options);
const common = [
  group(
    "ID",
    "Name",
    ...fixed(
      "HID",
      "uuid",
      "TypeName",
      "Owner",
      "OwnerEmail",
      "Creator",
      "CreatorEmail",
      "Created",
      "LastTouch",
      "VersionID",
    ),
  ),
  group("Description", ...fixed("ShortDescription", "LongDescription")),
];
const criticality = group(
  "Criticality",
  ...["Safety", "Mission", "Flight", "Security"].flatMap((p) => [
    field(p + "Critical", "boolean"),
    field(p + "Level", "integer"),
    field(p + "Description"),
  ]),
);
const assurance = group(
  "Assurances",
  ...[
    "Confidentiality",
    "Availability",
    "Authenticity",
    "NonRepudiation",
    "Certifiable",
    "Privacy",
    "Trustworthy",
  ].map((p) => field(p, "boolean")),
);
const inherited = [criticality, assurance].map((g) => ({
  ...g,
  fields: g.fields.map((f) => ({ ...f, condition: "untraced" as const })),
}));
const mission = group("Mission", "MissionAction", "MissionMeans", "MissionContribution");
const method = choice("VMethod", "Inspection", "Demonstration", "Analysis", "Test", "Similarity");
const priority = field("Priority", "integer");
const metrics = group("Attack Tree Metrics", { ...field("MetricsJSON", "json"), condition: "leaf" });
const specific: Partial<Record<NodeLabel, PropertyGroup[]>> = {
  Project: [mission],
  System: [mission],
  Environment: [group("Context", "Context")],
  Connection: [
    group(
      "Properties",
      "Connection_Description",
      "ConnectionType",
      field("OSILayer", "integer"),
      "Protocol",
      choice("Directionality", "Unidirectional", "Bidirectional", "Multicast"),
      "TimingClass",
      "SecurityClass",
      "PayloadDescription",
    ),
    ...inherited.map((g) => ({ ...g, fields: g.fields.map((f) => ({ ...f, editable: false })) })),
  ],
  Interface: inherited,
  SystemFunction: inherited,
  Component: [
    ...inherited,
    group(
      "Reference Characterization",
      "ReferenceApplicabilityStatement",
      "ReferenceExposureDescription",
      "ReferenceAssumption",
    ),
    group("Threat / Property Context", "ThreatSurface", "TechnologyType", "DeploymentContext"),
  ],
  State: [group("Analysis", { ...field("StateSequence", "integer"), min: 0 }, priority, "ResidualRiskNote")],
  Asset: [
    group(
      "Type",
      choice("AssetType", "Organic", "Horizontal", "Derived"),
      "AssetParent",
      field("IsPrimary", "boolean"),
    ),
    { ...criticality, fields: criticality.fields.map((f) => ({ ...f, condition: "primary" })) },
    assurance,
    metrics,
  ],
  DerivedAsset: [metrics],
  Constraint: [group("Constraint", "CStatement")],
  Requirement: [
    group("Requirement", "RStatement", method, "VStatement", ...fixed("Baseline", "Orphan", "Barren")),
  ],
  Validation: [group("Validation", "VStatement", method)],
  Verification: [
    group("Verification", "Procedure", choice("VStatus", "NOT_RUN", "PASSED", "FAILED", "WAIVED")),
  ],
  SecurityControl: [
    group(
      "Control",
      "ControlID",
      "ControlName",
      "ControlStatement",
      "SatisfactionStatement",
      "EvidenceOfImplementation",
      ...fixed("ReferenceFramework", "ReferenceID", "ReferenceURL"),
    ),
  ],
  Countermeasure: [group("Legacy metrics", ...fixed("MetricsJSON"))],
  Loss: [
    criticality,
    assurance,
    group(
      "Attack Tree",
      choice(
        "AttackTreeStatus",
        "NOT_BUILT",
        "AUTO_GENERATED",
        "ANALYST_REFINED",
        "BASELINED",
        "EXPORTED",
        "INVALIDATED",
      ),
      field("MetricDefinitionsJSON", "json"),
      field("AnalysisProfileJSON", "json"),
      ...fixed("TreeIsValid", "TreeHasRVs", "PathCount", "LastTreeBuild", "AttackTreeVersion"),
    ),
  ],
  Attack: [
    group(
      "Classification",
      choice("AttackLevel", "STRATEGY", "TACTIC", "PROCEDURE"),
      choice("AttackEventKind", "hostile", "stochastic"),
      field("IsRVCandidate", "boolean"),
    ),
    group("Reference", "ReferenceFramework", "ReferenceID", "ReferenceURL"),
    metrics,
  ],
  Regime: [
    criticality,
    group("Contact Info", "AuthorityName", "AuthorityTitle", "AuthorityOrg", "AuthorityEmail", "SupInfo"),
    group("Authoritative Documentation", "DomainGuidance"),
  ],
  UseCase: [
    group(
      "Use Case Definition",
      "UCStatement",
      "Precondition",
      "Postcondition",
      "NormalFlow",
      "AlternateFlows",
      "ExceptionFlows",
      field("ActorList", "json"),
      priority,
      "Rationale",
      ...fixed("IsComplete", "ValidationStatus"),
    ),
  ],
  ControlsBaseline: [
    group(
      "Categorization",
      ...["ConfidentialityImpact", "IntegrityImpact", "AvailabilityImpact"].map((k) =>
        choice(k, "NONE", "LOW", "MODERATE", "HIGH"),
      ),
      "CategorizationRationale",
    ),
    group("Overlays", field("OverlayIDs", "json"), "OverlayRationale"),
    group("Survivability", field("SelectedCSA", "json"), "SurvivabilityRationale"),
    group(
      "Resilience",
      field("SelectedPrinciples", "json"),
      field("SelectedTechniques", "json"),
      field("SelectedApproaches", "json"),
      "ResilienceRationale",
    ),
    group(
      "Controls",
      choice("Status", "DRAFT", "REVIEWED", "BASELINED", "APPROVED"),
      ...fixed("ControlsBaselineJSON"),
    ),
  ],
};
export const NODE_PROPERTY_GROUPS = Object.fromEntries(
  Object.values(NODE_SCHEMA).map(({ label, displayName }) => [
    label,
    [
      ...common,
      ...(label.startsWith("Gsn")
        ? [group("GSN Info", ...fixed(displayName + "ID"), displayName + "Statement")]
        : (specific[label] ?? [])),
    ],
  ]),
) as Record<NodeLabel, PropertyGroup[]>;

export function nodePropertyFields(
  node: CoreNode,
  context: { traced?: boolean; semanticLeaf?: boolean; controlsTool?: boolean; readOnly?: boolean } = {},
  delta: Record<string, unknown> = {},
) {
  const commonValues: Record<string, unknown> = {
    Name: node.name,
    HID: node.hid,
    uuid: node.uuid,
    TypeName: node.typeName,
    Owner: node.owner,
    OwnerEmail: node.ownerEmail,
    Creator: node.creator,
    CreatorEmail: node.creatorEmail,
    Created: node.created,
    LastTouch: node.lastTouch,
    VersionID: node.versionId,
    ShortDescription: node.shortDescription,
    LongDescription: node.longDescription,
  };
  const values = { ...node.properties, ...commonValues, ...delta };
  const policy = {
    untraced: context.traced === false,
    leaf: context.semanticLeaf === true,
    primary: values.AssetType !== "Derived" && values.IsPrimary !== false,
  };
  return NODE_PROPERTY_GROUPS[node.label].flatMap((g) =>
    g.fields.map((f) => {
      const section =
        g.name === "ID"
          ? ("id" as const)
          : g.name === "Description"
            ? ("description" as const)
            : ("type" as const);
      const editable =
        f.editable &&
        !context.readOnly &&
        (!f.condition || policy[f.condition]) &&
        (node.label !== "ControlsBaseline" || context.controlsTool === true);
      return {
        ...f,
        section,
        group: g.name,
        kind: f.type,
        editable,
        value: values[f.key] ?? null,
        staged: Object.hasOwn(delta, f.key),
      };
    }),
  );
}
