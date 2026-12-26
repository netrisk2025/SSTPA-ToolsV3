# Authoritative SysML v2.0 & KerML 1.0 Engineering Reference for SSTPA Tools

**Primary Normative Sources Verified:**
1. **OMG SysML v2.0 Part 1: Language Specification** (`formal/2026-03-02`, March 2026; `SysML_Vault/raw/SysML 20.pdf` — Clauses 7.2–7.27, Tables 1–26, Clause 8.2.2 Textual Notation, Clause 8.2.3 Graphical Notation, §9.2.20).
2. **OMG KerML 1.0 Beta 1 Specification** (`ptc/2023-06-01`, June 2023; `SysML_Vault/raw/KerML 10 Beta1.pdf` — Clause 8.2 Concrete Syntax).
3. **SSTPA Tool SRS V7** (`SSTPA Tools/SSTPA Tool SRS V7.md` — §§1.1, 3.3, 3.4, 3.7, 5.6.6.12, 6.4.2, and all §6.5 Add-on Tool & Model Text Panel specifications including amendments §§6.5.10.22, 6.5.11.27, 6.5.12.10).

> **CRITICAL ERRATA CAUGHT IN `SysML_Vault/wiki/` (Do NOT follow wiki typos; follow the OMG PDFs below):**
> - **Operators**: Wiki `feature-refinement.md` / `kerml-ingest-analysis.md` wrongly wrote `:>>` for subsetting and `:>>>` for redefinition. Per **KerML 1.0 §8.2.2.7 (p. 78)** & **SysML 2.0 Table 4**, normative symbols are: `:` (`typed by`), `:>` (`specializes` / `subsets`), `::>` (`references` / reference subsetting), `:>>` (`redefines`), `~` (`conjugates`). There is NO `:>>>` operator.
> - **Port conjugation**: Normative SysML 2.0 is `port fuelOut : ~FuelPort;` (conjugation on the type), NOT `~port`.
> - **User-defined keywords & Metadata**: Normative SysML 2.0 §7.27.3–7.27.4 uses `metadata def <shortName> Name :> Metaobjects::SemanticMetadata { :>> baseType = ... meta SysML::Usage; }` and prefix `#shortName` or inline `@MetadataDef { ... }`, NOT `keyword ...` or `about x metaclass ...`.

---

## 1. SSTPA SysML v2 / KerML 1.0 Profile Library (`'SSTPA Profile'`)

Per **SRS §3.7.3** and **§5.6.6.12**, SSTPA Tools ships a read-only, versioned KerML 1.0 standard library package named `'SSTPA Profile'` (served via `GET /api/model/profile`, bound to schema `VersionID`). Exported models must parse in any conformant SysML 2.0 / KerML 1.0 tool given this library alone.

### 1.1 Package Hierarchy & Namespaces
```
standard library package 'SSTPA Profile'
├── package 'SSTPA Domain'        // KerML classifiers, datatypes, enumerations, STPA roles
├── package 'SSTPA Associations'  // KerML binary/n-ary assoc definitions for all KERML-domain edges
└── package 'SSTPA Metadata'      // SysML 2.0 SemanticMetadata defs declaring user-defined #keywords
```

### 1.2 `'SSTPA Domain'` Classifiers, Enumerations & Features (SRS §§3.3.3, 3.3.10, 3.7.3, 3.7.5)
- **Enumerations (KerML `datatype` / SysML `enum def`)**:
  - `AssetTypeKind`: `Organic`, `Horizontal`, `Derived` (Note: §6.5.7.6 also uses `PRIMARY` / `DERIVED` in UI)
  - `AttackLevelKind`: `STRATEGY`, `TACTIC`, `PROCEDURE`
  - `AttackEventKind`: `hostile`, `stochastic` (§6.5.10.22 amendment; default `hostile`)
  - `AttackTreeStatusKind`: `NOT_BUILT`, `AUTO_GENERATED`, `ANALYST_REFINED`, `BASELINED`, `EXPORTED`, `INVALIDATED`
  - `TraceStatusKind`: `CURRENT`, `SUPERSEDED`, `INVALIDATED`
  - `LogicOperatorKind`: `AND`, `OR`, `SAND`
  - `MetricDirectionKind`: `MINIMIZE`, `MAXIMIZE`
  - `MetricFormulaKind`: `SUM`, `PRODUCT`, `MIN`, `MAX`
  - `ThresholdDirectionKind`: `ABOVE`, `BELOW`
  - `DirectionalityKind`: `Unidirectional`, `Bidirectional`, `Multicast`
  - `RelationshipNatureKind`: `PHYSICAL`, `LOGICAL`, `BOTH`
  - `LogicalLayerKind`: `N/A`, `Layer 1: Physical`, `Layer2: Data Link`, `Layer 3: Network`, `Layer 4: Transport`, `Layer 5 Session`, `Layer 6: Presentation`, `Layer 7: Application`
  - `TransitionKind`: `FUNCTIONAL`, `COUNTERMEASURE_REQUIRED`, `BOTH`
  - `VMethodKind`: `Inspection`, `Demonstration`, `Analysis`, `Test`, `Similarity`
  - `VStatusKind`: `NOT_RUN`, `PASSED`, `FAILED`, `WAIVED`
  - `ActorTypeKind`: `Human`, `System`, `ExternalSystem`, `Device`, `Organization`
  - `UseCaseValidationStatusKind`: `NotValidated`, `Valid`, `Invalid`, `Warning`
  - `ImpactLevelKind`: `NONE`, `LOW`, `MODERATE`, `HIGH` (§6.5.17.3.1)
- **Reusable Mixin Classifiers (KerML `abstract struct` / `class`)**:
  - `CriticalityBearing`: `safetyCritical : Boolean`, `safetyLevel : Integer`, `safetyDescription : String`, `missionCritical : Boolean`, `missionLevel : Integer`, `missionDescription : String`, `flightCritical : Boolean`, `flightLevel : Integer`, `flightDescription : String`, `securityCritical : Boolean`, `securityLevel : Integer`, `securityDescription : String`.
  - `AssuranceBearing`: `confidentiality : Boolean`, `availability : Boolean`, `authenticity : Boolean`, `nonRepudiation : Boolean`, `certifiable : Boolean`, `privacy : Boolean`, `trustworthy : Boolean`.
  - `MetricDefinition` (`datatype` / `struct`, materialized from `MetricDefinitionsJSON` per §3.3.10.24.1 & §3.7.7 D-15): `metricName : String`, `metricDirection : MetricDirectionKind`, `leafDefault : Real`, `andFormula : MetricFormulaKind`, `orFormula : MetricFormulaKind`, `sandFormula : MetricFormulaKind`, `acceptanceThreshold : Real[0..1]`, `thresholdDirection : ThresholdDirectionKind[0..1]`, `description : String[0..1]`.
  - `MetricValue` (`datatype`, materialized from `MetricsJSON`): `metricName : String`, `value : Real`.
- **KERML-Domain Node Classifiers** (all instances emitted as composite `feature`s typed by these):
  - **Security Analysis (`struct` / `class`)**:
    - `Asset :> CriticalityBearing, AssuranceBearing` (`assetType : AssetTypeKind`, `assetParent : Asset[0..1]`, `metrics : MetricValue[*]`)
    - `DerivedAsset :> Asset` (`metrics : MetricValue[*]`)
    - `Regime :> CriticalityBearing` (`authorityName`, `authorityTitle`, `authorityOrg`, `authorityEmail`, `supInfo`, `domainGuidance` : `String`)
    - `Hazard` (docs + reference metadata)
    - `Loss :> CriticalityBearing, AssuranceBearing` (invariant: exactly 1 true Criticality & 1 true Assurance; `attackTreeFormat`, `attackTreeVersion`, `attackTreeStatus`, `treeIsValid`, `treeHasRVs`, `pathCount`, `metricDefinitions : MetricDefinition[*]`; NOTE: `AttackTreeJSON`, `AnalysisProfileJSON` are excluded from G2M)
    - `Attack` (`attackLevel : AttackLevelKind`, `attackEventKind : AttackEventKind`, `isRVCandidate : Boolean`, `referenceFramework`, `referenceID`, `referenceURL`, `metrics : MetricValue[*]`)
    - `Countermeasure` (`metrics : MetricValue[*]`)
    - `SecurityControl` (`controlStatement`, `satisfactionStatement`, `referenceFramework`, `referenceID`, `referenceURL`, `evidenceOfImplementation`)
    - `ControlsBaseline` (§6.5.17.2 / §6.5.17.14: `confidentialityImpact`, `integrityImpact`, `availabilityImpact` : `ImpactLevelKind`, `categorizationRationale`, etc.)
  - **STPA Control Loop** (SRS §3.7.3 & §3.7.5 Table 2):
    - `ControlAlgorithm` — KerML **`behavior`**
    - `ControlledProcess` — KerML **`behavior`**
    - `ControlAction` — KerML **`step`** (usage is a `step` typed by `ControlAction` or `behavior`)
    - `ProcessModel` — KerML **`struct`**
    - `Feedback` — KerML **`flow`** feature (or `interaction` / item flow feature)
  - **GSN Assurance Case (`struct` / `class`)**:
    - `GsnGoal` (`goalID : Integer`, `goalStatement : String`)
    - `GsnStrategy` (`strategyID : Integer`, `strategyStatement : String`)
    - `GsnContext` (`contextID : Integer`, `contextStatement : String`)
    - `GsnAssumption` (`assumptionID : Integer`, `assumptionStatement : String`)
    - `GsnJustification` (`justificationID : Integer`, `justificationStatement : String`)
    - `GsnSolution` (`solutionID : Integer`, `solutionStatement : String`)

### 1.3 `'SSTPA Associations'` (KerML `assoc` definitions — SRS §§3.7.3, 3.7.6 Table 2)
Every KERML-domain Neo4j relationship maps to a KerML `connector` typed by one of these `assoc` classifiers; relationship properties are declared as features on the `assoc`:
- **Asset Trace** (abstract super `AssetTraceAssoc` with features `traceState : SysML::StateUsage`, `traceStateHID : String`, `traceDate : String`, `traceVersion : Integer`, `traceStatus : TraceStatusKind`, `traceSessionID : String`, `traceNote : String[0..1]`, `acknowledgedInvalidation : Boolean`):
  - `Holds :> AssetTraceAssoc`, `Transports :> AssetTraceAssoc`, `Uses :> AssetTraceAssoc`
- **Context / Asset / Loss Scoping**:
  - `ValidIn` (`State` → `Environment`), `HasLoss` (`Asset` → `Loss`), `HasGoal` (`Asset` → `GsnGoal`), `HasRegime` (`Asset` → `Regime`), `Derives` (`Asset` → `DerivedAsset`/`Asset`; also `DERIVED_FROM`), `LossEnvironment` (`Loss` → `Environment`), `HasHazard` (`Environment|State` → `Hazard`)
- **Threat / Attack / Security**:
  - `Threatens` (`Hazard` → `Asset`), `Violates` (`Hazard` → `Constraint`), `UsesAttack` (`Hazard` → `Attack`)
  - `Exploits` (`Attack` → `Component|Interface|SystemFunction`), `Defeats` (`Attack` → `Countermeasure`), `Blocks` (`Countermeasure` → `Attack`), `SubordinateTo` (`Attack` → `Attack`), `TargetsLoss` (`Attack` → `Loss`)
  - `Enforces` (`SecurityControl` → `Constraint`), `Mitigates` (`SecurityControl` → `Hazard`), `Satisfies` (`Countermeasure` → `SecurityControl`)
  - `AppliesTo` (`Countermeasure` → `SystemFunction|Interface|Component|State|Feedback`)
  - `HasRequirement` (`Countermeasure|SecurityControl` → SysML `RequirementUsage`)
- **Attack Tree Refinement** (abstract super `AtRefinement` with features `loss : Loss`, `lossHID : String`, `tailoredOut : Boolean = false`, `tailorReason : String[0..1]`, `completeBlock : Boolean = false`, `completeBlockReason : String[0..1]`, `allowedRV : Boolean = false`, `allowedRVReason : String[0..1]`):
  - `AtAnd :> AtRefinement`, `AtOr :> AtRefinement`, `AtSand :> AtRefinement` (with `sandSequence : Integer`; sibling ordering ALSO emitted as KerML `succession first ... then ...`)
- **GSN Assurance Case**:
  - `SupportedBy` (`GsnGoal|GsnStrategy` → `GsnGoal|GsnStrategy|GsnSolution`)
  - `InContextOf` (`GsnGoal|GsnStrategy` → `GsnContext|GsnJustification|GsnAssumption`)
  - `SolutionEvidence` (`GsnSolution` → `Validation|Verification|Loss`)
  - `ContextEnvironment` (`GsnContext` → `Environment`)
- **STPA Control Loop**:
  - `Generates` (`ControlAlgorithm` → `ControlAction`), `Commands` (`ControlAction` → `ControlledProcess`), `Causes` (`ControlAction` → `Hazard`), `Produces` (`ControlledProcess` → `Feedback`), `Informs` (`Feedback` → `ProcessModel`), `Tunes` (`ProcessModel` → `ControlAlgorithm`), `Implements` (`SystemFunction|Interface` → `ControlAlgorithm|ControlledProcess|ProcessModel`).

### 1.4 `'SSTPA Metadata'` — All 12 User-Defined Keywords (SRS §3.7.3)
All specialize `Metaobjects::SemanticMetadata` (SysML 2.0 §7.27.3–7.27.4) with lowercase short names so `#keyword` is valid prefix metadata:

| Keyword | Metadata Def | Target Construct(s) | Attributes |
|---|---|---|---|
| `#sstpa` | `metadata def <sstpa> SstpaRoot` | Root `package` (every emitted root) | `attribute schemaVersion : String;` |
| `#capability` | `metadata def <capability> CapabilityMeta` | `package` (`(:Project)`) | `missionAction : String; missionMeans : String; missionContribution : String;` |
| `#sandbox` | `metadata def <sandbox> SandboxMeta` | `package` (`(:Sandbox)`) | — |
| `#system` | `metadata def <system> SystemMeta` | `part` (`(:System)`) | `missionAction : String; missionMeans : String; missionContribution : String;` |
| `#element` | `metadata def <element> ElementMeta` | `part` (`(:Component)`) | — |
| `#environment` | `metadata def <environment> EnvironmentMeta` | `part` (`(:Environment)`) | — |
| `#purpose` | `metadata def <purpose> PurposeMeta` | `concern` (`(:Purpose)`) | — |
| `#validation` | `metadata def <validation> ValidationMeta` | `verification` (`(:Validation)`) | — |
| `#extend` | `metadata def <extend> ExtendMeta` | `use case` specialization (`[:EXTENDS]`) | `attribute extensionPoint : String;` |
| `#involves` | `metadata def <involves> InvolvesMeta` | `dependency` (`(:UseCase)-[:INVOLVES]->(:Interface)`) | — |
| `#parents` | `metadata def <parents> ParentsMeta` | `dependency` (`(:Requirement)-[:PARENTS]->(:Requirement)`) | — |
| `#externalref` | `metadata def <externalref> ExternalRefMeta` | Any Core node with `[:REFERENCES]` | `framework : String; externalId : String; sourceUri : String;` |

---

## 2. Exact Neo4j Core Graph ↔ SysML v2.0 / KerML 1.0 Mapping (G2M & M2G)

### 2.1 Engineering Translation Set & Strict Exclusions (SRS §§3.7.2, 6.5.10.22)
- **TRANSLATED**: All Core System Data (`(:Project)` root, every SoI sub-graph, `(:Sandbox)` on user request) and Example Data (identical schema).
- **NEVER TRANSLATED**:
  1. Product Data, User Data (`:User`, `:RootAdmin`, `:Mailbox`, `:Message`), Help Data.
  2. Reference Data (`ATT&CK`, `ATLAS`, `NIST`, `EMB3D`, `CNSSI1253` nodes) — NEVER embed reference item content (license preservation). Only the Core node's `[:REFERENCES]` edge is emitted as `#externalref` / `@ExternalRefMeta` carrying `{framework, externalId, sourceUri}`.
  3. Bookkeeping properties on any node: `Owner`, `OwnerEmail`, `Creator`, `CreatorEmail`, `Created`, `LastTouch`, `VersionID` (Backend-assigned per §3.3.9.1; M2G MUST NEVER set these).
  4. Tool-state / layout / config JSONs: `AttackTreeJSON`, `UseCaseDiagramJSON`, `ControlStructureJSON`, `FunctionalFlowJSON`, `GoalStructure`, `MetricCacheJSON`, `AnalysisProfileJSON` (§6.5.10.22).
  5. Trace edges with `TraceStatus = SUPERSEDED` or `INVALIDATED` (emitted ONLY if caller sets explicit `IncludeTraceHistory` flag; default `CURRENT` only).

### 2.2 Package Organization & Identity Rules (SRS §§3.3.8, 3.7.4, 3.7.8)
- `(:Project)` → root `package` annotated `#sstpa` + `#capability`.
- Each SoI (`(:System)`) → **two packages**:
  1. **SysML 2.0**: `package '<SoI Name> System Model'` (all `SYSML`-domain nodes/edges).
  2. **KerML 1.0**: `package '<SoI Name> Security Analysis'` (all `KERML`-domain nodes/edges; `private import '<SoI Name> System Model'::*;` and `private import 'SSTPA Profile'::*;`; cross-domain links reference SysML elements by qualified name).
- Child SoIs (`(:Component)-[:PARENTS]->(:System)`) nest beneath the owning `Component`'s `part`.
- **Identity Mapping**:
  - `Name` → `declaredName` (emitted as single-quoted KerML `UNRESTRICTED_NAME` `'...'` whenever it contains non-`BASIC_NAME` chars or collides with any KerML/SysML reserved word).
  - `HID` (`{TYPE}_{INDEX}_{SEQUENCE}`, e.g. `SYS_1.2_0`) → `declaredShortName` ALWAYS emitted in unrestricted form: `<'SYS_1.2_0'>` (because `.` is illegal in `BASIC_NAME`).
  - `uuid` → `elementId` for JSON/XMI interchange ONLY. **NEVER emitted in textual notation**; M2G resolves identity by `declaredShortName` (HID) and retrieves `uuid` from Backend.
  - `ShortDescription` → named `doc Short /* ... */`; `LongDescription` → named `doc Full /* ... */`.
- **Deterministic Canonical Ordering (G2M §3.7.8)**: Ordered strictly by HID Type Identifier order (§3.3.8.1), then integer `Sequence Number` ascending. Byte-identical idempotency required.

### 2.3 Complete Node Type Mapping (All 36+ Canonical Labels — SRS §§3.3.3, 3.3.8.1, 3.7.5)

#### Table A — `SYSML` Domain (Emitted in `'<SoI> System Model'`)
| Neo4j Label | HID Prefix | Display Name | SysML 2.0 Construct | Profile Keyword | Key Property / Doc Mapping |
|---|---|---|---|---|---|
| `(:Project)` | `CAP` | Capability | `package` | `#capability` | `MissionAction`, `MissionMeans`, `MissionContribution` as metadata attrs; owned `requirement` usages |
| `(:Sandbox)` | `SB` | Sandbox | `package` | `#sandbox` | Outside Capability baseline |
| `(:System)` | `SYS` | System | `part` (SoI root) | `#system` | `Mission*` metadata attrs; root part of SoI |
| `(:Component)` | `EL` | Element | `part` | `#element` | Criticality/Assurance attrs (computed if traced); `ThreatSurface`, `TechnologyType`, `DeploymentContext`, `Reference*` attrs |
| `(:Environment)` | `ENV` | Environment | `part` | `#environment` | `Context` attr/doc |
| `(:Interface)` | `INT` | Interface | `port` | — | Boundary behavior point; Criticality/Assurance attrs |
| `(:Connection)` | `CNN` | Connection | `connection` usage | — | Binary or n-ary among mapped ports; `ConnectionType`, `OSILayer`, `Protocol`, `Directionality`, `TimingClass`, `SecurityClass`, `PayloadDescription`, `Connection_Description`, Criticality/Assurance |
| `(:SystemFunction)` | `FUN` | Function | `action` usage | — | Criticality/Assurance attrs |
| `(:State)` | `ST` | State | `state` usage | — | `StateSequence` attr; no Criticality/Assurance |
| `(:Purpose)` | `PUR` | Purpose | `concern` usage | `#purpose` | Stakeholder intent; owns `use case`, `requirement`, `constraint`, `#validation` verification |
| `(:Constraint)` | `CST` | Constraint | `constraint` usage | — | `CStatement` as `doc` (NOT parsed as KerML expression) |
| `(:Requirement)` | `REQ` | Requirement | `requirement` usage | — | Owned by bearer, `subject` bound to bearer; `RStatement` as `doc`; `VMethod`, `VStatement`, `Baseline`, `Orphan`, `Barren` as attrs |
| `(:Verification)` | `VER` | Verification | `verification` usage | — | `Procedure` as `doc`; `VStatus` attr; `[:VERIFIED_BY]` → `objective { verify ...; }` |
| `(:Validation)` | `VAL` | Validation | `verification` usage | `#validation` | `VStatement` as `doc`, `VMethod` attr; `objective` verifies owning Purpose's requirements |
| `(:UseCase)` | `UC` | Use Case | `use case` usage | — | `ActorList` entries → `actor` parameters; `UCStatement`, `Precondition`, `Postcondition`, `NormalFlow`, `AlternateFlows`, `ExceptionFlows`, `Priority`, `Rationale`, `IsComplete`, `ValidationStatus` as docs/attrs |
| `(:FunctionalFlow)` | `FF` | Functional Flow | `view` usage | — | Contained elements emitted via `expose` memberships |

#### Table B — `KERML` Domain (Emitted in `'<SoI> Security Analysis'`) & `NONE`
| Neo4j Label | HID Prefix | Model Domain | KerML 1.0 Construct |
|---|---|---|---|
| `(:Perspective)` | `PRS` | `NONE` | Not emitted (structural container only; children emitted in domain packages) |
| `(:Security)` | `SEC` | `KERML` | `package 'Security'` (nests `SecurityControl` & `Countermeasure`) |
| `(:ControlStructure)` | `CS` | `KERML` | `package '<CS Name>'` containing STPA role features & loop connectors |
| `(:ControlAlgorithm)` | `CAL` | `KERML` | `composite feature <'CAL_...'> : ControlAlgorithm` (`behavior` classifier) |
| `(:ControlledProcess)` | `CP` | `KERML` | `composite feature <'CP_...'> : ControlledProcess` (`behavior` classifier) |
| `(:ControlAction)` | `ACT` | `KERML` | `step <'ACT_...'> : ControlAction` |
| `(:ProcessModel)` | `PM` | `KERML` | `composite feature <'PM_...'> : ProcessModel` (`struct` classifier) |
| `(:Feedback)` | `FB` | `KERML` | `flow <'FB_...'> : Feedback` (flow feature) |
| `(:Asset)` | `AST` | `KERML` | `composite feature <'AST_...'> : Asset` (with `AssetType`, Criticality, Assurance, `MetricsJSON` attrs) |
| `(:DerivedAsset)` | `DA` | `KERML` | `composite feature <'DA_...'> : DerivedAsset` |
| `(:Regime)` | `REG` | `KERML` | `composite feature <'REG_...'> : Regime` |
| `(:Hazard)` | `HAZ` | `KERML` | `composite feature <'HAZ_...'> : Hazard` |
| `(:Loss)` | `LOS` | `KERML` | `composite feature <'LOS_...'> : Loss` (with materialized `MetricDefinitionsJSON` attrs) |
| `(:Attack)` | `ATK` | `KERML` | `composite feature <'ATK_...'> : Attack` (with `AttackLevel`, `AttackEventKind`, `IsRVCandidate`, `MetricsJSON`, `#externalref`) |
| `(:Countermeasure)` | `CM` | `KERML` | `composite feature <'CM_...'> : Countermeasure` (nested in `package 'Security'`) |
| `(:SecurityControl)` | `CTRL` | `KERML` | `composite feature <'CTRL_...'> : SecurityControl` (nested in `package 'Security'`) |
| `(:ControlsBaseline)` | `CBL` | `KERML` | `composite feature <'CBL_...'> : ControlsBaseline` (§6.5.17.14) |
| `(:GsnGoal)`..`(:GsnSolution)` | `G`, `SGY`, `CX`, `ASM`, `JUS`, `SOL` | `KERML` | `composite feature <'HID'> : GsnGoal` / `GsnStrategy` / `GsnContext` / `GsnAssumption` / `GsnJustification` / `GsnSolution` |

### 2.4 Complete Relationship Mapping (SRS §3.7.6)

#### Table C — `SYSML` Domain Relationships
| Core Neo4j Relationship | SysML 2.0 Construct | Notes / Edge Attributes |
|---|---|---|
| `[:HAS_SYSTEM]`, `[:HAS_INTERFACE]`, `[:HAS_FUNCTION]`, `[:HAS_ELEMENT]`, `[:HAS_CONNECTION]`, `[:HAS_ASSET]*`, `[:EXHIBITS]`, `[:ACTS_IN]`, `[:REALIZES]` | Owning membership (lexical nesting in mapped owner) | `ACTS_IN` emits `#environment part` as context; `*HAS_ASSET` nests `Asset` feature in Security Analysis package under SoI |
| `(:Component)-[:PARENTS]->(:System)` | Nested `part` / child SoI package under `Component` | Acyclic DAG; child HID Index = `<CompIndex>.<CompSeq>` |
| `[:ALLOCATED_TO]` (`Function\|Interface` → `Component`) | `allocate <src> to <dst>;` | Allocation usage |
| `[:FLOWS_TO_FUNCTION]`, `[:FLOWS_TO_INTERFACE]` | `succession flow` usage | Attributes: `RelationshipNature`, `PhysicalType`, `LogicalLayer`, `Protocol`, `FlowDirectionality`, `TimingClass`, `SecurityClass` |
| `[:PARTICIPATES_IN]` (`Interface` → `Connection`) | `connection` end reference subsetting (`end ... ::> <port>;` or `connect (...)`) | Edge attributes (`RelationshipNature`, `PhysicalType`, `LogicalLayer`, `Protocol`, `FlowDirectionality`, `TimingClass`, `SecurityClass`); may cross SoI |
| `[:CONNECTS]` (`Interface` → `SystemFunction`) | `bind <port> = <action>;` (binding connector) | Boundary realization + relationship attributes |
| `[:TRANSITIONS_TO]` (`State` → `State`) | `transition first <src> then <dst> { ... }` | Attributes: `TransitionKind`, `Trigger`, `GuardCondition`, `Rationale`, `RequiredByCountermeasureHID`, `Priority`, `ResidualRiskNote` (No `(:Transition)` node exists!) |
| `[:HAS_REQUIREMENT]` | Owned `requirement` usage under bearer | `subject = <bearer>;` (Valid bearers: `Project`, `Purpose`, `Connection`, `Interface`, `SystemFunction`, `Component`, `Constraint`, `Countermeasure`, `SecurityControl`) |
| `(:Requirement)-[:PARENTS]->(:Requirement)` | `#parents dependency from <parent> to <child>;` | DAG (multi-parent cannot use lexical nesting); may cross SoI |
| `[:VERIFIED_BY]` (`Requirement` → `Verification`) | `objective { verify <req>; }` inside `verification` usage | Note inverse direction: Verification verifies Requirement |
| `[:HAS_VALIDATION]` (`Purpose` → `Validation`) | Owned `#validation verification` usage | `objective` verifies owning Purpose's requirements |
| `[:HAS_CONSTRAINT]`, `[:HAS_USECASE]` | Owned `constraint` / `use case` usage | Nested inside `Purpose` |
| `[:INCLUDES]` (`UseCase` → `SystemFunction`) | `perform <action>;` inside `use case` | NOT `include use case`! |
| `[:INVOLVES]` (`UseCase` → `Interface`) | `#involves dependency from <uc> to <port>;` | Same-SoI |
| `[:INCLUDES_UC]` (`UseCase` → `UseCase`) | `include use case <targetUC>;` | Standard SysML 2.0 `IncludeUseCaseUsage`; DAG |
| `[:EXTENDS]` (`UseCase` → `UseCase`) | `#extend` metadata on `use case` specialization (`:> <baseUC>`) | Carries `extensionPoint` metadata attr; SysML 2.0 has NO `extend` keyword! |
| `[:HAS_FUNCTIONAL_FLOW]` + `[:CONTAINS]` | Owned `view` usage + `expose <member>;` | Exposes `SystemFunction`, `Interface`, `Connection`, `Component`, `Asset` |

#### Table D — `KERML` Domain Relationships (Profile `assoc`-typed `connector`s)
| Core Neo4j Relationship | Profile `assoc` / KerML Construct | Notes / Edge Properties |
|---|---|---|
| `[:HOLDS]` / `[:TRANSPORTS]` / `[:USES]` | `connector : Holds \| Transports \| Uses from <entity> to <asset>` | `traceState` (ref to mapped `State`), `traceStateHID`, `traceDate`, `traceVersion`, `traceStatus` (`CURRENT` default), `traceSessionID`, `traceNote`, `acknowledgedInvalidation` |
| `[:VALID_IN]` (`State` → `Environment`) | `connector : ValidIn from <state> to <env>` | Same-SoI analytical scoping |
| `[:HAS_LOSS]`, `[:HAS_GOAL]`, `[:HAS_REGIME]`, `[:DERIVES]` (`[:DERIVED_FROM]`) | `HasLoss`, `HasGoal`, `HasRegime`, `Derives` | Under SoI analysis package |
| `[:HAS_ENVIRONMENT]` (`Loss` → `Environment`) | `LossEnvironment` | End references SysML `#environment` part by qualified name |
| `[:HAS_HAZARD]` (`Environment\|State` → `Hazard`) | `HasHazard` | References SysML `Environment`/`State` |
| `[:THREATENS]`, `[:VIOLATES]`, `[:USES_ATTACK]` | `Threatens`, `Violates`, `UsesAttack` | `Violates` references SysML `Constraint` |
| `[:EXPLOITS]`, `[:DEFEATS]`, `[:BLOCKS]`, `[:SUBORDINATE_TO]`, `[:TARGETS_LOSS]` | `Exploits`, `Defeats`, `Blocks`, `SubordinateTo`, `TargetsLoss` | `Exploits` references SysML `Component`/`Interface`/`SystemFunction` |
| `[:ENFORCES]`, `[:MITIGATES]`, `[:SATISFIES]` | `Enforces`, `Mitigates`, `Satisfies` | `Enforces` references SysML `Constraint` |
| `[:HAS_CONTROL]`, `[:HAS_COUNTERMEASURE]` | Lexical nesting in `package 'Security'` | — |
| `[:APPLIES_TO_FUNCTION/_INTERFACE/_ELEMENT/_STATE/_FEEDBACK]` | `AppliesTo` | End references mapped SysML/KerML element |
| `(:Countermeasure\|:SecurityControl)-[:HAS_REQUIREMENT]` | `HasRequirement` connector | References SysML `requirement` usage |
| `[:AT_RELATES_TO]` | `AtAnd` / `AtOr` / `AtSand` connector per parent gate | `loss` / `lossHID` scopes edge to owning `Loss`; `tailoredOut`/`tailorReason`, `completeBlock`/`completeBlockReason`, `allowedRV`/`allowedRVReason`; **SAND** siblings ALSO emit KerML `succession first <c_i> then <c_{i+1}>;` in contiguous `0..k-1` `SANDSequence` order. Root `Loss→Environment` is unconditional context `AtAnd`; `Loss→State` is separate `AtOr`/`AtSand` group (§6.5.10.22). |
| `[:SUPPORTED_BY]`, `[:IN_CONTEXT_OF]` | `SupportedBy`, `InContextOf` | GSN DAG |
| `(:GsnSolution)-[:HAS_VALIDATION/_VERIFICATION/_LOSS]` | `SolutionEvidence` connector | References mapped SysML/KerML evidence element |
| STPA loop (`[:GENERATES]`, `[:COMMANDS]`, `[:CAUSES]`, `[:PRODUCES]`, `[:INFORMS]`, `[:TUNES]`, `[:IMPLEMENTS]`) | `Generates`, `Commands`, `Causes`, `Produces`, `Informs`, `Tunes`, `Implements` | `Implements` references SysML `SystemFunction`/`Interface` |
| `[:REFERENCES]` (Core → Reference Graph) | `@ExternalRefMeta` / `#externalref` annotation | `{ framework = "..."; externalId = "..."; sourceUri = "..."; }` — NEVER a model ref into Reference Data |

### 2.5 Property Mapping, M2G Pipeline, Round-Trip & API Rules (SRS §§3.7.7–3.7.11, 5.6.6.12, 6.4.2)
- **Defaults omission**: G2M MUST omit properties holding their declared default (§3.3.10); M2G treats absence as declared default.
- **Natural-language statements**: `RStatement`, `CStatement`, `GuardCondition`, `Trigger`, `UCStatement`, GSN `*Statement` are carried as `doc` or `String` attributes — translators SHALL NOT parse them as KerML expressions.
- **Computed Criticality/Assurance**: G2M emits them (engineering results), but M2G SHALL REJECT text attempting to set Criticality/Assurance on any entity having `CURRENT` Asset trace relationships (Backend-computed via OR-union per §3.3.4.6.2).
- **M2G Pipeline**: `parse` → `resolve identity by HID shortName` (elements without `<'HID'>` are creation candidates; type resolved via construct + profile keyword/typing; Backend assigns HID+uuid) → `compute change set` → `validate (§3.3 + §3.7.5/6 + profile schemaVersion compatibility + tool write authority)` → `present staged diff` → `ACID Commit with full ownership/mailbox notifications`.
- **Strict rejection**: Constructs outside §§3.7.5–3.7.6 are rejected with `{line, column, sourceExcerpt, ruleId}`.
- **Tool Authority**: `[:AT_RELATES_TO]` mutations accepted ONLY from `sstpa.loss`; Reference Graph is NEVER writable; `AllowDelete=false` default makes omitted elements safe (partial-text safety).
- **Round-Trip Conformance Invariants (§3.7.10)**: `M2G(G2M(g)) == ∅` (empty change set) AND `G2M(M2G(t)) == canon(t)` (automated CI conformance gate on Fire Sat Example Data).
- **Performance SLAs (§3.7.11 & §6.4.2)**: G2M SoI (5k nodes / 20k rels) < 2 s; G2M NODESET (200 elems) < 250 ms; M2G validate (2,000 lines) < 1 s; Model Text Panel render (1,000 elems) < 500 ms.
- **Backend REST API (§5.6.6.12)**:
  - `GET /api/model/sysml?scope={CAPABILITY|SOI|NODESET}&soi={HID}&nodes={HIDs}`
  - `GET /api/model/kerml?scope={CAPABILITY|SOI|NODESET}&soi={HID}&nodes={HIDs}`
  - `GET /api/model/profile`
  - `POST /api/model/validate` `{language, text, soiHID, toolID, allowDelete}`
  - `POST /api/model/commit` `{language, text, soiHID, toolID, allowDelete}`
  - Capability flags: `model.translate.read`, `model.translate.write`, `model.profile.read`.

### 2.6 Add-on Tool `ModelTextLanguages` & Edit Authority Matrix (§6.4.2 & §6.5)
| Tool | `ModelTextLanguages` | Scope | Text Edit Mode? |
|---|---|---|---|
| Navigator (§6.5.1.29) | `["SYSML", "KERML"]` | Selected node + displayed neighborhood (`NODESET`) | Read-only |
| Requirements (§6.5.2.21) | `["SYSML"]` | Displayed requirement hierarchy | Yes (`:Requirement`, `PARENTS`, `HAS_REQUIREMENT`, `VERIFIED_BY`) |
| Reports (§6.5.3.9) | `["SYSML", "KERML"]` | Report scope (+ optional monospace appendix) | Read-only |
| Reference (§6.5.4.16) | `["KERML"]` | Core clone targets; Ref items show license notice + `#externalref` | Read-only |
| State (§6.5.5.22) | `["SYSML"]` | SoI state model | Yes (`:State`, `TRANSITIONS_TO`; `VALID_IN` read-only) |
| Flow (§6.5.6.24) | `["SYSML", "KERML"]` | SysML in Functional Flow mode; KerML in STPA Control Flow mode | Yes (per active mode) |
| Asset Manager (§6.5.7.20) | `["KERML"]` | Asset table selection (Assets, Regimes, Losses, Root Goals) | Per manifest/context |
| Context (§6.5.8.16) | `["SYSML", "KERML"]` | SysML (`#environment`); KerML (`Hazard`, `ValidIn`, `LossEnvironment`) | Yes (per active pane) |
| Trace (§6.5.9.17) | `["KERML"]` | Active trace matrix (`CURRENT` `Holds`/`Transports`/`Uses`) | Read-only (mutations via matrix only) |
| Loss (§6.5.10.21) | `["KERML"]` | Open Loss Attack Tree (`AtAnd`/`AtOr`/`AtSand`, `succession`, metrics) | Yes (sole mutator of `AT_RELATES_TO`; validates gate consistency) |
| Goal Keeper (§6.5.11.26–.27) | On-demand dialog (`View` menu) | Graph projection = argument-scoped; Backend G2M text = SoI-scoped | Read-only (no permanently docked panel per §6.5.11.27) |
| Use-Case (§6.5.12.26) | `["SYSML"]` | Selected `(:UseCase)` & associations | Yes (`:UseCase`, `INCLUDES`, `INVOLVES`, `INCLUDES_UC`, `EXTENDS`) |
| Connection (§6.5.13.9) | `["SYSML"]` | Selected `(:Connection)`, port ends & attrs | Per manifest/context |
| Attack (§6.5.16.17) | `["KERML"]` | Displayed Attack hierarchy & connectors | Yes (Attack Tool mutations) |
| Controls (§6.5.17.14) | `["KERML"]` | Displayed Controls, `#externalref`, subordinate links | Yes (Controls Tool mutations) |
| Message Center (§6.5.14.1) | `[]` | None (User Data excluded) | No panel |
| Admin (§6.5.15.1) | `[]` | None (User/Product Data excluded) | No panel |

> **Staging Mutex (§6.4.2)**: Entering text Edit mode freezes canvas staging and vice versa — a single Commit NEVER merges canvas-staged and text-staged mutations. Selection sync between canvas and Model Text Panel is bidirectional.

---

## 3. Authentic OMG SysML v2.0 & KerML 1.0 Graphical Notation Specification

All visual rules below are extracted directly from **OMG SysML v2.0 Part 1 (`formal/2026-03-02`), Clause 8.2.3 & Tables 1–26**.

### 3.1 Universal Node Geometry Rules (SysML 2.0 §8.2.3)
1. **Definitions** (`* def`): **Sharp-cornered rectangle** (`border-radius: 0`), solid border.
2. **Usages** (composite): **Rounded-corner rectangle** (`border-radius > 0`), solid border.
3. **Reference Usages (`ref`)** inside graphical compartments (e.g., `part-ref`, `state-ref`, `action-ref`, `requirement-ref`): **Rounded-corner rectangle with DASHED border**.
4. **Packages**: **Tabbed folder rectangle** (small tab top-left; name either centered inside main box or inside the top-left tab when showing nested `general-view` contents). **Imported / Library package**: **DASHED** tabbed folder outline.
5. **Annotations (`«comment»`, `«doc»`, `«rep»`, `«metadata»`)**: **Rectangle with dog-eared / folded top-right corner**, connected to annotated element by an undirected **dashed line**.
6. **View Frame (`framed-view`, §8.2.3.26)**: **Large rounded-corner outer frame** with a top-left header box whose bottom-right corner is rounded/notched containing `«view» QualifiedName (: ViewDef)?`, plus optional info tabs on top-right, bottom-left, bottom-right (`Expose? ElementFilterMember? AnnotatingElement*`).
7. **Name Compartment Format** (centered at top of node):
   - Line 1 (guillemets): `«[PrefixMetadata] [Modifiers] <kind> [def]»` — e.g. `«#system part»`, `«#element part»`, `«part def»`, `«state»`, `«requirement»`, `«#purpose concern»`, `«#validation verification»`, `«use case»`, `«action»`, `«connection»`, `«view»`, `«metadata def»`.
   - Line 2: `[<shortName>] Name [: Type] [multiplicity] [specializations]` — e.g. `<'SYS_1_0'> 'Coastal Radar'`, `<'REQ_1_4'> 'Protect Key'`, `state1 : StateDef1`.
   - Optional Line 3 (states): `«parallel»` if parallel state.
   - Abstract element names are rendered in *italics* (or with `abstract` inside guillemets).

### 3.2 Authentic SysML v2.0 Edge, Arrowhead & Symbol Dictionary (Clause 8.2.3)
| Construct / Relationship | Line Style | Source End | Target End | Edge Label |
|---|---|---|---|---|
| **Subclassification / Specialization (`:>`)** | Solid | Plain | **Hollow triangle** (`───▷`) | (none) |
| **Definition / Feature Typing (`:`)** | Solid | Plain | **Two vertical dots + hollow triangle** (`───:▷`) | (none) |
| **Subsetting (`:>`)** | Solid | Plain | **Hollow triangle** (`───▷`) | (none) |
| **Reference Subsetting (`::>`)** | Solid | Plain | **Four-dot colon + hollow triangle** (`───::▷`) | (none) |
| **Redefinition (`:>>`)** | Solid | Plain | **Crossbar + hollow triangle** (`───\|▷`) | (none) |
| **Composite Ownership (`part`, `state`, etc.)** | Solid | **Filled black diamond** (`◆───`) | Plain | `[roleName] [multiplicity]` |
| **Reference / Non-Composite Membership (`ref`)** | Solid | **Hollow white diamond** (`◇───`) | Plain | `[roleName] [multiplicity]` |
| **Namespace / Package Owned Membership** | Solid | **Circle with plus (`⊕`)** (`⊕───`) | Plain | (none) |
| **Dependency (`dependency`)** | **Dashed** | Plain | **Open V-arrowhead** (`- - ->`) | `[#keyword] [name]` (n-ary uses solid black dot `●` junction) |
| **Import (`import`)** | **Dashed** | Plain | **Open V-arrowhead** (`- - ->`) | `«import»` (or `«public import»`, `«private import»`, `*`, `**`) |
| **Expose (`expose`)** | **Dashed** | Plain | **Open V-arrowhead** (`- - ->`) | `«expose»` / `«expose»*` / `«expose»**` |
| **Annotation Link (`doc`/`comment`/`metadata`)** | **Dashed** | Plain | Plain (undirected) | (none) |
| **Connection (Binary)** | Solid | Plain | Plain (or open V-arrow if directed) | `[«connection»] name : Type` + end names/multiplicities |
| **Connection (N-ary, ≥3 ends)** | Solid | Each end connects to central **solid black dot `●`** | Plain | `name : Type` beside `●` |
| **Binding Connector (`bind a = b`)** | Solid | Plain | Plain | `=` |
| **Allocation (`allocate a to b`)** | Solid | Plain | **Open V-arrowhead** (`───>`) | `«allocate»` |
| **Streaming Flow (`flow a to b`)** | Solid | Plain | **FILLED BLACK TRIANGLE** (`───▶`) | `«flow»? [name] [of Payload]` |
| **Succession Flow (`succession flow`)** | **Dashed** | Plain | **FILLED BLACK TRIANGLE** (`- - -▶`) | `«succession flow»? [name] [of Payload]` |
| **Message (`message of ...`)** | Solid | Plain | **Open V-arrowhead** (`───>`) | `«message»? [of Payload]` |
| **Action Succession (`first a then b`)** | **Dashed** | Plain | **Open V-arrowhead** (`- - ->`) | `[guard]` or `else` |
| **State Transition (`transition first s1 ... then s2`)** | Solid | Plain | **Open V-arrowhead** (`───>`) | `trigger[guard] / action` |
| **Perform (`perform action`)** | Solid | Plain | **Open V-arrowhead** (`───>`) | `«perform»` |
| **Exhibit (`exhibit state`)** | Solid | Plain | **Open V-arrowhead** (`───>`) | `«exhibit»` |
| **Satisfy (`satisfy req by part`)** | Solid | Plain | **Open V-arrowhead** (`───>`) | `«satisfy»` |
| **Verify (`verify req`)** | Solid | Plain | **Open V-arrowhead** (`───>`) | `«verify»` |
| **Assume / Require / Frame** | Solid | Plain | **Open V-arrowhead** (`───>`) | `«assume»` / `«require»` / `«frame»` |
| **Include Use Case (`include use case`)** | Solid (§8.2.3.25 p.251)* | Plain | **Open V-arrowhead** (`───>`) | `«include»` |
| **Subject / Actor / Stakeholder Link** | Solid | Plain | Plain (undirected) | (none) |

*\*Note on Use Case Diagram SRS Override (§6.5.12.10)*: See §3.5 below.

### 3.3 Ports, Parameters, Action Control Nodes & Flow Chevrons (SysML 2.0 §§8.2.3.12, 8.2.3.16–18)
- **Port Square**: Small square straddling the boundary of its owning `part` or `part def`.
  - Contains a small directional arrow inside the square when directed: pointing **inward** (`in`), **outward** (`out`), or **bidirectional** (`inout`), or empty for undirected/composite ports.
  - Label outside the square: `portName : [~]PortDef` (tilde `~` denotes conjugated port).
  - **Proxy connection dot**: Small **filled black dot `●`** on a part boundary labeled `.nestedFeature` when connecting directly to an internal feature without expanding the part.
- **Flow-on-Connection Indicator** (§8.2.3.16 p.221–222): When a `flow` / `succession flow` rides on a `connection` line, draw a small **filled black triangle** pointing along the line with `«flow»` / `«succession flow»` + payload label (or open V-arrow for `«message»`).
- **Action Parameter Pins**: Small rounded-corner rectangles straddling the boundary of an `action` / `action def` (top/bottom/left/right) containing a directional arrow (`in`/`out`/`inout`) + parameter label.
- **Action & State Control Nodes (§8.2.3.17–18)**:
  - `start` = **filled black circle** (`●`)
  - `done` = **bullseye** (filled black circle inside hollow circle `◉`)
  - `terminate` = **circle with X** (`⊗`)
  - `fork` / `join` = **thick solid black bar** (`▬`)
  - `decision` / `merge` = **hollow diamond** (`◇`)
  - `send action` = rounded rect with **filled convex pentagon** (`⬠`/arrow-tag) top-left (`«send action»`)
  - `accept action` = rounded rect with **filled concave/notched pentagon** top-left (`«accept action»`)
  - `swimlane` = **dashed vertical rectangle** with owning part's `usage-name-compartment` at top.
  - `entry` / `do` / `exit` actions inside a `state`: horizontal divider compartments labeled italic *`entry`*, *`do`*, *`exit`* (or combined *`state actions`* compartment), or nested action boxes (`«entry action»`, `«do action»`, `«exit action»`).

### 3.4 Standard Compartment Names (Italic Centered Header Below Horizontal Rule)
Every node's `compartment-stack` uses a thin horizontal rule + centered *italic* header + left-aligned textual (or nested graphical) entries, ending with `...` if elided:
- Common: *`doc`*, *`attributes`*, *`references`*, *`parts`*, *`ports`*, *`connections`*, *`allocations`*, *`flows`*
- Behavioral: *`actions`*, *`perform actions`*, *`states`*, *`state actions`*, *`exhibit states`*, *`exhibits`*, *`exhibited by`*, *`successions`*, *`state transition`*
- Requirements & Cases: *`subject`*, *`actors`*, *`stakeholders`*, *`constraints`*, *`assume constraints`*, *`require constraints`*, *`requirements`*, *`satisfy requirements`*, *`concerns`*, *`objective`*, *`verifications`*, *`verifies`*, *`verification methods`*, *`use cases`*, *`include use cases`*, *`includes`*
- Views: *`views`*, *`viewpoints`*, *`exposes`*, *`filters`*, *`rendering`*
- Inherited members inside textual compartments are prefixed with `^` (e.g., `^part2 : PartDef2`).

### 3.5 KerML 1.0 Graphical Notation & SSTPA Add-on Tool Normative Precedence
- **KerML 1.0 has NO normative graphical notation** (OMG KerML 1.0 §8.2.1 defines textual concrete syntax only; confirmed in SRS §6.5.10.18). Where KerML-domain elements are displayed in a SysML/KerML projection graph (e.g., Navigator, Flow STPA mode, Goal Keeper SysML/KerML modal), render KerML classifiers as sharp-cornered rectangles (`«struct»`, `«class»`, `«behavior»`, `«assoc»`, `«predicate»`, `«datatype»`) and KerML features/steps/connectors as rounded-corner rectangles (`«feature»`, `«step»`, `«flow»`, `«connector»`) with SysML 2.0 compartment & relationship arrows (`◆──` composite, `◇──` ref, `──:▷` typing, `──▷` subsetting/specialization, `──|▷` redefinition, `──::▷` reference subsetting, `- - ->` succession/dependency).
- **Explicit SRS V7 Per-Tool Visual Rules (Authoritative for Add-on Tool Canvases)**:
  1. **Requirements Tool (§6.5.2.7)**: Authentic SysML 2.0 `«requirement»` rounded boxes (HID, Name, RStatement in `doc` compartment), `#parents` directed dependency edges (`- - ->`), `«verify»` / `«satisfy»` / bearer allocation links. Textual notation in Model Text Panel is authoritative where diagram and text differ.
  2. **State Tool (§6.5.5.7–.8)**: Authentic SysML 2.0 `«state»` rounded boxes (HID, Name, ShortDescription, optional `StateSequence` ordinal badge) + directed solid `[:TRANSITIONS_TO]` arrows labeled `Trigger [GuardCondition]`. Visual line/color distinction for `TransitionKind` (`FUNCTIONAL`, `COUNTERMEASURE_REQUIRED`, `BOTH`). Secondary edges for `[:VALID_IN]` → `Environment`.
  3. **Flow Tool (§6.5.6.15)**:
     - *Functional Flow Mode*: Authentic SysML 2.0 Action Flow (`«action»` rounded rects for `SystemFunction`, `«port»` boundary/squares for `Interface`, dashed `«succession flow»` filled-triangle arrows for `FLOWS_TO_*`, `=` binding for `CONNECTS`, `connection` lines for `PARTICIPATES_IN`, framed by `«view»` for `FunctionalFlow`).
     - *STPA Control Flow Mode*: `package 'Control Structure'` framing KerML `«behavior»` (`ControlAlgorithm`, `ControlledProcess`), `«struct»` (`ProcessModel`), `«step»` (`ControlAction`), `«flow»` (`Feedback`) + directed loop connectors (`Generates`, `Commands`, `Produces`, `Informs`, `Tunes`, `Causes`, `Implements`).
  4. **Use-Case Tool (§6.5.12.10 & §6.5.12.25 — Explicit SSTPA Display Adaptation)**:
     - Note difference from strict SysML 2.0 §8.2.3.25 (which uses rounded-corner `«use case»` rectangles and solid `«include»` arrows): **SRS §6.5.12.10** mandates rendering `(:UseCase)` as **named ovals** inside a labeled system boundary rectangle (`SoI Name`), `(:Interface)` as rectangles straddling the boundary, `(:SystemFunction)` as rectangles inside the boundary, Human Actors as **stick figures** and Non-Human Actors as boxes with `«ActorType»` stereotype outside the boundary, undirected solid association lines (Actor–Interface–UseCase–Function), **dashed arrows** labeled `«include»` for `[:INCLUDES_UC]`, and **dashed arrows** labeled `«extend»` for `[:EXTENDS]` (explicitly documented as an SSTPA display convention; exported SysML text uses `#extend` specialization, NEVER an `extend` keyword).
  5. **Loss Tool (§6.5.10.22 Amendment — Supersedes §6.5.10.18 shapes!)**:
     - ELK Layered layout (downward or rightward), **Cameo-inspired rounded compartment cards** with top-centered type/HID/name label and selectable body property compartments (Node Properties section before Attack Metrics section) — **replaces** the old parallelogram/shield/diamond symbols. Textual `AND` / `OR` / `SAND` operator labels on edges (no logic-gate icons). Authentic KerML 1.0 representation is in the Model Text Panel (§6.5.10.21).
  6. **Goal Keeper Tool (§6.5.11.27 Amendment — Supersedes KerML-first canvas!)**:
     - Main canvas uses **GSN Community Standard v3 Part 1 §2 core notation** (Goal rectangle, Strategy parallelogram, Solution circle, Context rounded-side rectangle, Assumption/Justification ellipses with `A`/`J`, undeveloped diamonds, filled support arrows, hollow context arrows; 16 px unclipped statements; ELK layout). SysML/KerML equivalent graph + read-only Backend G2M text opens on-demand via `View` menu dialog.
  7. **Global SSTPA Visual Constraint (§6.4.1, §6.5.1.17)**: Distinguish node/edge types by shape, fill, stroke, line style, and guillemet/label treatment — **NO icons** inside diagrams for node/relationship types (except stick-figure Actors where mandated).

---

## 4. Authentic, Grammar-Valid SysML v2.0 & KerML 1.0 Textual Snippets

### 4.1 Lexical & Escaping Rules (KerML 1.0 §8.2.2)
- `BASIC_NAME = [a-zA-Z_][a-zA-Z0-9_]*` (NOT a KerML or SysML reserved word).
- `UNRESTRICTED_NAME = '\'' ( NAME_CHAR | ESCAPE_SEQ )* '\''` where `ESCAPE_SEQ` ∈ `\' \" \b \f \t \n \\`.
- `Identification = ('<' declaredShortName '>')? declaredName?` — HIDs ALWAYS use `<'TYPE_INDEX_SEQ'>` (e.g., `<'SYS_1.2_0'>`).
- Comments: `// single line`, `//* multiline note */`, `doc Name /* documentation body */`.
- Strings: `"double-quoted string"`. Booleans: `true`, `false`. Numbers: decimal integers / reals.

### 4.2 `'SSTPA Profile'` Library (Valid KerML 1.0 + SysML 2.0 SemanticMetadata)
```sysml
standard library package 'SSTPA Profile' {
    private import ScalarValues::*;
    private import Metaobjects::SemanticMetadata;
    private import SysML::*;

    package 'SSTPA Domain' {
        enum def AssetTypeKind { enum Organic; enum Horizontal; enum Derived; }
        enum def AttackLevelKind { enum STRATEGY; enum TACTIC; enum PROCEDURE; }
        enum def AttackEventKind { enum hostile; enum stochastic; }
        enum def TraceStatusKind { enum CURRENT; enum SUPERSEDED; enum INVALIDATED; }
        enum def TransitionKind { enum FUNCTIONAL; enum COUNTERMEASURE_REQUIRED; enum BOTH; }
        enum def VMethodKind { enum Inspection; enum Demonstration; enum Analysis; enum Test; enum Similarity; }
        enum def VStatusKind { enum NOT_RUN; enum PASSED; enum FAILED; enum WAIVED; }
        enum def RelationshipNatureKind { enum PHYSICAL; enum LOGICAL; enum BOTH; }
        enum def DirectionalityKind { enum Unidirectional; enum Bidirectional; enum Multicast; }
        enum def MetricDirectionKind { enum MINIMIZE; enum MAXIMIZE; }
        enum def MetricFormulaKind { enum SUM; enum PRODUCT; enum MIN; enum MAX; }
        enum def ThresholdDirectionKind { enum ABOVE; enum BELOW; }

        datatype MetricDefinition {
            feature metricName : String;
            feature metricDirection : MetricDirectionKind;
            feature leafDefault : Real;
            feature andFormula : MetricFormulaKind;
            feature orFormula : MetricFormulaKind;
            feature sandFormula : MetricFormulaKind;
            feature acceptanceThreshold : Real[0..1];
            feature thresholdDirection : ThresholdDirectionKind[0..1];
            feature description : String[0..1];
        }
        datatype MetricValue {
            feature metricName : String;
            feature value : Real;
        }

        abstract struct CriticalityBearing {
            feature safetyCritical : Boolean default false;
            feature safetyLevel : Integer[0..1];
            feature safetyDescription : String[0..1];
            feature missionCritical : Boolean default false;
            feature missionLevel : Integer[0..1];
            feature missionDescription : String[0..1];
            feature flightCritical : Boolean default false;
            feature flightLevel : Integer[0..1];
            feature flightDescription : String[0..1];
            feature securityCritical : Boolean default false;
            feature securityLevel : Integer[0..1];
            feature securityDescription : String[0..1];
        }
        abstract struct AssuranceBearing {
            feature confidentiality : Boolean default false;
            feature availability : Boolean default false;
            feature authenticity : Boolean default false;
            feature nonRepudiation : Boolean default false;
            feature certifiable : Boolean default false;
            feature privacy : Boolean default false;
            feature trustworthy : Boolean default false;
        }

        struct Asset :> CriticalityBearing, AssuranceBearing {
            feature assetType : AssetTypeKind[0..1];
            feature metrics : MetricValue[*];
        }
        struct DerivedAsset :> Asset;
        struct Regime :> CriticalityBearing {
            feature authorityName : String[0..1];
            feature authorityTitle : String[0..1];
            feature authorityOrg : String[0..1];
            feature authorityEmail : String[0..1];
            feature supInfo : String[0..1];
            feature domainGuidance : String[0..1];
        }
        struct Hazard;
        struct Loss :> CriticalityBearing, AssuranceBearing {
            feature attackTreeFormat : String default "SSTPA-ATF-2.0";
            feature attackTreeVersion : Integer default 0;
            feature attackTreeStatus : String default "NOT_BUILT";
            feature treeIsValid : Boolean default false;
            feature treeHasRVs : Boolean default false;
            feature pathCount : Integer[0..1];
            feature metricDefinitions : MetricDefinition[*];
        }
        struct Attack {
            feature attackLevel : AttackLevelKind default AttackLevelKind::TACTIC;
            feature attackEventKind : AttackEventKind default AttackEventKind::hostile;
            feature isRVCandidate : Boolean default false;
            feature referenceFramework : String[0..1];
            feature referenceID : String[0..1];
            feature referenceURL : String[0..1];
            feature metrics : MetricValue[*];
        }
        struct Countermeasure { feature metrics : MetricValue[*]; }
        struct SecurityControl {
            feature controlStatement : String[0..1];
            feature satisfactionStatement : String[0..1];
            feature referenceFramework : String[0..1];
            feature referenceID : String[0..1];
            feature referenceURL : String[0..1];
            feature evidenceOfImplementation : String[0..1];
        }

        // STPA Roles (SRS §3.7.3)
        behavior ControlAlgorithm;
        behavior ControlledProcess;
        behavior ControlAction;       // instantiated via `step`
        struct ProcessModel;
        interaction Feedback;         // instantiated via `flow`

        // GSN Classifiers
        struct GsnGoal { feature goalID : Integer; feature goalStatement : String[0..1]; }
        struct GsnStrategy { feature strategyID : Integer; feature strategyStatement : String[0..1]; }
        struct GsnContext { feature contextID : Integer; feature contextStatement : String[0..1]; }
        struct GsnAssumption { feature assumptionID : Integer; feature assumptionStatement : String[0..1]; }
        struct GsnJustification { feature justificationID : Integer; feature justificationStatement : String[0..1]; }
        struct GsnSolution { feature solutionID : Integer; feature solutionStatement : String[0..1]; }
    }

    package 'SSTPA Associations' {
        private import 'SSTPA Domain'::*;

        abstract assoc AssetTraceAssoc {
            end feature sourceEntity : Base::Anything[1];
            end feature targetAsset : Asset[1];
            feature traceState : SysML::StateUsage[0..1];
            feature traceStateHID : String;
            feature traceDate : String;
            feature traceVersion : Integer default 1;
            feature traceStatus : TraceStatusKind default TraceStatusKind::CURRENT;
            feature traceSessionID : String;
            feature traceNote : String[0..1];
            feature acknowledgedInvalidation : Boolean default false;
        }
        assoc Holds :> AssetTraceAssoc;
        assoc Transports :> AssetTraceAssoc;
        assoc Uses :> AssetTraceAssoc;

        assoc ValidIn { end feature state : Base::Anything[1]; end feature environment : Base::Anything[1]; }
        assoc HasLoss { end feature asset : Asset[1]; end feature loss : Loss[1]; }
        assoc HasGoal { end feature asset : Asset[1]; end feature goal : GsnGoal[1]; }
        assoc HasRegime { end feature asset : Asset[1]; end feature regime : Regime[1]; }
        assoc Derives { end feature primaryAsset : Asset[1]; end feature derivedAsset : Asset[1]; }
        assoc LossEnvironment { end feature loss : Loss[1]; end feature environment : Base::Anything[1]; }
        assoc HasHazard { end feature context : Base::Anything[1]; end feature hazard : Hazard[1]; }
        assoc Threatens { end feature hazard : Hazard[1]; end feature asset : Asset[1]; }
        assoc Violates { end feature hazard : Hazard[1]; end feature constraintNode : Base::Anything[1]; }
        assoc UsesAttack { end feature hazard : Hazard[1]; end feature attack : Attack[1]; }
        assoc Exploits { end feature attack : Attack[1]; end feature target : Base::Anything[1]; }
        assoc Defeats { end feature attack : Attack[1]; end feature countermeasure : Countermeasure[1]; }
        assoc Blocks { end feature countermeasure : Countermeasure[1]; end feature attack : Attack[1]; }
        assoc SubordinateTo { end feature childAttack : Attack[1]; end feature parentAttack : Attack[1]; }
        assoc TargetsLoss { end feature attack : Attack[1]; end feature loss : Loss[1]; }
        assoc Enforces { end feature control : SecurityControl[1]; end feature constraintNode : Base::Anything[1]; }
        assoc Mitigates { end feature control : SecurityControl[1]; end feature hazard : Hazard[1]; }
        assoc Satisfies { end feature countermeasure : Countermeasure[1]; end feature control : SecurityControl[1]; }
        assoc AppliesTo { end feature countermeasure : Countermeasure[1]; end feature target : Base::Anything[1]; }
        assoc HasRequirement { end feature source : Base::Anything[1]; end feature requirement : Base::Anything[1]; }

        abstract assoc AtRefinement {
            end feature parent : Base::Anything[1];
            end feature child : Base::Anything[1];
            feature loss : Loss[1];
            feature lossHID : String;
            feature tailoredOut : Boolean default false;
            feature tailorReason : String[0..1];
            feature completeBlock : Boolean default false;
            feature completeBlockReason : String[0..1];
            feature allowedRV : Boolean default false;
            feature allowedRVReason : String[0..1];
        }
        assoc AtAnd :> AtRefinement;
        assoc AtOr :> AtRefinement;
        assoc AtSand :> AtRefinement { feature sandSequence : Integer; }

        assoc SupportedBy { end feature parent : Base::Anything[1]; end feature child : Base::Anything[1]; }
        assoc InContextOf { end feature target : Base::Anything[1]; end feature context : Base::Anything[1]; }
        assoc SolutionEvidence { end feature solution : GsnSolution[1]; end feature evidence : Base::Anything[1]; }

        assoc Generates { end feature alg : ControlAlgorithm[1]; end feature act : ControlAction[1]; }
        assoc Commands { end feature act : ControlAction[1]; end feature proc : ControlledProcess[1]; }
        assoc Causes { end feature act : ControlAction[1]; end feature hazard : Hazard[1]; }
        assoc Produces { end feature proc : ControlledProcess[1]; end feature fb : Feedback[1]; }
        assoc Informs { end feature fb : Feedback[1]; end feature pm : ProcessModel[1]; }
        assoc Tunes { end feature pm : ProcessModel[1]; end feature alg : ControlAlgorithm[1]; }
        assoc Implements { end feature impl : Base::Anything[1]; end feature role : Base::Anything[1]; }
    }

    package 'SSTPA Metadata' {
        metadata def <sstpa> SstpaMeta :> SemanticMetadata {
            attribute schemaVersion : String;
        }
        metadata def <capability> CapabilityMeta :> SemanticMetadata {
            attribute missionAction : String[0..1];
            attribute missionMeans : String[0..1];
            attribute missionContribution : String[0..1];
        }
        metadata def <sandbox> SandboxMeta :> SemanticMetadata;
        metadata def <system> SystemMeta :> SemanticMetadata {
            attribute missionAction : String[0..1];
            attribute missionMeans : String[0..1];
            attribute missionContribution : String[0..1];
        }
        metadata def <element> ElementMeta :> SemanticMetadata;
        metadata def <environment> EnvironmentMeta :> SemanticMetadata;
        metadata def <purpose> PurposeMeta :> SemanticMetadata;
        metadata def <validation> ValidationMeta :> SemanticMetadata;
        metadata def <extend> ExtendMeta :> SemanticMetadata {
            attribute extensionPoint : String;
        }
        metadata def <involves> InvolvesMeta :> SemanticMetadata;
        metadata def <parents> ParentsMeta :> SemanticMetadata;
        metadata def <externalref> ExternalRefMeta :> SemanticMetadata {
            attribute framework : String;
            attribute externalId : String;
            attribute sourceUri : String;
        }
    }
}
```

### 4.3 Authentic SysML v2.0 Model Output (`'<SoI Name> System Model'`)
```sysml
#sstpa #capability package <'CAP_0'> 'Fire Sat Capability' {
    @SstpaMeta { schemaVersion = "0.7.0"; }
    @CapabilityMeta {
        missionAction = "Detect wildfires globally";
        missionMeans = "Low-Earth-orbit IR constellation";
        missionContribution = "Rapid forestry dispatch";
    }
    private import 'SSTPA Profile'::'SSTPA Metadata'::*;
    private import 'SSTPA Profile'::'SSTPA Domain'::*;

    doc Short /* Satellite wildfire detection capability. */
    doc Full /* Full engineering capability description. */

    // Capability-level Requirement (Tier 0)
    requirement <'REQ_0_1'> 'Telemetry Integrity' {
        doc /* The Capability SHALL protect telemetry integrity. */
        attribute vMethod = VMethodKind::Test;
        attribute vStatement = "Verify MAC validation on downlink.";
        attribute orphan = false;
        attribute barren = false;
    }

    package 'Coastal Radar System Model' {
        #system part <'SYS_1_0'> 'Coastal Radar' {
            doc Short /* Tier-1 radar SoI. */

            // (:Environment) via [:ACTS_IN]
            #environment part <'ENV_1_1'> 'Maritime Operations' {
                doc Short /* Salt-fog coastal RF environment. */
                attribute context = "Contested littoral electromagnetic spectrum";
            }

            // (:Interface) via [:HAS_INTERFACE]
            port <'INT_1_1'> 'RF Telemetry Port' {
                attribute securityCritical = true;
                attribute confidentiality = true;
            }
            port <'INT_1_2'> 'Command Uplink Port';

            // (:Component) via [:HAS_ELEMENT], with nested Child SoI via [:PARENTS]
            #element part <'EL_1_1'> 'Signal Processor' {
                attribute securityCritical = true;
                attribute threatSurface = "JTAG / RF front-end";
                attribute technologyType = "FPGA SoC";
                // Child SoI (:Component EL_1_1)-[:PARENTS]->(:System SYS_1.1_0)
                package 'FPGA Core System Model' {
                    #system part <'SYS_1.1_0'> 'FPGA Core' { /* ... */ }
                }
            }

            // (:SystemFunction) via [:HAS_FUNCTION]
            action <'FUN_1_1'> 'Encode Telemetry' {
                attribute securityCritical = true;
                attribute confidentiality = true;
                // (:SystemFunction)-[:HAS_REQUIREMENT]->(:Requirement)
                requirement <'REQ_1_2'> 'Protect Telemetry Key' {
                    subject = 'Encode Telemetry';
                    doc /* Encode Telemetry SHALL protect the Confidentiality of Session Key. */
                    attribute vMethod = VMethodKind::Inspection;
                    attribute orphan = false;
                    attribute barren = false;
                }
            }
            action <'FUN_1_2'> 'Transmit Frame';

            // [:ALLOCATED_TO]
            allocate 'Encode Telemetry' to 'Signal Processor';
            allocate 'RF Telemetry Port' to 'Signal Processor';

            // [:CONNECTS] (boundary realization)
            bind 'RF Telemetry Port' = 'Transmit Frame';

            // [:FLOWS_TO_FUNCTION] and [:FLOWS_TO_INTERFACE]
            succession flow from 'Encode Telemetry' to 'Transmit Frame' {
                attribute relationshipNature = RelationshipNatureKind::LOGICAL;
                attribute logicalLayer = "Layer 2: Data Link";
                attribute protocol = "CCSDS-TM";
                attribute flowDirectionality = DirectionalityKind::Unidirectional;
            }
            succession flow from 'Transmit Frame' to 'RF Telemetry Port' {
                attribute relationshipNature = RelationshipNatureKind::PHYSICAL;
                attribute physicalType = "Coax RF Feed";
            }

            // (:Connection) via [:HAS_CONNECTION] + [:PARTICIPATES_IN] (binary & n-ary)
            connection <'CNN_1_1'> 'Downlink RF Channel'
                connect ('RF Telemetry Port', 'Command Uplink Port') {
                attribute connectionType = "S-Band RF";
                attribute osiLayer = 1;
                attribute protocol = "CCSDS";
                attribute directionality = DirectionalityKind::Bidirectional;
                attribute securityCritical = true;
            }

            // (:State) via [:EXHIBITS] + [:TRANSITIONS_TO]
            state <'ST_1_1'> 'Boot' { attribute stateSequence = 1; }
            state <'ST_1_2'> 'Operate' { attribute stateSequence = 2; }
            state <'ST_1_3'> 'Zeroize' { attribute stateSequence = 3; }

            transition first 'Boot' then 'Operate' {
                attribute transitionKind = TransitionKind::FUNCTIONAL;
                attribute trigger = "POST_PASS";
                attribute guardCondition = "keysLoaded == true";
            }
            transition first 'Operate' then 'Zeroize' {
                attribute transitionKind = TransitionKind::COUNTERMEASURE_REQUIRED;
                attribute trigger = "TAMPER_DETECTED";
                attribute guardCondition = "enclosureSwitchOpen";
                attribute rationale = "Clear volatile keys upon physical tamper.";
                attribute requiredByCountermeasureHID = "CM_1_1";
            }

            // (:Purpose), (:Constraint), (:Validation), (:UseCase)
            #purpose concern <'PUR_1_1'> 'Track Coastal Vessels' {
                constraint <'CST_1_1'> 'No Cleartext Key Export' {
                    doc /* Cryptographic keys shall never leave the enclave unencrypted. */
                }

                #validation verification <'VAL_1_1'> 'Operational Mission Validation' {
                    doc /* Demonstrate vessel tracking under contested RF. */
                    attribute vMethod = VMethodKind::Demonstration;
                    objective {
                        verify 'Encode Telemetry'::'Protect Telemetry Key';
                    }
                }

                use case <'UC_1_1'> 'Execute Telemetry Downlink' {
                    doc /* Downlink authenticated wildfire frames to ground station. */
                    attribute precondition = "System in Operate state";
                    attribute postcondition = "Ground station acknowledges frame";
                    attribute normalFlow = "1. Encode frame 2. Encrypt 3. Transmit";
                    actor <'A1'> 'Ground Operator';
                    perform 'Encode Telemetry';
                    perform 'Transmit Frame';
                    include use case 'Authenticate Uplink';
                }
                use case <'UC_1_2'> 'Authenticate Uplink';

                // [:EXTENDS] → use case specialization annotated #extend(extensionPoint)
                #extend use case <'UC_1_3'> 'Emergency Key Zeroize' :> 'Execute Telemetry Downlink' {
                    @ExtendMeta { extensionPoint = "Tamper Interrupt"; }
                }

                // [:INVOLVES] (UseCase → Interface)
                #involves dependency from 'Execute Telemetry Downlink' to 'RF Telemetry Port';
            }

            // (:Verification) + [:VERIFIED_BY]
            verification <'VER_1_1'> 'Key Confidentiality Inspection' {
                doc /* Inspect FPGA bitstream and RTL key bus isolation. */
                attribute vStatus = VStatusKind::PASSED;
                objective {
                    verify 'Encode Telemetry'::'Protect Telemetry Key';
                }
            }

            // (:Requirement)-[:PARENTS]->(:Requirement) (DAG dependency)
            #parents dependency from 'Fire Sat Capability'::'Telemetry Integrity'
                to 'Encode Telemetry'::'Protect Telemetry Key';

            // (:FunctionalFlow) via [:HAS_FUNCTIONAL_FLOW] + [:CONTAINS]
            view <'FF_1_1'> 'Telemetry Pipeline Flow' {
                expose 'Encode Telemetry';
                expose 'Transmit Frame';
                expose 'RF Telemetry Port';
                expose 'Signal Processor';
            }
        }
    }
}
```

### 4.4 Authentic KerML 1.0 Model Output (`'<SoI Name> Security Analysis'`)
```kerml
#sstpa package 'Coastal Radar Security Analysis' {
    @'SSTPA Profile'::'SSTPA Metadata'::SstpaMeta { schemaVersion = "0.7.0"; }
    private import 'SSTPA Profile'::'SSTPA Domain'::*;
    private import 'SSTPA Profile'::'SSTPA Associations'::*;
    private import 'SSTPA Profile'::'SSTPA Metadata'::*;
    private import 'Fire Sat Capability'::'Coastal Radar System Model'::'Coastal Radar'::*;

    // (:Asset), (:DerivedAsset), (:Regime), (:Hazard), (:Loss), (:Attack)
    composite feature <'AST_1_1'> 'Session Key' : Asset {
        feature :>> assetType = AssetTypeKind::Organic;
        feature :>> securityCritical = true;
        feature :>> securityLevel = 3;
        feature :>> confidentiality = true;
    }
    composite feature <'DA_1_1'> 'Master Boot Key' : DerivedAsset {
        feature :>> assetType = AssetTypeKind::Derived;
        feature :>> securityCritical = true;
        feature :>> confidentiality = true;
    }
    composite feature <'REG_1_1'> 'NIST RMF Regime' : Regime {
        feature :>> securityCritical = true;
        feature :>> authorityOrg = "Authorizing Official";
    }
    composite feature <'HAZ_1_1'> 'Physical Enclosure Tamper' : Hazard;

    composite feature <'LOS_1_1'> 'Compromise Session Key Security Confidentiality in Maritime Operations' : Loss {
        feature :>> securityCritical = true;
        feature :>> confidentiality = true;
        feature :>> attackTreeStatus = "ANALYST_REFINED";
        feature :>> treeIsValid = true;
        feature :>> treeHasRVs = false;
        feature :>> pathCount = 2;
        feature :>> metricDefinitions = (
            /* MetricDefinition("AttackCost", MINIMIZE, 0, SUM, MIN, SUM, 1000000, ABOVE) */
        );
    }

    composite feature <'ATK_1_1'> 'Side-Channel Power Analysis' : Attack {
        @ExternalRefMeta {
            framework = "MITRE EMB3D";
            externalId = "TID-304";
            sourceUri = "https://github.com/mitre/emb3d";
        }
        feature :>> attackLevel = AttackLevelKind::PROCEDURE;
        feature :>> attackEventKind = AttackEventKind::hostile;
        feature :>> isRVCandidate = true;
        feature :>> referenceFramework = "MITRE EMB3D";
        feature :>> referenceID = "TID-304";
    }

    // (:Security) → package 'Security' containing Controls & Countermeasures
    package <'SEC_1_1'> 'Security' {
        composite feature <'CTRL_1_1'> 'Physical Tamper Protection' : SecurityControl {
            @ExternalRefMeta {
                framework = "NIST SP 800-53 Rev 5";
                externalId = "pe-3";
                sourceUri = "https://github.com/usnistgov/oscal-content";
            }
            feature :>> controlStatement = "Enforce physical access authorizations.";
            feature :>> referenceFramework = "NIST SP 800-53 Rev 5";
            feature :>> referenceID = "pe-3";
        }
        composite feature <'CM_1_1'> 'Active Mesh Tamper Zeroize' : Countermeasure;
    }

    // (:ControlStructure) → package containing STPA role features + loop connectors
    package <'CS_1_1'> 'Key Lifecycle Control Structure' {
        composite feature <'CAL_1_1'> 'Tamper Supervisor' : ControlAlgorithm;
        composite feature <'CP_1_1'> 'Crypto Enclave' : ControlledProcess;
        composite feature <'PM_1_1'> 'Enclosure Integrity Model' : ProcessModel;
        step <'ACT_1_1'> 'Command Zeroize' : ControlAction;
        flow <'FB_1_1'> 'Mesh Switch Status' : Feedback;

        connector : Implements from 'Encode Telemetry' to 'Crypto Enclave';
        connector : Generates from 'Tamper Supervisor' to 'Command Zeroize';
        connector : Commands from 'Command Zeroize' to 'Crypto Enclave';
        connector : Causes from 'Command Zeroize' to 'Physical Enclosure Tamper';
        connector : Produces from 'Crypto Enclave' to 'Mesh Switch Status';
        connector : Informs from 'Mesh Switch Status' to 'Enclosure Integrity Model';
        connector : Tunes from 'Enclosure Integrity Model' to 'Tamper Supervisor';
    }

    // GSN Assurance Case
    composite feature <'G_1_1'> 'Root Confidentiality Claim' : GsnGoal {
        feature :>> goalID = 1;
        feature :>> goalStatement = "Security Confidentiality of Session Key in Maritime Operations is acceptable.";
    }
    composite feature <'SGY_1_1'> 'Argue Over Attack Paths' : GsnStrategy {
        feature :>> strategyID = 1;
        feature :>> strategyStatement = "Argument over all enumerated attack tree paths.";
    }
    composite feature <'CX_1_1'> 'Maritime Context' : GsnContext {
        feature :>> contextID = 1;
        feature :>> contextStatement = "Operating in Maritime Operations environment.";
    }
    composite feature <'SOL_1_1'> 'Attack Tree Evidence' : GsnSolution {
        feature :>> solutionID = 1;
        feature :>> solutionStatement = "Verified Attack Tree LOS_1_1 and inspection VER_1_1.";
    }

    // Cross-domain & Security Analysis Connectors (Profile assocs)
    connector : HasLoss from 'Session Key' to 'Compromise Session Key Security Confidentiality in Maritime Operations';
    connector : HasGoal from 'Session Key' to 'Root Confidentiality Claim';
    connector : HasRegime from 'Session Key' to 'NIST RMF Regime';
    connector : Derives from 'Session Key' to 'Master Boot Key';
    connector : LossEnvironment from 'Compromise Session Key Security Confidentiality in Maritime Operations' to 'Maritime Operations';
    connector : ValidIn from 'Boot' to 'Maritime Operations';
    connector : ValidIn from 'Operate' to 'Maritime Operations';
    connector : Threatens from 'Physical Enclosure Tamper' to 'Session Key';
    connector : Violates from 'Physical Enclosure Tamper' to 'Track Coastal Vessels'::'No Cleartext Key Export';
    connector : UsesAttack from 'Physical Enclosure Tamper' to 'Side-Channel Power Analysis';
    connector : Exploits from 'Side-Channel Power Analysis' to 'Signal Processor';
    connector : Mitigates from 'Security'::'Physical Tamper Protection' to 'Physical Enclosure Tamper';
    connector : Enforces from 'Security'::'Physical Tamper Protection' to 'Track Coastal Vessels'::'No Cleartext Key Export';
    connector : Satisfies from 'Security'::'Active Mesh Tamper Zeroize' to 'Security'::'Physical Tamper Protection';
    connector : Blocks from 'Security'::'Active Mesh Tamper Zeroize' to 'Side-Channel Power Analysis';
    connector : AppliesTo from 'Security'::'Active Mesh Tamper Zeroize' to 'Zeroize';
    connector : HasRequirement from 'Security'::'Active Mesh Tamper Zeroize' to 'Encode Telemetry'::'Protect Telemetry Key';

    // Asset Trace Connector (TraceStatus = CURRENT only by default)
    connector : Uses from 'Encode Telemetry' to 'Session Key' {
        feature :>> traceState = 'Operate';
        feature :>> traceStateHID = "ST_1_2";
        feature :>> traceDate = "2026-07-04T12:00:00Z";
        feature :>> traceVersion = 1;
        feature :>> traceStatus = TraceStatusKind::CURRENT;
        feature :>> traceSessionID = "00000000-0000-0000-0000-000000000001";
    }

    // Attack Tree Refinement Connectors (AtAnd / AtOr / AtSand + SAND succession)
    connector atEnv : AtAnd
        from 'Compromise Session Key Security Confidentiality in Maritime Operations'
        to 'Maritime Operations' {
        feature :>> loss = 'Compromise Session Key Security Confidentiality in Maritime Operations';
        feature :>> lossHID = "LOS_1_1";
    }
    connector atSt0 : AtSand
        from 'Compromise Session Key Security Confidentiality in Maritime Operations'
        to 'Boot' {
        feature :>> loss = 'Compromise Session Key Security Confidentiality in Maritime Operations';
        feature :>> lossHID = "LOS_1_1";
        feature :>> sandSequence = 0;
    }
    connector atSt1 : AtSand
        from 'Compromise Session Key Security Confidentiality in Maritime Operations'
        to 'Operate' {
        feature :>> loss = 'Compromise Session Key Security Confidentiality in Maritime Operations';
        feature :>> lossHID = "LOS_1_1";
        feature :>> sandSequence = 1;
    }
    succession first 'Boot' then 'Operate'; // SAND sibling order

    connector atEnt : AtOr from 'Operate' to 'Signal Processor' {
        feature :>> loss = 'Compromise Session Key Security Confidentiality in Maritime Operations';
        feature :>> lossHID = "LOS_1_1";
    }
    connector atAtk : AtOr from 'Signal Processor' to 'Side-Channel Power Analysis' {
        feature :>> loss = 'Compromise Session Key Security Confidentiality in Maritime Operations';
        feature :>> lossHID = "LOS_1_1";
    }
    connector atCm : AtAnd from 'Side-Channel Power Analysis' to 'Security'::'Active Mesh Tamper Zeroize' {
        feature :>> loss = 'Compromise Session Key Security Confidentiality in Maritime Operations';
        feature :>> lossHID = "LOS_1_1";
        feature :>> completeBlock = true;
        feature :>> completeBlockReason = "Verified zeroize mesh clears SRAM in <10us per VER_1_1.";
    }

    // GSN Connectors
    connector : SupportedBy from 'Root Confidentiality Claim' to 'Argue Over Attack Paths';
    connector : SupportedBy from 'Argue Over Attack Paths' to 'Attack Tree Evidence';
    connector : InContextOf from 'Root Confidentiality Claim' to 'Maritime Context';
    connector : SolutionEvidence from 'Attack Tree Evidence' to 'Compromise Session Key Security Confidentiality in Maritime Operations';
    connector : SolutionEvidence from 'Attack Tree Evidence' to 'Key Confidentiality Inspection';
}
```

### 4.5 Key Implementation Checklist for Translators & Diagram Renderers
1. **Never emit `uuid` in model text**; resolve all identities via `<'HID'>` (`declaredShortName`) and fetch/assign `uuid` in Backend.
2. **Always single-quote HIDs** (`<'SYS_1_0'>`) and any `Name` containing spaces, punctuation, leading digits, or KerML/SysML reserved words.
3. **Never embed Reference Data descriptions/content** — emit ONLY `#externalref` / `@ExternalRefMeta` with `{framework, externalId, sourceUri}`.
4. **Never parse free-text statements** (`RStatement`, `CStatement`, `Trigger`, `GuardCondition`, `UCStatement`, GSN statements) as KerML expressions.
5. **Distinguish Definition vs. Usage geometry** everywhere SysML v2 is rendered: Definitions = sharp rectangle; Usages = rounded rectangle; `ref` Usages = dashed rounded rectangle; Packages = tabbed folder; View Frame = notched rounded frame; Annotations = dog-eared note.
6. **Honor SRS V7 tool-specific overrides**: Loss Tool (§6.5.10.22 ELK rounded compartment cards), Goal Keeper (§6.5.11.27 GSN v3 core symbols + on-demand SysML/KerML dialog), Use-Case Tool (§6.5.12.10 oval Use Cases + dashed `«include»`/`«extend»` display convention while emitting standard `#extend` specialization in SysML text).