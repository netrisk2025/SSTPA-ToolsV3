# SSTPA Tools V3 — Master Architecture & Interface Contracts

Authoritative sources:
- `docs/spec/01-backend-data-model-part1.md` (SRS V7 §§1–5, 8–9)
- `docs/spec/03-frontend-17-tools-part1.md` (SRS V7 §§6.1–6.5.9)
- `docs/spec/03-frontend-17-tools-part2.md` (SRS V7 §§6.5.10–6.5.17 incl. Oct 4 2026 Amendments)
- `/home/netrisk/Projects/SSTPA Tools/SSTPA Tool SRS V7.md` §3.7 (SysML 2.0 / KerML 1.0 Interchange)

## 1. Non-Negotiable Principles
1. **Zero V2 Code Reuse**: Clean-slate implementation from SRS V7 only.
2. **Native SysML v2 / KerML 1.0 Presentation**: Every Add-on Tool presents graph elements directly using SysML 2.0 / KerML 1.0 graphical compartments, keywords (`«part» #element`, `«port»`, `«action»`, `«state»`, `«requirement»`, `«use case»`, `«feature : Asset»`, `«feature : Attack»`, `«connector : AtSand»`, `#externalref`), and live textual notation—never paraphrased/interpreted abstractions. (Goal Keeper uses GSN Community Standard v3 core notation on its canvas and exposes its KerML/SysML equivalent via an on-demand View-menu dialog per §6.5.11.27.)
3. **Apple-Style Unified Workspace**: Single cohesive macOS-inspired desktop workspace (unified toolbar, collapsible SoI/tool sidebar, multi-tab + split-pane + optional pop-out document canvas, collapsible Inspector/Data Drawer, collapsible SysML v2 / KerML 1.0 Model Text Panel). Light & Dark modes, zero AI slop, concise copy.
4. **Dual-Driver ACID Store**: Backend implements `GraphStore` for both production **Neo4j CE (Cypher 25)** and hermetic **in-memory ACID GraphStore** (`STORE_DRIVER=neo4j|memory`), sharing 100% of validation, derivation, auth, G2M/M2G, and HTTP routes.

## 2. Canonical REST API Contract (Backend `:8080`, proxied at `/api/*`)

All responses are JSON (except `/api/model/sysml`, `/api/model/kerml`, `/api/model/profile`, `/metrics`, and export downloads). Errors use:
```json
{ "error": { "code": "VALIDATION_ERROR", "message": "...", "ruleId": "...", "details": [] } }
```

### Health, Capabilities & Product
- `GET /api/health` → `{ status, storeDriver, neo4jVersion, schemaVersion, uptimeSeconds, nodeCounts, activeSessions, lastBackup }`
- `GET /api/capabilities` → `{ apiVersion: "3.0.0", schemaVersion: "7.0", features: { "model.translate.read": true, "model.translate.write": true, "model.profile.read": true, "loss.elk": true, "loss.scenario": true, "controls.cnssi1253": true, "controls.cref": true, "controls.csa": true, "reference.read": true, "example.reset": true } }`
- `GET /api/product` → Product Data (`(:Product)` version, build, releaseDate, license, thirdPartyComponents[])
- `GET /api/help` → Help Data (terminology definitions, hover help, methodology quick reference)
- `POST /api/example/reset` → Reset FireSat example project to clean baseline (returns counts)
- `GET /metrics` → Prometheus metrics

### Auth & Session (SHA-384 Password Hashing, Bearer Token)
- `GET /api/auth/bootstrap-status` → `{ needsRootAdmin: bool }`
- `POST /api/auth/bootstrap` → `{ userName, displayName, email, password }` (only when no `RootAdmin` exists)
- `POST /api/auth/login` → `{ userName, password }` → `{ token, user: { uuid, userName, displayName, email, role: "USER"|"ADMIN"|"ROOT_ADMIN", isAdmin } }`
- `POST /api/auth/logout`
- `GET /api/auth/me` → current user profile & permissions

### Graph Retrieval, Hierarchy, Search & Context
- `GET /api/hierarchy?scope=hierarchy|primary|full&includeSandboxes=true` → `{ project, systems, sandboxes, nodes, relationships }`
- `GET /api/soi/{hid}/graph?depth=2&limit=5000&offset=0` → `{ soi, nodes, relationships, totalNodes }`
- `GET /api/nodes/{id}` (resolves by `HID` or `uuid`) → `{ node, soiHID, incoming, outgoing }`
- `GET /api/nodes?type={Label}&soi={HID}&limit=200&offset=0` → `{ items, total }`
- `GET /api/search?q={query}&type={Label}&soi={HID}&exact=false&limit=100&offset=0` → `{ items, total }`
- `GET /api/context/{id}` → `{ node, soi, pathToRoot, parents }`
- `POST /api/relationships/validate` → `{ sourceId, targetId, type, properties, toolId }` → `{ valid, reason, ruleId }`

### Single ACID Commit Pipeline
- `POST /api/commit`
  ```json
  {
    "toolId": "sstpa.main",
    "soiHID": "SYS_1.1.2_0",
    "expectedVersion": null,
    "dryRun": false,
    "createNodes": [{ "tempId": "$1", "label": "Component", "parentId": "SYS_1.1.2_0", "parentRelType": "HAS_ELEMENT", "properties": { "Name": "..." } }],
    "updateNodes": [{ "id": "EL_1.1.2_1", "properties": { "Name": "..." }, "newOwnerUserName": null }],
    "deleteNodes": [{ "id": "EL_1.1.2_9", "confirmOrphans": true }],
    "createRelationships": [{ "sourceId": "...", "targetId": "...", "type": "...", "properties": {} }],
    "updateRelationships": [{ "id": "...", "properties": {} }],
    "deleteRelationships": [{ "id": "..." }]
  }
  ```
  Response:
  ```json
  {
    "commitId": "uuid",
    "createdNodes": [{ "tempId": "$1", "hid": "...", "uuid": "...", "node": {} }],
    "updatedNodes": [],
    "deletedNodeHIDs": [],
    "createdRelationships": [],
    "updatedRelationships": [],
    "deletedRelationshipIds": [],
    "derivedChanges": { "requirementsCreated": 0, "requirementsOrphaned": 0, "entitiesRecomputed": 0, "lossesInvalidated": [] },
    "notifications": { "messagesGenerated": 0, "recipients": [] },
    "warnings": []
  }
  ```

### Trace Tool Endpoints
- `GET /api/trace/matrix?soi={HID}&asset={HID}` → `{ asset, states, entities, cells, status, readiness }`
- `GET /api/trace/criticality?soi={HID}` → per-entity criticality provenance across all Assets
- `POST /api/trace/commit` → 6-phase atomic trace commit (supersede, create, OR-union/MAX inherit, Connection inherit, Protection Req gen/orphan, notifications)
- `POST /api/trace/acknowledge` → `{ relationshipId }` (sets `AcknowledgedInvalidation = true`)

### Loss Tool Endpoints (`toolId: "sstpa.loss"` exclusive for `AT_RELATES_TO`)
- `GET /api/loss/{lossId}/tree` → `{ loss, asset, environment, nodes, edges, view, snapshot, findings, capacity, metrics, rootGoal }`
- `POST /api/loss/{lossId}/autobuild` → builds/rebuilds T0..T6+ DAG, validates capacity (warn 800/16/40, reject 1000/20/50), computes exact paths & metrics
- `POST /api/loss/{lossId}/validate` → reconciles live graph against `validationSnapshot`, returns 14 finding types & updates `AttackTreeStatus`
- `GET /api/loss/{lossId}/paths?page=1&pageSize=100&sortBy=metric0&order=asc&filter=all` → `{ totalExact, rvCountExact, truncated, maxMaterialized: 10000, saturated, paths: [] }`
- `POST /api/loss/{lossId}/commit` → optimistic-locking (`expectedVersion`) atomic commit of `AT_RELATES_TO` edges, inline Attacks/Countermeasures/DerivedAssets, `MetricDefinitionsJSON`, `AnalysisProfileJSON`, and `AttackTreeJSON` (`lossToolView` + refreshed `validationSnapshot`)

### Goal Keeper Endpoints
- `GET /api/goalkeeper/list?soi={HID}` → all root Goal Structures in SoI with Asset/Loss/status summary
- `GET /api/goalkeeper/{rootGoalId}` → `{ rootGoal, nodes, edges, evidence, goalStructure, validation }`
- `POST /api/goalkeeper/{rootGoalId}/validate` → GSN v3 structural & evidence findings

### Controls Tool Endpoints
- `GET /api/controls/baseline?soi={HID}` → active `(:ControlsBaseline)` + parsed `ControlsBaselineJSON` + mapped Core Controls
- `POST /api/controls/baseline/generate` → `{ soiHID, confidentialityImpact, integrityImpact, availabilityImpact, categorizationRationale, overlayIds, overlayRationale, selectedCSA, survivabilityRationale, selectedPrinciples, selectedTechniques, selectedApproaches, resilienceRationale }` (8-step CNSSI 1253 + 5-source union)
- `POST /api/controls/baseline/expand` → expands CSA & CREF Approaches to NIST 800-53 controls
- `POST /api/controls/baseline/commit` → validates tailoring rationales, saves `ControlsBaselineJSON`, maps/creates `(:SecurityControl)` and `(:Requirement)` nodes atomically

### Reference Data Endpoints (Strictly Read-Only Partition)
- `GET /api/reference/frameworks` → list of loaded frameworks (`ATT&CK`, `ATLAS`, `NIST_800_53_R5`, `EMB3D`, `CREF`, `CSA`, `CNSSI_1253`) + counts & license attributions
- `GET /api/reference/nodes?framework={name}&type={Label}&parentId={id}&q={query}&limit=100&offset=0`
- `GET /api/reference/nodes/{externalId}?framework={name}` → full node + related reference edges
- `POST /api/reference/clone` → `{ targetNodeId, refFramework, refExternalId, createNewCoreLabel, parentId, overwriteNonNull }` (creates `[:REFERENCES]` and optional clone-and-own Core node)

### Reports Endpoints
- `GET /api/reports/types` → catalog of all built-in + RMF/CSA/Resilience reports
- `POST /api/reports/generate` → `{ soiHID, reportType, format: "md"|"txt"|"html"|"docx", includeModelAppendix: bool }`

### Messaging Endpoints (§5.6.6.11)
- `GET /api/messages?sortBy=datetime&order=desc&type=&unreadOnly=false`
- `GET /api/messages/unread-count`
- `GET /api/messages/{messageId}`
- `POST /api/messages`
- `POST /api/messages/{messageId}/reply`
- `POST /api/messages/{messageId}/read`
- `DELETE /api/messages/{messageId}`

### Admin Endpoints (Strict `ADMIN`/`ROOT_ADMIN` RBAC)
- `GET /api/admin/users?showDisenrolled=false&role=&status=&q=&page=1&pageSize=50`
- `POST /api/admin/users` (new `ADMIN` requires `adminPassword` re-auth)
- `PATCH /api/admin/users/{userName}` (edit/suspend/reinstate/reset-password; `ROOT_ADMIN` rules enforced)
- `POST /api/admin/users/{userName}/disenroll` (enforces 0 owned Core nodes, 0 Sandboxes, message disposition)
- `GET /api/admin/users/{userName}/owned-summary`
- `POST /api/admin/transfer-ownership` (destination MUST be active `USER`)
- `GET /api/admin/messages?userName=...&showDeleted=false`
- `POST /api/admin/messages/{messageId}/transfer`
- `POST /api/admin/messages/{messageId}/restore`
- `DELETE /api/admin/messages/{messageId}?hard=true` (`hard=true` requires `ROOT_ADMIN`)
- `GET /api/admin/sandboxes?userName=...`
- `POST /api/admin/sandboxes/{hid}/transfer`
- `DELETE /api/admin/sandboxes/{hid}`
- `GET /api/admin/status`

### SysML 2.0 / KerML 1.0 Model Translation Endpoints (§5.6.6.12)
- `GET /api/model/sysml?scope=SOI|CAPABILITY|NODESET&soi={HID}&nodes={HID1,HID2}`
- `GET /api/model/kerml?scope=SOI|CAPABILITY|NODESET&soi={HID}&nodes={HID1,HID2}&includeTraceHistory=false`
- `GET /api/model/profile`
- `POST /api/model/validate` → `{ language: "SYSML"|"KERML", text, soiHID, toolId, allowDelete }` → `{ valid, diagnostics: [{ line, col, ruleId, severity, message, excerpt }], diffSummary }`
- `POST /api/model/commit` → `{ language, text, soiHID, toolId, allowDelete }` → standard Commit response

## 3. Canonical Tool Manifest IDs (All 17 Add-on Tools)

| # | ToolID | Slug | Name | Group | ModelTextLanguages |
|---|---|---|---|---|---|
| 1 | `sstpa.navigator` | `navigator` | Navigator | Explore | `["SYSML","KERML"]` (RO) |
| 2 | `sstpa.requirements` | `requirements` | Requirements | Spec | `["SYSML"]` (RW) |
| 3 | `sstpa.usecase` | `usecase` | Use-Case | Spec | `["SYSML"]` (RW) |
| 4 | `sstpa.state` | `state` | State | Spec | `["SYSML"]` (RW) |
| 5 | `sstpa.flow` | `flow` | Flow | Spec | `["SYSML","KERML"]` (RW) |
| 6 | `sstpa.connection` | `connection` | Connection | Spec | `["SYSML"]` (RW) |
| 7 | `sstpa.assets` | `assets` | Asset Manager | Security | `["KERML"]` (RW) |
| 8 | `sstpa.context` | `context` | Context | Security | `["SYSML","KERML"]` (RW) |
| 9 | `sstpa.trace` | `trace` | Trace | Security | `["KERML"]` (RO) |
| 10 | `sstpa.attack` | `attack` | Attack | Security | `["KERML"]` (RW) |
| 11 | `sstpa.loss` | `loss` | Loss | Security | `["KERML"]` (RW) |
| 12 | `sstpa.controls` | `controls` | Controls | Security | `["KERML"]` (RW) |
| 13 | `sstpa.reference` | `reference` | Reference | Security | `["KERML"]` (RO) |
| 14 | `sstpa.goalkeeper` | `goalkeeper` | Goal Keeper | Assurance | `[]` (on-demand dialog per §6.5.11.27) |
| 15 | `sstpa.reports` | `reports` | Reports | Assurance | `["SYSML","KERML"]` (RO) |
| 16 | `sstpa.messagecenter` | `messagecenter` | Message Center | Stewardship | `[]` |
| 17 | `sstpa.admin` | `admin` | Admin | Stewardship | `[]` |
