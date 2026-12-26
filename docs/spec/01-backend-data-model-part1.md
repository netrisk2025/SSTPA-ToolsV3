# SSTPA Tool SRS V0.7 Technical Specification (§1–§5, §8–§9)

Source: `/home/netrisk/Projects/SSTPA Tools/SSTPA Tool SRS V7.md` (Version 0.7, Date: July 4, 2026; lines 1–4405 and 16400–16800).  
Scope note: Cross-references to §6 (e.g., §6.3.5.6 staged-edit/Commit, §6.4 capability discovery, §6.5.4 Reference Tool, §6.5.12.9 UseCase completeness) are noted where cited in §1–§5. Terms such as `/api/commit` and `recomputeTraceDerivations` do not appear verbatim in §1–§5 (all backend commit/trace/derivation requirements defined in §3 & §5 are extracted verbatim below).

### Global Constraints & Copyright (§2)
- **Operating environments**: Air-gapped Windows 11 Enterprise (no internet); Development/Linux target: Ubuntu Studio 25.04, KDE Plasma 6.3.4, KDE Frameworks 6.12.0, Qt 6.8.3, Kernel 6.14.0-27-generic (64-bit), Wayland, 28× Intel Core i7-14700K, 31.1 GiB RAM, Intel Graphics.
- **4 independently operable segments**: Startup Software, Backend, Frontend, Installer. Minimum complexity; reuse existing libraries before introducing new ones.
- **Software copyright (§2.2)**: `"2025 Nicholas Triska. All rights reserved. The SSTPA Tools software and all associated modules, binaries, and source code are proprietary intellectual property of Nicholas Triska. Unauthorized reproduction, modification, or distribution is strictly prohibited. Licensed copies may be used under specific contractual terms provided by the author."`
- **Data copyright (§2.2)**: `"2025 Nicholas Triska. The SSTPA Tools is proprietary software. However, users retain ownership of data and reports generated during legitimate use of the software, except for embedded proprietary schemas and templates."`

---

## 1. Canonical Node Labels (§3.3.3), HID Prefixes (§3.3.8.1), Common & Type-Unique Properties (§3.3.9–§3.3.10)

### 1.1 Canonical Modeling Rules (§3.3.2)
- Node labels: singular `UpperCamelCase`, no underscores; SHALL NOT match (case-insensitive) KerML 1.0 / SysML 2.0 reserved words or KerML metaclasses (`Element`, `Feature`, `Type`) where SSTPA meaning differs (GUI display names exempt).
- No `(:Behavior)` node (§3.3.1.2) — behavior is ONLY `(:SystemFunction)` (internal) and `(:Interface)` (exposed). No `(:Transition)` node (§3.3.4.3).
- Relationship names: `UPPERCASE_SNAKE_CASE`, Neo4j directed syntax `(:Source)-[:RELATIONSHIP_NAME]->(:Target)`, unique meaning across Core Data Model. No explicit reverse relationships unless authorized. No duplicate logical relationships between same source/target/type unless distinguished by properties.
- Missing property values SHALL use `Null` (null).
- Backend SHALL validate all node labels, relationship types, direction, cardinality, SoI membership, and recursive traversal constraints before commit.

### 1.2 All 38 Canonical Node Labels (§3.3.3 & §3.3.8.1)
Ordered by §3.3.3 category (with §3.3.8.1 deterministic G2M sort order noted):

| # | Label | Display Name | Model Domain (§3.7) | HID Prefix (§3.3.8.1) | Analytical? |
|---|---|---|---|---|---|
| **Project / Hierarchy** | | | | | |
| 1 | `(:Project)` | Capability | SYSML | `CAP` | No |
| 2 | `(:Sandbox)` | Sandbox | SYSML | `SB` | No |
| 3 | `(:System)` | System | SYSML | `SYS` | No |
| **System Structure & Behavior** | | | | | |
| 4 | `(:Environment)` | Environment | SYSML | `ENV` | No |
| 5 | `(:Connection)` | Connection | SYSML | `CNN` | No |
| 6 | `(:Interface)` | Interface | SYSML | `INT` | No |
| 7 | `(:SystemFunction)` | Function | SYSML | `FUN` | No |
| 8 | `(:Component)` | Element | SYSML | `EL` | No |
| 9 | `(:State)` | State | SYSML | `ST` | No |
| **Intent & Specification** | | | | | |
| 10 | `(:Purpose)` | Purpose | SYSML | `PUR` | No |
| 11 | `(:UseCase)` | Use Case | SYSML | `UC` | No |
| 12 | `(:Constraint)` | Constraint | SYSML | `CST` | No |
| 13 | `(:Requirement)` | Requirement | SYSML | `REQ` | No |
| 14 | `(:Validation)` | Validation | SYSML | `VAL` | No |
| 15 | `(:Verification)` | Verification | SYSML | `VER` | No |
| **Perspectives** | | | | | |
| 16 | `(:Perspective)` | Perspective | NONE (structural container) | `PRS` | No |
| 17 | `(:FunctionalFlow)` | Functional Flow | SYSML | `FF` | No |
| 18 | `(:ControlStructure)` | Control Structure | KERML | `CS` | No |
| 19 | `(:Security)` | Security | KERML (as package) | `SEC` | No |
| **STPA Control Loop** | | | | | |
| 20 | `(:ControlAlgorithm)` | Control Algorithm | KERML | `CAL` | No |
| 21 | `(:ProcessModel)` | Process Model | KERML | `PM` | No |
| 22 | `(:ControlAction)` | Control Action | KERML | `ACT` | No |
| 23 | `(:Feedback)` | Feedback | KERML | `FB` | No |
| 24 | `(:ControlledProcess)` | Controlled Process | KERML | `CP` | No |
| **Security Analysis** | | | | | |
| 25 | `(:Asset)` | Asset | KERML | `AST` | No |
| 26 | `(:DerivedAsset)` | Derived Asset | KERML | `DA` | Yes |
| 27 | `(:Regime)` | Regime | KERML | `REG` | No |
| 28 | `(:Hazard)` | Hazard | KERML | `HAZ` | Yes |
| 29 | `(:Loss)` | Loss | KERML | `LOS` | Yes |
| 30 | `(:Attack)` | Attack | KERML | `ATK` | Yes |
| 31 | `(:Countermeasure)` | Countermeasure | KERML | `CM` | Yes |
| 32 | `(:SecurityControl)` | Control | KERML | `CTRL` | Yes |
| **GSN Assurance Case** | | | | | |
| 33 | `(:GsnGoal)` | Goal | KERML | `G` | Yes |
| 34 | `(:GsnStrategy)` | Strategy | KERML | `SGY` | Yes |
| 35 | `(:GsnContext)` | Context | KERML | `CX` | Yes |
| 36 | `(:GsnAssumption)` | Assumption | KERML | `ASM` | Yes |
| 37 | `(:GsnJustification)` | Justification | KERML | `JUS` | Yes |
| 38 | `(:GsnSolution)` | Solution | KERML | `SOL` | Yes |

**Exact §3.3.8.1 HID Type Identifier order** (required for deterministic G2M ordering in §3.7.8):
`CAP, SB, SYS, ENV, CNN, INT, FUN, EL, PUR, ST, CS, AST, CST, REQ, VAL, CTRL, CM, VER, CAL, PM, ACT, FB, CP, HAZ, CBL, LOS, ATK, REG, G, SGY, CX, ASM, JUS, SOL, UC, PRS, SEC, FF, DA`.
- *SRS Anomalies to note*: §3.3.8.1 includes `ControlsBaseline CBL` (not among the 38 canonical labels in §3.3.3), has typo `GsnGoa G` (for `GsnGoal`), and writes `Assumption ASM` (for `GsnAssumption`).

### 1.3 Common Property Groups (§3.3.9)
Property Groups are GUI display groupings (not stored as node properties). Property types SHALL be enforced by both Frontend and Backend.

**Group `ID:`**
| Property | Display Name | Type | Edit | Default |
|---|---|---|---|---|
| `Name` | `"Name:"` | String | edit | `"New"` |
| `HID` | `"Hierarchical Identifier: "` | Structure (String) | fixed | N/A |
| `uuid` | `"UUID: "` | String (`apoc.create.uuid()`) | fixed | N/A |
| `TypeName` | `"Node Type Name "` | String | fixed | N/A |
| `Owner` | `"Data Owner: "` | String | fixed | N/A |
| `OwnerEmail` | `"Owner Email "` | String | fixed | N/A |
| `Creator` | `"Creator: "` | String | fixed | N/A |
| `CreatorEmail` | `"Creator Email: "` | String | fixed | N/A |
| `Created` | `"Created: "` | datetime | fixed | N/A |
| `LastTouch` | `"Last Touch: "` | datetime() | fixed | N/A |
| `VersionID` | `"Data Schema Version:  "` | String | fixed | N/A |

**Group `Description:`**
| Property | Display Name | Type | Edit | Default |
|---|---|---|---|---|
| `ShortDescription` | `"Short Description: "` | String | fixed *(verbatim in SRS)* | Null |
| `LongDescription` | `"Full Description:"` | String | fixed *(verbatim in SRS)* | Null |

#### Data Ownership Rules (§3.3.9.1, §3.2, §5.6.6.8.1–2)
- Every Core node has exactly one `Owner` and one `Creator`.
- On creation: `Creator`, `CreatorEmail`, `Owner`, `OwnerEmail` = current authenticated user; `Created` = now; `LastTouch` = now.
- `LastTouch` updated on every committed modification.
- `Creator` and `CreatorEmail` are immutable after creation except by Admin.
- `Owner` and `OwnerEmail` are always updated as a pair from backend `(:User)` node properties. Non-Admin can only assume ownership for themselves; Admin can assign to any registered user.
- *Note SRS tension between §3.2 and §3.3.9.1/§5.6.6.8.2*: §3.2 states on non-owner Commit, `Owner` and `OwnerEmail` SHALL change to the current User and previous owner is messaged; §5.6.6.8.2 states any user MAY change ownership (generating notification to prior Owner). In all cases, any modification (property edit, ownership change, or relationship create/delete affecting either endpoint) by a non-owner generates a `CHANGE_NOTIFICATION` message to the Owner's mailbox **inside the same ACID transaction**; message failure MUST roll back the transaction.

### 1.4 Shared Property Blocks Used Across Type-Unique Schemas (§3.3.10)
- **Standard `Criticality:` Group (12 properties)** (used on `Connection`, `Interface`, `SystemFunction`, `Component`, `Asset`, `Loss`, `Regime`):
  - `SafetyCritical` (`"Safety:"` Boolean, edit, `False`), `SafetyLevel` (`"Level"` Integer, edit, `Null`), `SafetyDescription` (`"Description:  "` String, edit, `Null`)
  - `MissionCritical` (`"Mission:"` Boolean, edit, `False`), `MissionLevel` (`"Level"` Integer, edit, `Null`), `MissionDescription` (`"Description:  "` String, edit, `Null`)
  - `FlightCritical` (`"Flight: "` Boolean, edit, `False`), `FlightLevel` (`"Level"` Integer, edit, `Null`), `FlightDescription` (`"Description: "` String, edit, `Null`)
  - `SecurityCritical` (`"Security:"` Boolean, edit, `False`), `SecurityLevel` (`"Level"` Integer, edit, `Null`), `SecurityDescription` (`"Description:  "` String, edit, `Null`)
- **Standard `Assurances:` Group (7 properties)** (used on `Connection`, `Interface`, `SystemFunction`, `Component`, `Asset`, `Loss`):
  - `Confidentiality` (`"Confidentiality"` Boolean, edit, `False`)
  - `Availability` (`"Availability"` Boolean, edit, `False`)
  - `Authenticity` (`"Authenticity"` Boolean, edit, `False`)
  - `NonRepudiation` (`"Non-Repudiation"` Boolean, edit, `False`)
  - `Certifiable` (`"Certifiable"` Boolean, edit, `False`)
  - `Privacy` (`"Privacy"` Boolean, edit, `False`)
  - `Trustworthy` (`"Trust"` Boolean, edit, `False`)
  - *(Note: §1.2 prose mentions "Integrity", but the canonical §3.3.4.6.2 / §3.3.4.6.3 / §3.3.10 schema has exactly the 7 Boolean properties above — `Privacy` instead of `Integrity`. In protection Requirement text §3.3.4.6.3, display labels are: `Confidentiality`, `Availability`, `Authenticity`, `Non-Repudiation`, `Certifiable`, `Privacy`, `Trustworthiness`.)*
- **Standard Flow/Link Relationship Properties (7 properties)** (on `[:PARTICIPATES_IN]`, `[:CONNECTS]`, `[:FLOWS_TO_FUNCTION]`, `[:FLOWS_TO_INTERFACE]`):
  - `RelationshipNature` (`"Nature:"` Enum `{PHYSICAL, LOGICAL, BOTH}`, edit, `"LOGICAL"`)
  - `PhysicalType` (`"Physical Type:"` String, edit, `Null`)
  - `LogicalLayer` (`"OSI Layer:"` Enum `{N/A, Layer 1: Physical, Layer2: Data Link, Layer 3: Network, Layer 4: Transport, Layer 5 Session, Layer 6: Presentation, Layer 7: Application}`, edit, `Null`) *(exact SRS enum tokens)*
  - `Protocol` (`"Protocol:"` String, edit, `Null`)
  - `FlowDirectionality` (`"Directionality:"` Enum `{Unidirectional, Bidirectional, Multicast}`, edit, `"Unidirectional"`)
  - `TimingClass` (`"Timing Class:"` String, edit, `Null`)
  - `SecurityClass` (`"Security Classification:"` String, edit, `Null`)

### 1.5 Every Type-Unique Property & Relationship Group (§3.3.10.1–§3.3.10.34)
1. **`(:Project)` Capability (§3.3.10.1)** — `Mission:`: `MissionAction` (`"A Capability To:"` String, edit, Null), `MissionMeans` (`"By Means Of:"` String, edit, Null), `MissionContribution` (`"In Order To Contribute To:"` String, edit, Null).
2. **`(:System)` System (§3.3.10.2)** — `Mission:`: `MissionAction` (`"A System To:"` String, edit, Null), `MissionMeans` (`"By Means Of:"` String, edit, Null), `MissionContribution` (`"In Order To Contribute To:"` String, edit, Null).
3. **`(:Environment)` (§3.3.10.3)** — `Context:`: `Context` (`"Context"` String, edit, Null).
4. **`(:Connection)` (§3.3.10.4)**:
   - `Reason:`: `Connection_Description` (`"Rational:"` String, edit, Null)
   - `Properties:`: `ConnectionType` (String, edit, Null), `OSILayer` (Integer, edit, Null), `Protocol` (String, edit, Null), `Directionality` (Enum `{Unidirectional, Bidirectional, Multicast, Null}`, edit, Null), `TimingClass` (String, edit, Null), `SecurityClass` (String, edit, Null), `PayloadDescription` (String, edit, Null)
   - `Criticality:` (12), `Assurances:` (7) — inherited by OR-union from participating `(:Interface)` nodes having CURRENT Asset trace relationships (§3.3.4.6.2).
5. **`(:Interface)` (§3.3.10.5)**:
   - `Criticality:` (12), `Assurances:` (7) — fixed/Backend-computed when CURRENT Asset trace exists (§3.3.4.6.2), editable otherwise.
   - Outgoing rel props (§3.3.10.5.1): `[:PARTICIPATES_IN]` and `[:CONNECTS]` carry the 7 Standard Flow/Link Relationship Properties.
6. **`(:SystemFunction)` Function (§3.3.10.6)**:
   - `Criticality:` (12), `Assurances:` (7) — fixed/Backend-computed when CURRENT Asset trace exists, editable otherwise.
   - Outgoing rel props (§3.3.10.6.1): `[:FLOWS_TO_FUNCTION]` and `[:FLOWS_TO_INTERFACE]` carry the 7 Standard Flow/Link Relationship Properties.
7. **`(:Component)` Element (§3.3.10.7)**:
   - `Criticality:` (12), `Assurances:` (7) — fixed/Backend-computed when CURRENT Asset trace exists, editable otherwise.
   - `Reference Characterization:`: `ReferenceApplicabilityStatement` (String, edit, Null), `ReferenceExposureDescription` (String, edit, Null), `ReferenceAssumption` (String, edit, Null).
   - `Threat / Property Context:`: `ThreatSurface` (String, edit, Null), `TechnologyType` (String, edit, Null), `DeploymentContext` (String, edit, Null).
8. **`(:Purpose)` (§3.3.10.8)**: None (subordinate `(:UseCase)` carries definition properties).
9. **`(:State)` (§3.3.10.9)**:
   - `StateSequence` (`"Sequence:"` Integer, edit, Null) — ordinal operational lifecycle position (e.g., Off=0, Boot=1, Ready=2, Operate=3); sets default `SANDSequence`; uniqueness SHOULD hold within SoI but Backend SHALL NOT enforce uniqueness.
   - `Analysis:`: `Priority` (Integer, edit, Null), `ResidualRiskNote` (String, edit, Null).
   - `[:TRANSITIONS_TO]` relationship properties:
     - `TransitionKind` (`"Transition Kind:"` Enum `{FUNCTIONAL, COUNTERMEASURE_REQUIRED, BOTH}`, edit, `"FUNCTIONAL"`)
     - `Trigger` (`"Trigger:"` String, edit, Null)
     - `GuardCondition` (`"Guard Condition:"` String, edit, Null)
     - `Rationale` (`"Rationale:"` String, edit, Null)
     - `Countermeasure Traceability:` (mandatory when `TransitionKind` is `COUNTERMEASURE_REQUIRED` or `BOTH`): `RequiredByCountermeasureHID` (String, fixed, Null), `RequiredByCountermeasureUUID` (String, fixed, Null).
   - No Criticality/Assurance properties on `(:State)`; trace edges from State do not inherit criticality onto State.
10. **`(:ControlStructure)` (§3.3.10.10)** — `Control Structures:`: `ControlStructureJSON` (`"Diagram Layout:"` serialized JSON, fixed, N/A — layout only).
11. **`(:Asset)` (§3.3.10.11)**:
    - `Type:`: `AssetType` (`"Type: "` Enum `{Organic, Horizontal, Derived}`, edit, Null), `AssetParent` (`"Parent:"` `(:Asset {uuid})` String, edit, Null — must be Null for Organic/Horizontal; must reference >=1 parent for Derived).
    - `Criticality:` (12), `Assurances:` (7).
12. **`(:Constraint)` (§3.3.10.12)** — `Constraint:`: `CStatement` (`"Constraint Statement:"` String, edit, Null).
13. **`(:Requirement)` (§3.3.10.13)**:
    - `Requirement:`: `RStatement` (`"Text: "` String, edit, Null), `VMethod` (`"Method: "` Enum `{Inspection, Demonstration, Analysis, Test, Similarity}`, edit, Null), `VStatement` (`"Verification Statement: "` String, edit, Null).
    - `Analytical State:`: `Baseline` (`"Baseline:  "` String, fixed, `"None"`), `Orphan` (`"Orphan"` Boolean, fixed, `True`), `Barren` (`"Barren"` Boolean, fixed, `True`). Both `Orphan` and `Barren` are Backend-computed (§3.3.4.7).
14. **`(:Validation)` (§3.3.10.14)** — `Validation:`: `VStatement` (`"Validation Statement: "` String, edit, Null), `VMethod` (`"Method: "` Enum `{Inspection, Demonstration, Analysis, Test, Similarity}`, edit, Null).
15. **`(:SecurityControl)` Control (§3.3.10.15)**:
    - `Control:`: `ControlStatement` (String, edit, Null), `SatisfactionStatement` (String, edit, Null).
    - `NIST SP 800-53r5 / Reference:`: `ReferenceFramework` (String, fixed, Null), `ReferenceID` (String, fixed, Null), `ReferenceURL` (String, fixed, Null) — auto-populated on clone from `(:NIST_Control)` / `(:NIST_Enhancement)`; NIST text is NOT copied.
    - `Implementation:`: `EvidenceOfImplementation` (String, edit, Null).
16. **`(:Countermeasure)` (§3.3.10.16)** — `Attack Tree Metrics:`: `MetricsJSON` (`"Tree Metrics:"` serialized JSON object, edit, Null — maps `MetricName` -> numeric partial-block contribution, e.g. `{"AttackCost": 50000, "AttackProbability": 0.001}`).
17. **`(:Verification)` (§3.3.10.17)** — `Verification:`: `Procedure` (String, edit, Null), `VStatus` (Enum `{NOT_RUN, PASSED, FAILED, WAIVED}`, edit, `"NOT_RUN"`).
18. **`(:ControlAlgorithm)` (§3.3.10.18)**: cloned from related node (no extra type-unique props listed).
19. **`(:ProcessModel)` (§3.3.10.19)**: cloned from related node.
20. **`(:ControlAction)` (§3.3.10.20)**: User defined.
21. **`(:Feedback)` (§3.3.10.21)**: User defined.
22. **`(:ControlledProcess)` (§3.3.10.22)**: cloned from related node.
23. **`(:Hazard)` (§3.3.10.23)**: User defined or cloned from reference data.
24. **`(:Loss)` (§3.3.10.24)**:
    - `Criticality:` (12) — **Constraint**: exactly ONE Boolean criticality `True`, all others `False`.
    - `Assurances:` (§3.3.10.24.2, 7) — **Constraint**: exactly ONE Boolean assurance `True`, all others `False`.
    - `Attack Tree Metadata:` (§3.3.10.24.1):
      - `AttackTreeFormat` (String, fixed, `"SSTPA-ATF-2.0"`)
      - `AttackTreeVersion` (Integer, fixed, `0`; +1 on every Loss Tool Commit modifying tree graph or layout)
      - `AttackTreeCreated` (datetime, fixed, Null)
      - `AttackTreeLastModified` (datetime, fixed, Null)
      - `AttackTreeCreatedBy` (String, fixed, Null)
      - `AttackTreeCreatedByEmail` (String, fixed, Null)
      - `AttackTreeStatus` (Enum `{NOT_BUILT, AUTO_GENERATED, ANALYST_REFINED, BASELINED, EXPORTED, INVALIDATED}`, edit, `"NOT_BUILT"`)
    - `Attack Tree Computed Properties:` (all Backend-computed on Commit):
      - `TreeIsValid` (Boolean, fixed, `False`)
      - `TreeHasRVs` (Boolean, fixed, `False` — True iff >=1 leaf `:Attack` with no outgoing `[:AT_RELATES_TO]` to `:Countermeasure` and not `TailoredOut=True`)
      - `PathCount` (Integer, fixed, Null — distinct root-to-leaf paths over `TailoredOut=False` edges; bounded traversal supporting >1M paths)
      - `LastTreeBuild` (datetime, fixed, Null)
    - `MetricDefinitionsJSON` (serialized JSON array, edit, Null):
      - Array of `{MetricName (unique per Loss), MetricDirection ("MINIMIZE"|"MAXIMIZE"), LeafDefault (number), ANDFormula ("SUM"|"PRODUCT"|"MIN"|"MAX"), ORFormula, SANDFormula, AcceptanceThreshold (number), ThresholdDirection (e.g. "ABOVE"), Description (string)}`. Modifying invalidates all `MetricCacheJSON` on `[:AT_RELATES_TO]`.
    - `AttackTreeJSON` (serialized JSON, schema `"SSTPA-ATF-2.0"`):
      - Top-level keys: `schema`, `lossHID`, `lossuuid`, `assetHID`, `environmentHID`, `builtAt`, `attackTreeVersion`, `layout` (`viewport {centerX,centerY,zoom}`, `nodes [{nodeKey,nodeType,tier,xPosition,yPosition,isExpanded}]`, `edges [{sourceKey,targetKey,lossHID,curvePoints}]`, `metricDisplayEnabled`, `visibleMetrics`, `tierLabelVisible`), `validationSnapshot` (`snapshotAt`, `environmentHID`, `environmentName`, `states [{stateHID,stateName,stateSequence,validInEnvironment,traceEntities[{entityHID,entityType,entityName,traceRelType,traceStatus}]}]`, `attacks [{attackHID,attackName,exploitsHIDs,metricsSnapshot}]`, `countermeasures [{countermeasureHID,countermeasureName,blocksAttackHIDs,metricsSnapshot}]`), `validationFindings [{findingType,severity,affectedHID,description,detectedAt}]`.
      - **14 `validationFindings` types & severities**:
        - `ERROR` (sets `AttackTreeStatus = INVALIDATED`, blocks export): `ENTITY_REMOVED`, `TRACE_INVALIDATED`, `ATTACK_REMOVED`, `ATTACK_EXPLOITS_BROKEN`, `COUNTERMEASURE_REMOVED`, `COUNTERMEASURE_BLOCKS_BROKEN`, `DERIVED_ASSET_REMOVED`.
        - `WARNING`: `ENTITY_RENAMED`, `TRACE_SUPERSEDED`, `ENVIRONMENT_CHANGED`, `STATE_VALID_IN_REMOVED`, `METRIC_DEFINITION_CHANGED`.
        - `INFO`: `NEW_TRACE_ENTITY`, `NEW_ATTACK`.
      - Generated by Backend on Loss Tool open, explicit "Validate Tree" command, and after every Commit modifying referenced snapshot nodes/edges; resolved findings removed on next Commit.
25. **`(:Attack)` (§3.3.10.25)**:
    - `Classification:`: `AttackLevel` (Enum `{STRATEGY, TACTIC, PROCEDURE}`, edit, `"TACTIC"`), `IsRVCandidate` (Boolean, edit, `False`).
    - `Reference:`: `ReferenceFramework` (String, edit, Null), `ReferenceID` (String, edit, Null), `ReferenceURL` (String, edit, Null).
    - `Attack Tree Metrics:`: `MetricsJSON` (serialized JSON, edit, Null — leaf-node values; null falls back to `LeafDefault`; ignored on non-leaf Attack nodes).
26. **`(:FunctionalFlow)` (§3.3.10.26)** — `Flow Diagram:`: `FunctionalFlowJSON` (serialized JSON, fixed, N/A).
27. **`(:GsnGoal)` (§3.3.10.27)** — `GSN Info:`: `GoalID` (Integer, fixed, N/A), `GoalStatement` (String, edit, Null). `Diagram Layout:`: `GoalStructure` (serialized JSON String, fixed, Null).
28. **`(:GsnContext)` (§3.3.10.28)** — `GSN Info:`: `ContextID` (Integer, fixed, N/A), `ContextStatement` (String, edit, Null).
29. **`(:GsnAssumption)` (§3.3.10.29)** — `GSN Info:`: `AssumptionID` (Integer, fixed, N/A), `AssumptionStatement` (String, edit, Null).
30. **`(:GsnJustification)` (§3.3.10.30)** — `GSN Info:`: `JustificationID` (Integer, fixed, N/A), `JustificationStatement` (String, edit, Null).
31. **`(:GsnStrategy)` (§3.3.10.31)** — `GSN Info:`: `StrategyID` (Integer, fixed, N/A), `StrategyStatement` (String, edit, Null).
32. **`(:GsnSolution)` (§3.3.10.32)** — `GSN Info:`: `SolutionID` (Integer, fixed, N/A), `SolutionStatement` (String, edit, Null).
33. **`(:Regime)` (§3.3.10.33)**:
    - `Criticality:` (12).
    - `Contact Info:`: `AuthorityName` (String, edit, Null), `AuthorityTitle` (String, edit, Null), `AuthorityOrg` (String, edit, Null), `AuthorityEmail` (String, edit, Null), `SupInfo` (`"Supplumental: "` String, edit, Null).
    - `Authoritative Documentation:`: `DomainGuidance` (String, edit, Null).
34. **`(:UseCase)` (§3.3.10.34)**:
    - `Use Case Definition:`: `UCStatement`, `Precondition`, `Postcondition`, `NormalFlow`, `AlternateFlows`, `ExceptionFlows` (all String, edit, Null).
    - `Actors:`: `ActorList` (JSON array, edit, `"[]"`). Elements: `{ActorID (unique per UseCase, e.g. "A1"), ActorName (String), ActorType (Enum {Human, System, ExternalSystem, Device, Organization}), ActorDescription (String), InterfaceHIDs (String[] — every HID must reference an (:Interface) linked via [:INVOLVES])}`.
    - `Diagram Persistence:`: `UseCaseDiagramJSON` (JSON, fixed, N/A — must contain schema version, UseCase HID/uuid, SoI System HID/Name, actor/interface/function positions & labels, layout for `INVOLVES`/`INCLUDES`/`EXTENDS`/`INCLUDES_UC`, viewport center/zoom, layout timestamp).
    - `Analytical State:`: `IsComplete` (Boolean, fixed, `False` — Backend-computed on Commit per §6.5.12.9), `ValidationStatus` (Enum `{NotValidated, Valid, Invalid, Warning}`, fixed, `"NotValidated"`), `Priority` (Integer, edit, Null), `Rationale` (String, edit, Null).
    - Outgoing rel props: `[:EXTENDS]` carries `ExtensionPoint` (String, edit, Null); `[:INCLUDES]`, `[:INVOLVES]`, `[:INCLUDES_UC]` have no extra properties.
- **Labels with Common Property Groups only (no §3.3.10 subsection)**: `(:Sandbox)`, `(:Perspective)`, `(:Security)`, `(:DerivedAsset)`.

---

## 2. Canonical Relationship Model, Governance, System Creation & Identity (§3.3.4–§3.3.8)

### 2.1 Complete Canonical Relationship Catalog (§3.3.3.1–2, §3.3.4)

| Section | Source | Relationship | Target | Properties | Cardinality / Constraints |
|---|---|---|---|---|---|
| 3.3.4.1 | `(:Project)` | `[:HAS_SYSTEM]` | `(:System)` | — | Project is root; System cannot belong to both Project & Sandbox lineage |
| 3.3.4.1 | `(:Project)` | `[:HAS_REQUIREMENT]` | `(:Requirement)` | — | Authorized bearer (§3.3.4.8) |
| 3.3.4.1 | `(:Sandbox)` | `[:HAS_SYSTEM]` | `(:System)` | — | Outside Capability baseline |
| 3.3.4.1 | `(:Component)` | `[:PARENTS]` | `(:System)` | — | **0..1** child System per Component; **acyclic DAG**; derives child HID Index |
| 3.3.4.2 | `(:System)` | `[:ACTS_IN]` | `(:Environment)` | — | **>=1** Environment per System |
| 3.3.4.2 | `(:System)` | `[:HAS_CONNECTION]` | `(:Connection)` | — | Connection owned by **exactly 1** System; no hierarchy rels on Connection |
| 3.3.4.2 | `(:System)` | `[:HAS_INTERFACE]` | `(:Interface)` | — | SoI scoped |
| 3.3.4.2 | `(:System)` | `[:HAS_FUNCTION]` | `(:SystemFunction)` | — | SoI scoped |
| 3.3.4.2 | `(:System)` | `[:HAS_ELEMENT]` | `(:Component)` | — | SoI scoped |
| 3.3.4.2 | `(:System)` | `[:REALIZES]` | `(:Purpose)` | — | **>=1** Purpose per System |
| 3.3.4.2 | `(:System)` | `[:EXHIBITS]` | `(:State)` | — | **>=1** State per System |
| 3.3.4.2 | `(:System)` | `[:HAS_ASSET]` | `(:Asset)` | — | SoI scoped |
| 3.3.4.2/9/12 | `(:System)` | `[:HAS_PERSPECTIVE]` | `(:Perspective)` | — | **Exactly 1** Perspective per System |
| 3.3.4.3 | `(:Environment)` | `[:HAS_HAZARD]` | `(:Hazard)` | — | SoI scoped |
| 3.3.4.3 | `(:State)` | `[:TRANSITIONS_TO]` | `(:State)` | `TransitionKind`, `Trigger`, `GuardCondition`, `Rationale`, `RequiredByCountermeasureHID`, `RequiredByCountermeasureUUID` | **Cyclic-by-design (bounded)**; same SoI; no duplicates unless props differ; if `COUNTERMEASURE_REQUIRED`/`BOTH`, CM HID/UUID must reference existing CM in same SoI (unless recorded exception) |
| 3.3.4.3 | `(:State)` | `[:HAS_HAZARD]` | `(:Hazard)` | — | SoI scoped |
| 3.3.4.3 | `(:State)` | `[:HOLDS \| :TRANSPORTS \| :USES]` | `(:Asset)` | Trace metadata (7 props, §3.3.4.6.1) | Same SoI; **mutually exclusive** (at most 1 of the 3 per State–Asset pair); `[:CONTAINS]->(:Asset)` PROHIBITED |
| 3.3.4.3 | `(:State)` | `[:VALID_IN]` | `(:Environment)` | — | Same SoI; 0..* each side; scopes Tier 1 States in Loss Attack Tree |
| 3.3.4.4 | `(:Interface)` | `[:PARTICIPATES_IN]` | `(:Connection)` | 7 Standard Flow/Link props | **Cross-SoI allowed**; Connection needs **>=2** Interfaces; Interface participates **<=1** time per Connection; Connection Reqs belong to owning SoI |
| 3.3.4.4 | `(:Interface)` | `[:CONNECTS]` | `(:SystemFunction)` | 7 Standard Flow/Link props | Boundary realization |
| 3.3.4.5 | `(:SystemFunction)` | `[:FLOWS_TO_FUNCTION]` | `(:SystemFunction)` | 7 Standard Flow/Link props | **Cyclic-by-design (bounded)**; same SoI |
| 3.3.4.5 | `(:SystemFunction)` | `[:FLOWS_TO_INTERFACE]` | `(:Interface)` | 7 Standard Flow/Link props | Same SoI |
| 3.3.4.5 | `(:FunctionalFlow)` | `[:CONTAINS]` | `(:SystemFunction \| :Interface \| :Connection \| :Component \| :Asset)` | — | View membership |
| 3.3.4.6 | `(:SystemFunction \| :Interface)` | `[:ALLOCATED_TO]` | `(:Component)` | — | Functions/Interfaces allocated to Components to be realized |
| 3.3.4.6 | `(:SystemFunction \| :Interface \| :Component)` | `[:HOLDS \| :TRANSPORTS \| :USES]` | `(:Asset)` | Trace metadata (7 props, §3.3.4.6.1) | Same SoI; **mutually exclusive** (only 1 of the 3 per entity–Asset); `[:CONTAINS]->(:Asset)` PROHIBITED |
| 3.3.4.7 | `(:Purpose)` | `[:HAS_CONSTRAINT]` | `(:Constraint)` | — | SoI scoped |
| 3.3.4.7 | `(:Purpose)` | `[:HAS_REQUIREMENT]` | `(:Requirement)` | — | Reqs allocated ONLY to Purpose are `Orphan=True` |
| 3.3.4.7 | `(:Purpose)` | `[:HAS_VALIDATION]` | `(:Validation)` | — | Validation attaches to Purpose, not individual Requirements |
| 3.3.4.7 | `(:Purpose)` | `[:HAS_USECASE]` | `(:UseCase)` | — | Same SoI; UseCase owned by **exactly 1** Purpose *(§3.3.4.7 bullet 1 typo says `[:HAS]`)* |
| 3.3.3.1 | `(:Purpose)` | `[:HAS_CONTROL_STRUCTURE]` | `(:ControlStructure)` | — | Coexists with `(:Perspective)-[:HAS_CONTROL_STRUCTURE]` (§3.3.4.12) |
| 3.3.3.1 | `(:Purpose)` | `[:HAS_FUNCTIONAL_FLOW]` | `(:FunctionalFlow)` | — | SoI scoped |
| 3.3.4.7 | `(:UseCase)` | `[:INCLUDES]` | `(:SystemFunction)` | — | Same SoI; 0..* |
| 3.3.4.7 | `(:UseCase)` | `[:INVOLVES]` | `(:Interface)` | — | Same SoI; 0..* |
| 3.3.4.7 | `(:UseCase)` | `[:EXTENDS]` | `(:UseCase)` | `ExtensionPoint` | **Acyclic DAG** |
| 3.3.4.7 | `(:UseCase)` | `[:INCLUDES_UC]` | `(:UseCase)` | — | **Acyclic DAG** |
| 3.3.4.7 | `(:Requirement)` | `[:PARENTS]` | `(:Requirement)` | — | **Acyclic DAG**; **Cross-SoI allowed** per Requirements Tool rules; no duplicates |
| 3.3.4.7 | `(:Requirement)` | `[:VERIFIED_BY]` | `(:Verification)` | — | Canonical traceability direction |
| 3.3.4.8 | `(:Project \| :Purpose \| :Connection \| :Interface \| :SystemFunction \| :Component \| :Constraint \| :Countermeasure \| :SecurityControl)` | `[:HAS_REQUIREMENT]` | `(:Requirement)` | — | **EXACTLY these 9** authorized bearers; PROHIBITED on `(:UseCase)` and all other types |
| 3.3.4.9 | `(:Perspective)` | `[:HAS_SECURITY]` | `(:Security)` | — | Containment |
| 3.3.4.9 | `(:Security)` | `[:HAS_CONTROL]` | `(:SecurityControl)` | — | Containment |
| 3.3.4.9 | `(:Security)` | `[:HAS_COUNTERMEASURE]` | `(:Countermeasure)` | — | Containment |
| 3.3.4.9 | `(:SecurityControl)` | `[:ENFORCES]` | `(:Constraint)` | — | Canonical traceability |
| 3.3.4.9 | `(:SecurityControl)` | `[:MITIGATES]` | `(:Hazard)` | — | Canonical traceability |
| 3.3.4.9 | `(:Countermeasure)` | `[:SATISFIES]` | `(:SecurityControl)` | — | Canonical traceability |
| 3.3.4.9 | `(:Countermeasure)` | `[:APPLIES_TO_FUNCTION]` | `(:SystemFunction)` | — | Same SoI |
| 3.3.4.9 | `(:Countermeasure)` | `[:APPLIES_TO_INTERFACE]` | `(:Interface)` | — | Same SoI |
| 3.3.4.9 | `(:Countermeasure)` | `[:APPLIES_TO_ELEMENT]` | `(:Component)` | — | Same SoI |
| 3.3.4.9 | `(:Countermeasure)` | `[:APPLIES_TO_STATE]` | `(:State)` | — | Same SoI; does not replace `[:TRANSITIONS_TO]` |
| 3.3.4.9 | `(:Countermeasure)` | `[:APPLIES_TO_FEEDBACK]` | `(:Feedback)` | — | — |
| 3.3.4.9 | `(:Countermeasure)` | `[:BLOCKS]` | `(:Attack)` | — | Independent from `[:DEFEATS]` |
| 3.3.4.10 | `(:Hazard)` | `[:VIOLATES]` | `(:Constraint)` | — | — |
| 3.3.4.10 | `(:Hazard)` | `[:THREATENS]` | `(:Asset)` | — | — |
| 3.3.4.10 | `(:Hazard)` | `[:USES_ATTACK]` | `(:Attack)` | — | — |
| 3.3.4.10 | `(:Attack)` | `[:SUBORDINATE_TO]` | `(:Attack)` | — | **Acyclic DAG**; up to 3 levels Strategy -> Tactic -> Procedure |
| 3.3.4.10 | `(:Attack)` | `[:EXPLOITS]` | `(:Component \| :Interface \| :SystemFunction)` | — | Attack MUST have **>=1** `[:EXPLOITS]` before appearing in Attack Tree |
| 3.3.4.10 | `(:Attack)` | `[:DEFEATS]` | `(:Countermeasure)` | — | Independent from `[:BLOCKS]` |
| 3.3.4.10 | `(:Attack)` | `[:TARGETS_LOSS]` | `(:Loss)` | — | Optional Loss-scoping (absent = generally applicable) |
| 3.3.4.11 | `(:Asset)` | `[:HAS_REGIME]` | `(:Regime)` | — | Replaces generic `[:HAS]` |
| 3.3.4.11 | `(:Asset)` | `[:HAS_LOSS]` | `(:Loss)` | — | Each Loss has **exactly 1** Asset |
| 3.3.4.11 | `(:Asset)` | `[:HAS_GOAL]` | `(:GsnGoal)` | — | Replaces generic `[:HAS]` |
| 3.3.4.11 | `(:Loss)` | `[:HAS_ENVIRONMENT]` | `(:Environment)` | — | Each Loss has **exactly 1** Environment |
| 3.3.4.11 | 12 authorized Attack Tree pairs (see below) | `[:AT_RELATES_TO]` | 12 targets | 4 req + 7 opt props (see below) | **Acyclic DAG per `LossHID`**; same SoI; Loss is unique root (never target); **Loss Tool exclusive authority**; retired from Loss: `[:HAS_ELEMENT]`, `[:HAS_STATE]`, `[:HAS_ATTACK]`, `[:HAS_COUNTERMEASURE]` (MUST reject) |
| 3.3.4.12 | `(:Perspective)` | `[:HAS_CONTROL_STRUCTURE]` | `(:ControlStructure)` | — | Containment |
| 3.3.4.12 | `(:ControlStructure)` | `[:HAS_CONTROL_ALGORITHM \| :HAS_PROCESS_MODEL \| :HAS_CONTROLLED_PROCESS \| :HAS_CONTROL_ACTION \| :HAS_FEEDBACK]` | respective STPA role node | — | Containment |
| 3.3.4.12 | `(:Interface)` | `[:IMPLEMENTS]` | `(:ControlAlgorithm \| :ControlledProcess)` | — | **<=1** `[:IMPLEMENTS]` per Interface |
| 3.3.4.12 | `(:SystemFunction)` | `[:IMPLEMENTS]` | `(:ControlAlgorithm \| :ControlledProcess \| :ProcessModel)` | — | **<=1** `[:IMPLEMENTS]` per SystemFunction |
| 3.3.4.12 | `(:ControlAlgorithm)` | `[:GENERATES]` | `(:ControlAction)` | — | Bounded cyclic control loop |
| 3.3.4.12 | `(:ControlAction)` | `[:COMMANDS]` | `(:ControlledProcess)` | — | Bounded cyclic control loop |
| 3.3.4.12 | `(:ControlAction)` | `[:CAUSES]` | `(:Hazard)` | — | — |
| 3.3.4.12 | `(:ControlledProcess)` | `[:PRODUCES]` | `(:Feedback)` | — | Bounded cyclic control loop |
| 3.3.4.12 | `(:Feedback)` | `[:INFORMS]` | `(:ProcessModel)` | — | Bounded cyclic control loop |
| 3.3.4.12 | `(:ProcessModel)` | `[:TUNES]` | `(:ControlAlgorithm)` | — | Bounded cyclic control loop |
| 3.3.4.13 | `(:GsnGoal)` | `[:SUPPORTED_BY]` | `(:GsnGoal \| :GsnStrategy \| :GsnSolution)` | — | **Acyclic DAG** |
| 3.3.4.13 | `(:GsnGoal \| :GsnStrategy)` | `[:IN_CONTEXT_OF]` | `(:GsnContext \| :GsnJustification \| :GsnAssumption)` | — | — |
| 3.3.4.13 | `(:GsnContext)` | `[:HAS_ENVIRONMENT]` | `(:Environment)` | — | — |
| 3.3.4.13 | `(:GsnSolution)` | `[:HAS_VALIDATION \| :HAS_VERIFICATION \| :HAS_LOSS]` | `(:Validation \| :Verification \| :Loss)` | — | Evidence linkage |
| 3.4.6.2 | Core Data Node (6 authorized types) | `[:REFERENCES]` | Reference Graph Node | — | Multiple allowed per Core node |
| 3.7.6 *(Table 2)* | *(Asset derivation)* | `[:DERIVES]` | *(DerivedAsset/Asset)* | — | Listed in §3.7.6 KerML mapping table (not listed in §3.3.4) |

#### Exact `[:AT_RELATES_TO]` Authorized Endpoint Pairs & Properties (§3.3.4.11)
**12 authorized pairs**:
1. `(:Loss)->(:Environment)`  2. `(:Loss)->(:State)`  3. `(:State)->(:Interface)`  4. `(:State)->(:SystemFunction)`  5. `(:State)->(:Component)`  6. `(:Interface)->(:Attack)`  7. `(:SystemFunction)->(:Attack)`  8. `(:Component)->(:Attack)`  9. `(:Attack)->(:Attack)`  10. `(:Attack)->(:Countermeasure)`  11. `(:Countermeasure)->(:Attack)`  12. `(:Countermeasure)->(:Asset)`

**Properties on `[:AT_RELATES_TO]`**:
- **Required**:
  - `LossHID` (String, fixed system, immutable; validated against actual `(:Loss).HID` on every create/update)
  - `Lossuuid` (String, fixed system)
  - `LogicOperator` (Enum `{AND, OR, SAND}`, edit, default `"AND"`)
  - `SANDSequence` (Integer, edit, default `Null` — MUST be `Null` for `AND`/`OR`; MUST be non-negative, unique, and **contiguous from 0** among non-`TailoredOut` SAND siblings)
- **Optional**:
  - `TailoredOut` (Boolean, edit, `False`) + `TailorReason` (String, edit, `Null` — **mandatory non-null** if `TailoredOut=True`)
  - `CompleteBlock` (Boolean, edit, `False`; ONLY `(:Attack)->(:Countermeasure)`) + `CompleteBlockReason` (String, edit, `Null` — **mandatory non-null** if `CompleteBlock=True`)
  - `AllowedRV` (Boolean, edit, `False`; ONLY terminal leaf `(:Attack)` with no outgoing `[:AT_RELATES_TO]->(:Countermeasure)`) + `AllowedRVReason` (String, edit, `Null` — **mandatory non-null** if `AllowedRV=True`)
  - `MetricCacheJSON` (String serialized JSON `{"MetricName": value}`, fixed system, `Null`; recomputed on Commit)
- **Gate Consistency Constraint**: All non-`TailoredOut` `[:AT_RELATES_TO]` edges sharing the same source node and same `LossHID` SHALL carry the identical `LogicOperator`. Backend MUST reject any Commit violating gate consistency.

#### Trace Relationship Properties & Server-Side Derivations (§3.3.4.6.1–§3.3.4.6.3)
Applies to `[:HOLDS]`, `[:TRANSPORTS]`, `[:USES]` from `(:SystemFunction | :Interface | :Component | :State)` to `(:Asset)`.
- **Required edge properties**:
  - `TraceStateHID` (String, fixed on creation, `"N/A"` — MUST reference a `(:State)` in same SoI)
  - `TraceDate` (datetime, fixed on creation/update, `"N/A"`)
  - `TraceVersion` (Integer, fixed system-managed, initial `1`, monotonically incremented by Backend on each Trace commit for `(entity, Asset)` — Frontend SHALL NOT set directly)
  - `TraceStatus` (Enum `{CURRENT, SUPERSEDED, INVALIDATED}`, Admin only, default `"CURRENT"` — `SUPERSEDED` set ONLY by Backend during Trace commit when replacing `(entity, State, Asset)`; `INVALIDATED` set ONLY by Backend when entity or `TraceStateHID` State is removed from SoI; `SUPERSEDED`/`INVALIDATED` edges retained for audit and never deleted by normal ops)
  - `TraceSessionID` (String uuid, fixed on creation, `"N/A"`)
- **Optional edge properties**:
  - `TraceNote` (String, edit, `"Null"`)
  - `AcknowledgedInvalidation` (Boolean, edit, `False`)
- **Criticality & Assurance Inheritance (§3.3.4.6.2 — executed by Backend inside Trace Commit transaction)**:
  - For each entity `(:Interface | :SystemFunction | :Component)`, compute logical **OR-union** of all 4 Criticality Booleans (`SafetyCritical`, `MissionCritical`, `FlightCritical`, `SecurityCritical`) and all 7 Assurance Booleans (`Confidentiality`, `Availability`, `Authenticity`, `NonRepudiation`, `Certifiable`, `Privacy`, `Trustworthy`) across all same-SoI `(:Asset)` nodes connected via `TraceStatus = "CURRENT"` `[:HOLDS] | [:TRANSPORTS] | [:USES]`.
  - Compute `SafetyLevel`, `MissionLevel`, `FlightLevel`, `SecurityLevel` as **MAX integer** across all contributing Assets (`Null` if none set).
  - If entity has ZERO `CURRENT` Asset relationships: set all Criticality & Assurance Booleans to `False` and all Level properties to `Null` (and allow manual User editing thereafter).
  - Backend SHALL reject manual User attempts to set a Criticality/Assurance property to `False` on an entity with a `CURRENT` Asset contributing `True`.
  - **Connection Inheritance**: For every `(:Connection)` linked via `[:PARTICIPATES_IN]`, recompute its Criticality & Assurance properties as the OR-union (and MAX levels) across all participating `(:Interface)` nodes that have >=1 `CURRENT` Asset trace relationship whenever any participating Interface changes.
  - Backend SHALL support querying all `CURRENT` entity-to-Asset relationships for a given entity, grouped by Asset.
- **Protection Requirement Generation (§3.3.4.6.3 — executed by Backend inside Trace Commit transaction)**:
  - For each entity `(:Interface | :SystemFunction | :Component)` with >=1 `CURRENT` trace edge to an `(:Asset)`, generate one `(:Requirement)` per `True` Assurance property on that Asset.
  - Exact canonical `RStatement`: `"{entity Name} SHALL protect the {Assurance label} of {Asset Name}."` where `{Assurance label}` ∈ `{Confidentiality, Availability, Authenticity, Non-Repudiation, Certifiable, Privacy, Trustworthiness}`.
  - Duplicate check: skip creation if entity already has `(entity)-[:HAS_REQUIREMENT]->(:Requirement)` with exact matching `RStatement`.
  - New node defaults: `RStatement` = canonical text, `VMethod = "Inspection"`, `Orphan = False`, `Barren = True`, `Owner`/`Creator` = current authenticated user, `HID` per §3.3.8. Create BOTH `(entity)-[:HAS_REQUIREMENT]->(:Requirement)` AND `(activeSoI Purpose)-[:HAS_REQUIREMENT]->(:Requirement)`.
  - Orphan detection: when entity `E` has no `CURRENT` trace relationship to Asset `A`, Backend sets `Orphan = True` on the protection Requirement during Trace Commit (NEVER auto-delete).

### 2.2 Cross-SoI Relationship Rules (§3.3.5)
- **Allowed to cross SoI** (Backend-validated):
  - `(:Interface)-[:PARTICIPATES_IN]->(:Connection)`
  - `(:Requirement)-[:PARENTS]->(:Requirement)` (per Requirements Tool rules)
  - *(Plus `(:Component)-[:PARENTS]->(:System)` which creates child SoI hierarchy per §3.3.1.1/§3.3.4.1)*
- **Prohibited from crossing SoI** (unless explicitly justified analytical exception where noted; Backend SHALL reject unauthorized cross-SoI edges):
  - `(:State)-[:TRANSITIONS_TO]->(:State)`
  - `(:SystemFunction)-[:FLOWS_TO_FUNCTION]->(:SystemFunction)`, `(:SystemFunction)-[:FLOWS_TO_INTERFACE]->(:Interface)`
  - All `[:HOLDS]`, `[:TRANSPORTS]`, `[:USES]` to `(:Asset)` (from `SystemFunction`, `Interface`, `Component`, `State`) — cross-SoI trace NOT supported
  - `(:Countermeasure)-[:APPLIES_TO_STATE | :APPLIES_TO_FUNCTION | :APPLIES_TO_INTERFACE | :APPLIES_TO_ELEMENT]->(...)`
  - `(:State)-[:VALID_IN]->(:Environment)`
  - `(any)-[:AT_RELATES_TO]->(any)` (scoped to owning Loss's SoI)
  - `(:Purpose)-[:HAS_USECASE]->(:UseCase)`, `(:UseCase)-[:INCLUDES]->(:SystemFunction)`, `(:UseCase)-[:INVOLVES]->(:Interface)` — cross-SoI UseCase NOT supported

### 2.3 Recursive Relationship Governance (§3.3.6)
- **Acyclic (DAG — Backend MUST reject cycle-creating edges)**:
  - `(:Component)-[:PARENTS]->(:System)`
  - `(:Requirement)-[:PARENTS]->(:Requirement)`
  - `(:GsnGoal)-[:SUPPORTED_BY]->(:GsnGoal)`
  - `[:AT_RELATES_TO]` (per `LossHID`)
  - `(:Attack)-[:SUBORDINATE_TO]->(:Attack)`
  - `(:UseCase)-[:EXTENDS]->(:UseCase)`
  - `(:UseCase)-[:INCLUDES_UC]->(:UseCase)`
- **Cyclic-by-design with bounded traversal**:
  - `(:State)-[:TRANSITIONS_TO]->(:State)`
  - `(:SystemFunction)-[:FLOWS_TO_FUNCTION]->(:SystemFunction)`
  - STPA control-loop edges (`ControlAlgorithm`, `ControlAction`, `ControlledProcess`, `Feedback`, `ProcessModel`)
- **Mandatory rules**: Backend SHALL enforce declared recursive behavior, require a maximum depth parameter on all recursive traversals, provide safe default maximum depths, never execute unbounded traversals, and support pagination + max result limits on all list-returning endpoints.

### 2.4 System Creation Behavior (§3.3.7)
When creating a child `(:System)` via `(:Component)-[:PARENTS]->(:System)`:
1. Create `(:System)` with new HID (`SYS_{parentIndex}.{parentSeq}_0`) and new `uuid`.
2. Create 1 default `(:Purpose)`, 1 default `(:Environment)`, and 1 default `(:State)` related to the new `(:System)` (`[:REALIZES]`, `[:ACTS_IN]`, `[:EXHIBITS]`). *(Also note §3.3.4.2 requires exactly 1 `(:Perspective)` per System.)*
3. Clone ALL `(:Requirement)` nodes attached to the parent `(:Component)`, OR to any `(:SystemFunction)` or `(:Interface)` related to the parent `(:Component)` (e.g., via `[:ALLOCATED_TO]`), into new `(:Requirement)` nodes under the new `(:System)`'s default `(:Purpose)` (`[:HAS_REQUIREMENT]`), keeping properties except new `HID` and `uuid`.
4. Clone ALL `(:Asset)` nodes linked via `CURRENT` `[:HOLDS] | [:TRANSPORTS] | [:USES]` to the parent `(:Component)` or to any `(:SystemFunction)` / `(:Interface)` associated with the parent `(:Component)` into new `(:Asset)` nodes in the new SoI (new `HID` & `uuid`). Do **NOT** copy the parent entity-to-Asset trace relationships (new SoI trace is done independently).
5. Create new `(:Loss)` and `(:GsnGoal)` nodes based on the newly created `(:Asset)` nodes.

### 2.5 Identity Model: HID + UUID & Neo4j Indexes (§3.3.8)
- **Every Core node** SHALL have `HID` and `uuid` (`apoc.create.uuid()`).
- **HID Format**: `{TYPE}_{INDEX}_{SEQUENCE}` *(Note: §3.3.8 line 1419 displays `{TYPE}*{INDEX}*{SEQUENCE}` from markdown italics escaping, while all examples use underscores: `SYS_1.2.3_0`, `EL_1.2.3_4`, `SYS_1.2.3.4_0`, `LOS_1.2_3`.)*
- **Index (SoI membership key — canonical SoI boundary)**:
  - `(:Project)` Capability has Index = `null` (single root capability).
  - Tier-1 `(:System)` child of `(:Project)` gets next highest integer Index among sibling Tier-1 Systems, starting at `"1"`.
  - Child `(:System)` of `(:Component)` via `[:PARENTS]` gets Index = `"{parentComponent.Index}.{parentComponent.Sequence}"` (e.g., `EL_1.2.3_4` -> `SYS_1.2.3.4_0`).
  - All other nodes in an SoI inherit the root `(:System)`'s Index.
- **Sequence Number**:
  - `(:System)` always has Sequence = `"0"`.
  - All other node types get next highest integer among nodes of the same type within the same SoI sub-graph, starting at `"1"`.
- **Mandatory Neo4j Indexes (§3.3.8.2.1 & §5.6.6.7)**:
  ```cypher
  CREATE INDEX node_hid_index IF NOT EXISTS FOR (n) ON (n.HID);
  CREATE INDEX node_uuid_index IF NOT EXISTS FOR (n) ON (n.uuid);
  CREATE INDEX node_name_index IF NOT EXISTS FOR (n) ON (n.Name);
  CREATE INDEX node_type_index IF NOT EXISTS FOR (n) ON (n.TypeName);
  ```

---

## 3. Product Data (§3.1), User/Messaging (§3.2), Reference Frameworks (§3.4), Help (§3.5), Example (§3.6), Interchange (§3.7)

### 3.1 Product Data (§3.1)
- Root node `(:Product)` with properties: version number, build number, SSTPA Tools license, Release date.
- Related to open-source integrated component nodes containing at minimum: `name`, `version`, `source`, `license`.
- Read-only via GUI Gear Icon; written to Backend DB by Development Environment Software Pipeline; owned by SSTPA Tools with `OwnerEmail = "nihlo2025@proton.me"`.

### 3.2 User Data, RBAC, Onboarding & Messaging (§3.2)
- **Two account labels**: `(:User)` and `(:RootAdmin)`.
- **`(:User)` properties**:
  - `UserName` (String, set at creation)
  - `Password` (**SHA-384** cryptographic hash of user password)
  - `CreateDate` / `CreationDate` (datetime — *note SRS uses `CreateDate` in property list and `CreationDate` in description*)
  - `IsAdmin` (Boolean — only an Admin may set `IsAdmin = True`)
  - *(Note: User also supplies email for `OwnerEmail`/`CreatorEmail` mapping per §1.2.1 & §3.3.9.1)*
- **`(:RootAdmin)`**: Created at installation (Installer becomes RootAdmin); **can never be removed**; has ALL privileges of BOTH Admin AND general User; same properties as `(:User)` **omitting `IsAdmin`**.
- **RBAC rules**:
  - **General User (`IsAdmin = False`)**: Owns Core Data; can edit/commit Core Data (non-owner edits trigger ownership/change notifications); can create/delete own `(:Sandbox)`; can read/reply only to messages addressed to or sent by them; cannot edit `(:Project)` (only relate `(:System)` to it).
  - **Admin (`IsAdmin = True`)**: **Cannot own Core Data**; can ONLY edit/commit properties explicitly marked Admin-only (e.g., `TraceStatus`, `Creator`/`CreatorEmail`, `(:Project)` create/edit, user ownership reassignment) — otherwise Commit is invalid! Can enroll/disenroll `(:User)`, toggle `IsAdmin`, read/modify/delete ALL `(:Message)` nodes, access Backend server logs & telemetry.
  - **Onboarding (§3.2.1)**: Managed via Admin Tool Add-on; new user starts with zero owned data and 1 welcome message from SSTPA Tools.
  - **Disenrollment (§3 intro)**: Admin MUST transfer ownership of all data owned by disenrolled user to current user(s), transfer or export their messages, and transfer or delete all their `(:Sandbox)` sub-graphs.
- **Messaging Data Model (§3.2.4)** *(never translated to SysML/KerML)*:
  - Each `(:User)` owns 1 `(:Mailbox)` (conceptually having `(:Inbox)` and `(:Outbox)`).
  - `(:Mailbox)` properties: `MailboxID`, `Owner`, `OwnerEmail`, `UnreadCount`, `Created`, `LastTouch`.
  - `(:Message)` properties: `MessageID` / `uuid`, `Subject`, `Body`, `MessageType` (`Enum {DIRECT, CHANGE_NOTIFICATION, SYSTEM}`), `SentAt`, `ReadAt`, `DeletedAt`, `Sender`, `SenderEmail`, `Recipient`, `RecipientEmail`, `RelatedNodeHIDs`, `RelatedRelationshipTypes`, `CommitID`, `IsRead`, `IsDeleted`, `RequiresApproval` (default `False`), `ApprovalStatus` (`Enum {NOT_APPLICABLE, PENDING, APPROVED, REJECTED}`).
  - Relationships: `(:User)-[:OWNS_MAILBOX]->(:Mailbox)`, `(:Mailbox)-[:HAS_MESSAGE]->(:Message)`, `(:Message)-[:RELATES_TO]->(n)` (any Core Data node), `(:Message)-[:REPLY_TO]->(:Message)`.

### 3.3 External Reference Framework Data Models (§3.4)
- **Read-Only Enforcement (§3.4.6.3)**: Stored in a separate graph partition with `_ReadOnly: true` (per §9.2 Stage 3). Immutable to all Users and Admins via GUI/API; Backend SHALL reject any property write targeting Reference Graph nodes. Only allowed GUI/API mutation involving Reference data is creating/removing `(CoreNode)-[:REFERENCES]->(RefNode)`.
- **Common Reference Identity Properties (§3.4.5 — on EVERY Reference node)**:
  `FrameworkName`, `FrameworkVersion`, `FrameworkDomain`, `ExternalID` (unique within `FrameworkName + FrameworkVersion`), `ExternalType`, `Name`, `ShortDescription` (≤500 chars), `LongDescription`, `SourceURI`, `ImportedAt` (datetime), `LastUpdated` (datetime), `RawData` (verbatim serialized JSON/YAML), `IsDeprecated` (Bool), `IsRevoked` (Bool).

1. **MITRE ATT&CK v19.1 (§3.4.1 — STIX 2.1 JSON, Enterprise/ICS/Mobile)**:
   - Roots: `(:ATT_CK_Enterprise_19)`, `(:ATT_CK_ICS_19)`, `(:ATT_CK_Mobile_19)` -> `[:CONTAINS]` -> `(:AK_Matrix {Domain: "enterprise"|"ics"|"mobile"})`.
   - Labels (12): `(:AK_Tactic)` (`x-mitre-tactic`), `(:AK_Technique)` (`attack-pattern`), `(:AK_Mitigation)` (`course-of-action`), `(:AK_Group)` (`intrusion-set`), `(:AK_Software)` (`malware`|`tool`), `(:AK_Campaign)` (`campaign`), `(:AK_DataSource)` (`x-mitre-data-source`), `(:AK_DataComponent)` (`x-mitre-data-component`), `(:AK_DetectionStrategy)` (`x-mitre-detection-strategy`), `(:AK_Analytic)` (`x-mitre-analytic`), `(:AK_Asset)` (`x-mitre-asset`, ICS), `(:AK_Matrix)` (`x-mitre-matrix`).
   - Common `AK_*` props: `ExternalID`, `StixID`, `StixType`, `Name`, `ShortDescription`, `LongDescription`, `StixCreated`, `StixModified`, `StixVersion`, `IsDeprecated`, `IsRevoked`, `Domain`, `Platforms`, `RawData`.
   - Type-specific props: `AK_Technique` (`IsSubTechnique`, `ParentTechniqueID`, `TacticIDs`, `DetectionText`, `Permissions`, `DataSources`, `TechniqueMaturity`); `AK_Tactic` (`ShortName`, `TacticOrder`); `AK_Group` (`Aliases`, `AssociatedGroups`, `CountryCode`); `AK_Software` (`SoftwareType`, `Platforms`, `Aliases`); `AK_DetectionStrategy` (`DetectionStrategyType`, `AnalyticType`, `DataComponentRef`).
   - Relationships (12 + root `[:CONTAINS]`): `[:AK_SUBTECHNIQUE_OF]`, `[:AK_USES_TECHNIQUE]`, `[:AK_USES_SOFTWARE]`, `[:AK_MITIGATES]`, `[:AK_DETECTS]`, `[:AK_ATTRIBUTED_TO]`, `[:AK_TACTIC_CONTAINS]`, `[:AK_MATRIX_HAS_TACTIC]`, `[:AK_DETECTION_STRATEGY_FOR]`, `[:AK_ANALYTIC_FOR]`, `[:AK_DATA_COMPONENT_OF]`, `[:AK_REVOKED_BY]`.

2. **MITRE ATLAS v5.4 (§3.4.2 — `dist/ATLAS.yaml`)**:
   - Root: `(:ATLAS_5)`.
   - Labels (4): `(:AT_Tactic)` (`ExternalID`, `Name`, `ShortDescription`, `LongDescription`, `TacticOrder`), `(:AT_Technique)` (+`IsSubTechnique`, `ParentTechniqueID`, `TacticIDs`, `ATTACKReference_ID`, `ATTACKReference_URL`, `TechniqueMaturity`, `Platforms`), `(:AT_Mitigation)` (+`MLLifecycleStages`, `MitigationCategories`), `(:AT_CaseStudy)` (+`IncidentDate`, `IncidentDateGranularity`, `ReporterName`, `ReferencedTechniqueIDs`).
   - Relationships (6): `[:AT_MATRIX_HAS_TACTIC]`, `[:AT_TACTIC_CONTAINS]`, `[:AT_SUBTECHNIQUE_OF]`, `[:AT_MITIGATES]`, `[:AT_CASE_USES_TECHNIQUE]`, `[:AT_MAPS_TO_ATTACK]` (cross-framework link `(:AT_Technique)->(:AK_Technique)` by `ExternalID`).

3. **NIST SP 800-53 Rev 5.2.0 (§3.4.3 — OSCAL JSON)**:
   - Root: `(:NIST_800_53_R5)` -> `[:CONTAINS]` -> `(:NIST_Family)`.
   - Labels (3): `(:NIST_Family)` (`ExternalID`, `Name`, `FamilyCode`), `(:NIST_Control)` (`ExternalID`, `ControlID` e.g. `"AC-01"`, `Name`, `ShortDescription`, `LongDescription`, `SupplementalGuidance`, `Objectives`, `RelatedControls`, `BaselineImpact`, `Priority`, `FamilyID`, `RawData`), `(:NIST_Enhancement)` (same + `ParentControlID`).
   - Relationships (4): `(:NIST_800_53_R5)-[:CONTAINS]->(:NIST_Family)`, `[:NIST_FAMILY_CONTAINS]`, `[:NIST_CONTROL_HAS_ENHANCEMENT]`, `[:NIST_RELATED_TO]`.

4. **MITRE EMB3D (§3.4.7 — `assets/emb3d-stix-2.0.1.json`)**:
   - Root: `(:EMB3D_21)` -> `[:CONTAINS]` -> all 3 types.
   - Labels (3): `(:EMB3D_Vulnerability)` (`vulnerability`), `(:EMB3D_CourseOfAction)` (`course-of-action`), `(:EMB3D_Device)` (`x-mitre-emb3d-property`).
   - Relationships: `(:EMB3D_CourseOfAction)-[:EMB3D_MITIGATES]->(:EMB3D_Vulnerability)`, `(:EMB3D_Vulnerability)-[:EMB3D_RELATES_TO_DEVICE]->(:EMB3D_Device)`.

5. **Additional Frameworks Noted in §3 intro & §9.6**: CNSSI 1253, MITRE Cyber Survivability Attributes (CSA), MITRE Cyber Resiliency Engineering Framework (CREF) / MTR210700R1 (Strategic/Structural Design Principles, Techniques, Approaches, CSA-to-NIST & Resilience-to-CSA mappings).

6. **User-Created Reference Nodes (§3.4.4)**: `(:AK_Procedure)` — created from Core `(:Attack)` nodes, read-write to creator, follows Core HID + Common Properties, clearly marked non-authoritative.

7. **Authorized Core-to-Reference Cloning (§3.4.6.1–§3.4.6.2)**:
   - `(:Attack)` <- `(:AK_Technique)`, `(:AT_Technique)`
   - `(:Countermeasure)` <- `(:AK_Mitigation)`, `(:AK_DetectionStrategy)`, `(:AK_Analytic)`, `(:AT_Mitigation)`, `(:EMB3D_CourseOfAction)`
   - `(:SecurityControl)` <- `(:NIST_Control)`, `(:NIST_Enhancement)`
   - `(:Component)` <- `(:AK_Software)`, `(:AK_Asset)`, `(:EMB3D_Device)`
   - `(:Hazard)` <- `(:AK_Technique)`, `(:AT_Technique)`, `(:EMB3D_Vulnerability)`
   - `(:System)` <- `(:AK_Group)`, `(:AK_Campaign)`
   - **Clone behavior**: Copy `Name` (only if Core `Name` is `"New"` or `"Null"`), `ShortDescription` (only if Null), `LongDescription` (only if Null), `ExternalID` -> `ReferenceID`, `FrameworkName` -> `ReferenceFramework` *(plus `ReferenceURL` per §3.3.10.15/25)*. Create `(CoreNode)-[:REFERENCES]->(RefNode)`. Never overwrite non-null/non-default properties without explicit User authorization. Never copy `RawData`, `StixID`, `ImportedAt`, `LastUpdated`, or framework-internal IDs. Multiple `[:REFERENCES]` edges per Core node are permitted.

### 3.4 Help Data (§3.5) & FireSat Example Data (§3.6)
- **Help Data (§3.5)**: Hover Help for GUI fields/inputs, Tutorial info, SSTPA terminology definitions (accessed via Gear Icon).
- **Example Data (§3.6)**: Pre-defined projects (`Fire Sat` — expansive, deep hierarchy exemplar) using the exact Core Data schema, except `Creator` and `Owner` are permanently SSTPA Tools (ownership cannot change), while Users can freely mutate them. Backend SHALL maintain a backup copy and expose a Reset command (triggered via Gear Icon) to restore specific Example projects to default state.

### 3.5 SysML 2.0 / KerML 1.0 Interchange Data Model (§3.7)
- **Translators**: `G2M` (Graph -> SysML 2.0 / KerML 1.0 text) and `M2G` (text -> staged mutations -> Commit pipeline), both executing server-side in Backend.
- **Engineering Translation Set (§3.7.2)**:
  - **Included**: Core System Data (`:Project`, all SoIs, `:Sandbox` on request) and Example Data.
  - **Excluded**: Product/User/Messaging/Help Data; Reference Graph nodes (only Core `[:REFERENCES]` emitted as `#externalref(framework, externalId, sourceUri)`); bookkeeping props (`Owner`, `OwnerEmail`, `Creator`, `CreatorEmail`, `Created`, `LastTouch`, `VersionID`); layout/tool-state JSON (`AttackTreeJSON`, `UseCaseDiagramJSON`, `ControlStructureJSON`, `FunctionalFlowJSON`, `GoalStructure`, `MetricCacheJSON`); `SUPERSEDED`/`INVALIDATED` trace edges (unless `IncludeTraceHistory` flag set).
- **SSTPA Profile Library (§3.7.3)**: Read-only versioned KerML 1.0 package `'SSTPA Profile'` served by Backend alongside Reference Data, bound to schema `VersionID`, containing `'SSTPA Domain'`, `'SSTPA Associations'`, and `'SSTPA Metadata'` (`#capability`, `#sandbox`, `#system`, `#element`, `#environment`, `#purpose`, `#validation`, `#extend(extensionPoint)`, `#involves`, `#parents`, `#externalref(framework,externalId,sourceUri)`, `#sstpa(schemaVersion)`).
- **Identity & Determinism (§3.7.4, §3.7.7–§3.7.10)**: `Name` -> `declaredName` (unrestricted single-quoted if needed); `HID` -> unrestricted `declaredShortName`; `uuid` omitted in text (resolved by HID); `ShortDescription` -> `doc Short`; `LongDescription` -> `doc Full`; omit default-valued properties; deterministic ordering by §3.3.8.1 type order then Sequence; reject M2G attempts to set inherited Criticality/Assurance on entities with CURRENT trace; enforce tool authority (`[:AT_RELATES_TO]` only from Loss Tool; Reference Graph never writable); `AllowDelete` required to stage deletions; round-trip conformance (`M2G(G2M(g)) = ∅` and `G2M(M2G(t)) = canon(t)`) tested in CI.
- **Performance (§3.7.11)**: G2M SoI (5k nodes, 20k rels) < 2s; NODESET (200 elements) < 250ms; M2G validate (2,000 lines) < 1s; streaming responses + pagination/bounded traversal.

---

## 4. Startup Software Requirements (§4)
- Standalone desktop application (icon + CLI launchable) that serves as the user entry point (placeholder for enterprise auth post-MVP; in MVP, starts local Backend then Frontend on the same physical machine).
- SHALL present startup dialog with default SSTPA theme and startup animation.
- SHALL connect to an existing Backend or start the Backend locally (remote Backend support post-MVP).
- SHALL present a login window and verify `UserName` + `Password` (SHA-384) against Backend before launching Frontend (also supports selecting/adding User ID and entering user info before launching Frontend).
- On receiving Shutdown command from Frontend, SHALL cleanly shut down Frontend and Backend without corrupting data or killing Neo4j mid-transaction.

---

## 5. Backend Architecture, Security, API & Telemetry Requirements (§5)

### 5.1 Technology Stack & Core Constraints (§5–§5.6.5)
- **Go Backend**: Latest stable Go, `chi` router + official Neo4j Go driver, Prometheus `/metrics` instrumentation, OpenTelemetry traces/metrics/logs (`otel-collector:4317` / `4318`), Neo4j Bolt (`neo4j:7687`).
- **Database**: Latest stable **Neo4j Community Edition** (defined upgrade path to Enterprise Edition), ACID transactions, **configured to execute `CYPHER_25` scripts**, concurrent connections supported, never publicly exposed.
- **Reverse Proxy**: **Caddy** — terminates TLS (`:443`), redirects `:80 -> :443`, proxies `/api/*` to `backend:8080`, exposes Grafana dashboards during development.
- **Observability Pipeline**:
  - Go Backend -> OpenTelemetry Collector (`:4317`/`:4318`) -> **Tempo** (trace store).
  - **Prometheus** (`:9090`, internal) scrapes `backend:8080/metrics`, `otel-collector` metrics (optionally Neo4j exporter).
  - **Grafana** (`:3000`, proxied via Caddy) queries Prometheus + Tempo to correlate metrics and request traces.
- **Container Grouping Notes (§5.3, §5.5, §5.7.4)**: §5.3/§5.5 describe grouping user-facing (proxy + Grafana) and non-user-facing (DB/apps), while §5.7.4 defines the explicit 7-service Docker Compose topology below.

### 5.2 Docker Networks, Security Model & Compose Topology (§5.1–§5.2, §5.7)
- **Two Docker networks**:
  - `edge` (public-facing): `caddy` (and Grafana dashboard published through Caddy).
  - `backend` (private internal service-to-service): `caddy`, `backend`, `neo4j`, `otel-collector`, `prometheus`, `grafana`, `tempo`.
- **Port exposure defaults (§5.7.3)**:
  - Publicly exposed: ONLY Caddy `443` (and optionally `80` -> `443` redirect).
  - Internal only: `backend:8080`, `neo4j:7687`, `prometheus:9090`, `grafana:3000` (unless intentionally proxied), Tempo ports, OTel Collector ports (`4317`, `4318`).
- **Compose Services (§5.7.4)**:
  - `caddy` (`caddy:latest`, ports `80:80`, `443:443`, networks: `edge`, `backend`, `depends_on: [backend]`)
  - `backend` (`my-backend:latest`, networks: `backend`, `depends_on: [neo4j, otel-collector]`)
  - `neo4j` (`neo4j:community`, networks: `backend`, volume: `neo4j-data:/data`)
  - `otel-collector` (`otel/opentelemetry-collector:latest`, networks: `backend`)
  - `prometheus` (`prom/prometheus:latest`, networks: `backend`)
  - `tempo` (`grafana/tempo:latest`, networks: `backend`)
  - `grafana` (`grafana/grafana:latest`, networks: `backend`)
- Backend SHALL allow display and configuration of ports, configs, and volumes, and SHALL send configuration info to Frontend or Startup on connection.

### 5.3 Backend REST API Requirements (§5.6.6)
**General (§5.6.6.1)**: HTTPS only (via Caddy), JSON responses, concurrent access, all writes transactional (ACID), validation before commit, pagination + max result limits on all list endpoints.

1. **Node Retrieval (§5.6.6.2)**: Lookup by `HID`, by `uuid`, and by `type`. Responses MUST include all node properties, `HID`, `uuid`, `TypeName`, and containing SoI.
2. **Hierarchy Retrieval (§5.6.6.3)**: Full system hierarchy (`Capability -> Systems`) and parent-child System relationships, minimized payload for efficient graph rendering.
3. **Search (§5.6.6.4)**: Exact `HID`, exact `uuid`, partial `Name`, partial `ShortDescription`, node `Type` filtering. Returns node metadata, containing SoI, node type.
4. **Relationship Validation (§5.6.6.5)**: Pre-creation validation checking allowed node types, canonical rules, cardinality, SoI scoping, DAG/cycle rules; returns `{valid/invalid, reason}`.
5. **Context Retrieval (§5.6.6.6)**: Given any node, return containing `(:System)`, path within hierarchy, and parent relationships.
6. **Transactional Commit, Ownership & Notifications (§5.6.6.8, §5.6.6.8.1–2)**:
   - Every mutation is ACID; relationship creation atomic; full schema/constraint validation prior to commit.
   - Determine affected nodes = all nodes with changed properties + BOTH endpoints of any created or deleted relationship.
   - For each affected node where `currentUser != node.Owner`, generate a `CHANGE_NOTIFICATION` message to `node.Owner`'s mailbox (SHOULD aggregate multiple changes for the same Owner in one commit into one message).
   - Message MUST contain: `Subject`, `SentAt`, `Sender`, `Recipient`, `RelatedNodeHIDs`, change type summary, old owner & current owner (if ownership changed), `CommitID`.
   - Executed in the **same Neo4j transaction** as the graph mutation; message failure rolls back the entire commit.
   - Ownership change updates `Owner`, `OwnerEmail`, `LastTouch` (never `Creator`/`CreatorEmail`) and notifies prior Owner if changed by a different user.
   - **Server-side derivations inside Commit**:
     - Trace commits: assign `TraceVersion`, mark prior `(entity, State, Asset)` edge `SUPERSEDED`, recompute entity & `(:Connection)` Criticality/Assurance inheritance (§3.3.4.6.2), generate/deduplicate protection `(:Requirement)` nodes & orphan-flag stale ones (§3.3.4.6.3).
     - Node deletion: mark affected Trace edges `INVALIDATED` (§3.3.4.6.1); trigger Loss `validationFindings` update & `AttackTreeStatus = INVALIDATED` on `ERROR` findings (§3.3.10.24.1).
     - Requirement commits: compute `Orphan` and `Barren` (§3.3.4.7).
     - UseCase commits: compute `IsComplete` (§3.3.10.34).
     - Loss Tool commits: enforce exclusive write authority on `[:AT_RELATES_TO]`, validate `LossHID`/gate consistency/`SANDSequence`/mandatory reasons/DAG, increment `AttackTreeVersion`, compute `TreeIsValid`, `TreeHasRVs`, `PathCount`, `LastTreeBuild`, `MetricCacheJSON`, update `validationFindings` (§3.3.4.11, §3.3.10.24.1).
     - Admin-only & Read-only enforcement: reject non-Admin edits to Admin-only fields; reject non-Admin-only Core edits by pure Admins (`IsAdmin=True`, not `RootAdmin`); reject ALL property writes to Reference Graph nodes.
7. **Auth / Security (§5.6.6.9 & §3.2)**: User identification (`UserName` + SHA-384 `Password`), `(:RootAdmin)` bootstrap on install (cannot be deleted), role distinction (`User`, `Admin`, `RootAdmin`), placeholder for enterprise RBAC post-MVP.
8. **External Reference Framework API (§5.6.6.10, §5.6.6.11.1)**: Transactional endpoints for import, retrieval, search, navigation, inspection, and `[:REFERENCES]` assignment/cloning.
9. **Messaging API (§5.6.6.11)**:
   - `GET /api/messages` (returns subject, datetime, HID summary, sender, message type, read/unread; supports sort by `subject`, `datetime`, `HID`, `sender` in `asc`/`desc`)
   - `GET /api/messages/{messageId}` (full body + related HIDs + reply chain)
   - `POST /api/messages`
   - `POST /api/messages/{messageId}/reply`
   - `POST /api/messages/{messageId}/read`
   - `DELETE /api/messages/{messageId}`
   - `GET /api/messages/unread-count`
10. **Model Translation API (§5.6.6.12)**:
    - `GET /api/model/sysml?scope={CAPABILITY|SOI|NODESET}&soi={HID}&nodes={HIDs}`
    - `GET /api/model/kerml?scope={CAPABILITY|SOI|NODESET}&soi={HID}&nodes={HIDs}`
    - `GET /api/model/profile`
    - `POST /api/model/validate` body: `{language, text, soiHID, toolID, allowDelete}` (read-only; returns diagnostics + staged change-set summary)
    - `POST /api/model/commit` body: `{language, text, soiHID, toolID, allowDelete}` (executes through standard ACID Commit + notification pipeline)
    - Capability-discovery flags (§6.4): `model.translate.read`, `model.translate.write`, `model.profile.read`.

### 5.4 Request & Telemetry Flow (§5.7.5)
1. Client HTTPS -> Caddy TLS termination -> `backend:8080` -> Backend authenticates -> starts OTel span -> opens Neo4j tx -> commits/rolls back -> JSON response -> Caddy HTTPS response.
2. Backend records request counter + latency histogram (scraped by Prometheus `/metrics`) and emits OTel spans -> OTel Collector -> Tempo; Grafana queries both Prometheus & Tempo.

---

## 6. Development Pipeline (§8) & Sustainment Environment (§9)

### 6.1 Development Pipeline (§8 & §9.7)
- **Output**: SSTPA Tools Installer (for air-gapped Windows 11 Enterprise; also Mac/Linux in MVP per §2).
- **Platform**: Linux Ubuntu Studio 25.04 (KDE Plasma 6.3.4, Qt 6.8.3, Kernel 6.14.0-27-generic, Wayland, 28× i7-14700K, 31.1 GiB RAM).
- **Pipeline capabilities**: Build, integrate, test (including G2M/M2G round-trip conformance tests per §3.7.10), commit to GitHub on test pass, produce error report on failure, write Product Data to Backend DB (§3.1).
- **Mandatory Reference Data Load Build Step (§9.7)** (before Backend integration tests):
  1. Verify valid `sstpa-ref-data-*.tar.gz` exists in artifacts directory.
  2. Verify SHA-256 checksum.
  3. Extract Cypher load script and execute against build-time Neo4j instance (idempotent via `MERGE`).
  4. Verify post-load node counts match the artifact `validation-report.json`. Fail build on any mismatch/error.

### 6.2 Sustainment Environment (§9.1–§9.6)
Offline development-system toolchain (**Python >= 3.12**; never runs on deployed systems; zero internet access after Stage 1). Required libraries: `stix2`, `pyyaml`, `jsonschema`, `neo4j`, stdlib `hashlib`, `argparse`, `logging`.
- **CLI contract**: Every stage tool accepts `--input`, `--output`, `--version`, `--dry-run`, exits `0` on success / non-zero on failure, writes structured JSON logs. Orchestrator `sstpa-ref-pipeline` accepts a YAML config, runs all stages sequentially, halts immediately on failure with summary, records execution log in bundle.

#### 5-Stage Pipeline (`Acquisition -> Normalize -> Transform -> Validate -> Package`)
1. **Stage 1 — `sstpa-ref-acquire` (only online stage)**:
   - Fetch pinned tags/commits into `ref-archive/YYYY-MM-DD-vN/`, compute SHA-256 per file, write `acquisition-manifest.json` (source URL, version/commit, path, SHA-256, timestamp, license).
   - **Source File Manifest (§9.3)**:
     - ATT&CK Enterprise: `mitre-attack/attack-stix-data` -> `enterprise-attack/enterprise-attack-{V}.json` (Git tag, e.g. `v19.1`)
     - ATT&CK ICS: `mitre-attack/attack-stix-data` -> `ics-attack/ics-attack-{V}.json` (Git tag)
     - ATT&CK Mobile: `mitre-attack/attack-stix-data` -> `mobile-attack/mobile-attack-{V}.json` (Git tag)
     - ATLAS: `mitre-atlas/atlas-data` -> `dist/ATLAS.yaml` (Git tag, e.g. v5.4)
     - NIST 800-53 Rev 5: `usnistgov/oscal-content` -> `nist.gov/SP800-53/rev5/json/NIST_SP-800-53_rev5_catalog.json` (Git commit hash)
     - EMB3D: `mitre/emb3d` -> `assets/emb3d-stix-2.0.1.json` (Git tag)
   - Also required by §9.6: ingest/normalize/import MITRE CREF, MITRE CSA, MTR210700R1 (and successors), CSA-to-NIST & Resilience-to-CSA mappings.
2. **Stage 2 — `sstpa-ref-normalize`**:
   - Parses STIX 2.1 (`stix2`), ATLAS YAML (`pyyaml`), OSCAL JSON into Intermediate Normalized Form (INF) JSON schemas (`SSTPA-INF-ATT_CK-1.0`, `SSTPA-INF-ATLAS-1.0`, `SSTPA-INF-NIST-1.0`) validated via `jsonschema`.
   - Filters `revoked=True` / `x_mitre_deprecated=True` into separate deprecated archive (not active INF).
   - Outputs `inf/attck-{enterprise|ics|mobile}-{V}.json`, `inf/atlas-{V}.json`, `inf/nist-800-53-r5.json`, plus `normalization-report.json`.
3. **Stage 3 — `sstpa-ref-transform`**:
   - Generates idempotent Cypher script `graph/sstpa-ref-load-YYYY-MM-DD-vN.cypher` using `MERGE (n:Label {ExternalID, FrameworkName, FrameworkVersion})`, sets `_ReadOnly = true`, creates framework roots, edges (`MATCH + MERGE`), cross-framework `[:AT_MAPS_TO_ATTACK]` edges, header with attribution/manifest, and suffix count-verification query, plus `transform-report.json`.
4. **Stage 4 — `sstpa-ref-validate`**:
   - Spins up throwaway Neo4j Docker container, loads Cypher script, asserts: domain counts match INF (`AK_Technique`, `AK_Tactic`, `AT_Technique`, `NIST_Control` ~1000+); non-null `ExternalID`/`Name`/`LongDescription` on `AK_Technique` and `ExternalID`/`ControlID`/`LongDescription` on `NIST_Control`; all `[:AK_TACTIC_CONTAINS]` and `[:AT_MAPS_TO_ATTACK]` endpoints valid; zero nodes missing `_ReadOnly` or having `_ReadOnly = false`; zero null `ExternalID`/`FrameworkVersion`; zero duplicate `(ExternalID, FrameworkName, FrameworkVersion)`.
   - Writes `validation/sstpa-ref-validate-report-YYYY-MM-DD-vN.json`, tears down throwaway container, sets pipeline status `VALIDATED: PASS` or `FAIL`.
5. **Stage 5 — `sstpa-ref-package`**:
   - Requires `VALIDATED: PASS`. Bundles into `sstpa-ref-data-YYYY-MM-DD-vN.tar.gz`: load `.cypher`, `acquisition-manifest.json`, `normalization-report.json`, `transform-report.json`, `validation-report.json`.
   - Produces companion `.sha256`, copies to Dev Pipeline artifacts directory, writes Release Note.

#### Sustainment Trigger Policy (§9.4) & License Compliance (§9.5)
- **Triggers**: New ATT&CK release (Apr/Oct), new ATLAS release, NIST OSCAL SP 800-53r5 update, new EMB3D version, or Reference Graph defect (otherwise requires Dev Lead authorization). Artifact version format: `YYYY-MM-DD-vN`.
- **License Preservation**: Every source property MUST be preserved verbatim in `RawData`.
- **Mandatory Attribution Strings** (in generated Cypher header & Release Note):
  - **ATT&CK**: `"This product uses the MITRE ATT&CK framework. ATT&CK is a registered trademark and copyright of The MITRE Corporation. Licensed under CC BY 4.0."`
  - **ATLAS**: `"This product uses MITRE ATLAS. Copyright 2023-2026 The MITRE Corporation. Licensed under Apache 2.0."`
  - **NIST SP 800-53**: `"This product incorporates NIST SP 800-53 Rev 5 content. NIST-authored material is in the public domain. Attribution: National Institute of Standards and Technology, U.S. Department of Commerce."`
  - **EMB3D**: `"This product uses MITRE EMB3D. Copyright 2024 The MITRE Corporation. Licensed under Apache 2.0."`
