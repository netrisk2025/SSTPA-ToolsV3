# SSTPA Tool SRS V7 — Section 6 Complete Inventory & Functional Specification (Part 1 of 2: §6.1–§6.4 & Tools §6.5.1–§6.5.9)

Source read in full: `/home/netrisk/Projects/SSTPA Tools/SSTPA Tool SRS V7.md`, lines 4405–16404 (end of Section 6; Section 7 begins at line 16405). Zero V2 source files were read.

---

## 1. Main Window & Frontend Foundation (§6.1–§6.3)

### §6.1 Frontend UI Tech Stack
- **Core:** Tauri, React, TypeScript, Vite, Tailwind CSS.
- **UI Behavior:** Headless UI or Radix primitives style component approach; Framer Motion for expand/collapse and drawer animations.
- **Data/State:** Zustand (UI state), TanStack Query (Backend fetch/mutate/cache).
- **Large-list Performance:** `react-virtual` for long nested card sections.
- **Graph Visualization:** Cytoscape.js (`cytoscape`, `react-cytoscapejs`, `cytoscape-fcose`, optional dagre-style, `cytoscape-cose-bilkent`) for SoI graph selection popup. **Constraint:** Do NOT use the graph library for the main editor surface. *(Oct 4 2026 Amendment §6.5.10.22.32 also removes `cytoscape-svg` in favor of a custom serializer for Navigator/State/Requirements/Flow SVG export, and uses a locally packaged ELK Layered worker for Loss Tool and Goal Keeper Tool.)*
- **Optional Effects:** Plain CSS for restrained translucent surfaces, engraved border treatments, drafting-grid background cues, and reduced-motion-compatible transitions.
- **AG Grid:** Used **only** for Requirements Traceability Matrix, search results, and report tabulations.

### §6.2 GUI Overview & Styling
- Standalone desktop app branded **"SSTPA Tools"**; single main window with Add-on Tools executing in resizable pop-up windows; commits to Backend **only** after explicit Commit confirmation dialog.
- **Stylesheet (`sstpa-default.css`):** Single default stylesheet shared by GUI and all Add-on Tool shells, with user-selectable alternate styles. Defines shared design tokens for: color, typography, spacing, borders, radius, shadow, motion, panel layout, drawer layout, graph/diagram styling, node type visualization, alert states, accessibility states.
- **Typography (§6.2.2.1):** Free and open-source fonts bundled for air-gapped deployments (platform fallbacks allowed; no commercial fonts):
  - **Source Sans 3** — primary UI text
  - **Cormorant SC** — branding and major headings
  - **JetBrains Mono** — technical identifiers and Backend connection status

### §6.3 SSTPA GUI Main Window (4 Panels + Data Drawer)

1. **Branding Panel (§6.3.1):**
   - Strongest expression of visual identity: logo palette, deep navy typography, ivory surface, restrained Art Nouveau border framing; no high-saturation neon.
   - **Left:** SSTPA Menu bar Logo.
   - **Center:** `"SSTPA Tools"` name and version.
   - **Right:** Backend status (IP, port, connection status in smaller monospaced font — JetBrains Mono preferred / contrasting color), current User name, mail icon titled **"Message Center"** (with unread indicator per §6.5.14), and **Gear icon** (change Style, display license — including third-party license viewer & ELK covered-source links per §6.5.10.22.29 — and system version info). Hosts Add-on Tool icons to the left of the Gear icon.

2. **Control Panel (§6.3.2):**
   - Located below Branding Panel. Remains visible and accessible even when the GUI Data Drawer is open.
   - Contains Add-on Tool icons left-to-right full width (Navigator Tool button is 2× width in upper-left per §6.5.1.1; Admin Tool button visible only to `ADMIN`/`ROOT_ADMIN` per §6.5.15.3).
   - Far-right: red power icon for **"Shutdown"** with visual separation via icon scaling.
   - Add-on Tool pop-up windows are resizable, show SSTPA Menu bar Logo below banner bar on the left, and receive active Data Drawer status and current node as launch input.
   - Clicking an unimplemented item/icon triggers an **"Under Construction"** alert dialog (construction icon + `"OK"` button).

3. **System of Interest (SoI) Panel (§6.3.3):**
   - Below Control Panel. **Read-only** display (updates after Data Drawer commit).
   - If no SoI selected: displays `(:Project)` and top-center `"Select a System of Interest"`.
   - Displays current SoI properties: `HID`, `Name`, `ShortDescription`.
   - **"Edit" icon:** opens all SoI system properties in the Data Drawer.
   - **Hierarchy Navigation:** displays icons for all Children of current SoI (click makes child the new SoI) and an **up-pointing arrow icon** (click navigates to parent as new SoI).

4. **Main Panel (§6.3.4):**
   - Hierarchical single-window card interface with progressive disclosure (NO graph canvas). Architectural drafting-card styling: ivory surfaces, navy linework, restrained double-line borders, subtle inset highlights; ornamentation restricted to borders, section dividers, badges, corner treatments.
   - **10 Collapsible Primary Node Type Sections (§6.3.4.2):** `Environment`, `Connection`, `Interface`, `Function`, `Element`, `Purpose`, `State`, `Views`, `Asset`, `Security`. Expanding `Security` discloses related `(:SecurityControl)` and `(:Countermeasure)` nodes via relationship groups. Each section displays type name, count, **Add** button, and expand/collapse.
   - **Primary Entity Cards (§6.3.4.3):** Header shows `HID`, `Name`, `ShortDescription`, Node Type badge; actions: Expand/Collapse, Edit (opens Data Drawer), Delete (with confirmation).
   - **Nested Relationship Groups (§6.3.4.4):** On expand, displays outgoing relationship groups with relationship name, count, collapsible toggle, **Add** (create new related node), and **Associate** (link existing node). For `(:State)` cards, `TRANSITIONS_TO` group visually distinguishes `TransitionKind` (`FUNCTIONAL`, `COUNTERMEASURE_REQUIRED`, `BOTH`).
   - **Secondary & Tertiary Cards (§6.3.4.5):** Recursive expansion to all supported hierarchy levels.
   - **Repeated Entity Representation (§6.3.4.6):** Entities related to multiple parents may appear multiple times; all instances reference the single underlying node (`HID` + `uuid`), editing any updates the single node, and each displays its `HID`.
   - **Visual Density Controls (§6.3.4.7):** Expand/collapse at all levels, lazy loading or virtualization (`react-virtual`), counts on collapsed sections.
   - **Node Deletion (§6.3.4.8):** Alert/confirm pattern. For nodes other than `(:System)` or a `(:Component)` parenting a `(:System)`, identifies all SoI nodes orphaned by deletion; if any exist, warns: `"WARNING: Cancel and Re-Associate the Following Nodes or They will be Deleted"`. Never auto-cascades outside current SoI. Deleting `(:System)` requires explicit confirmation and preview.

5. **Main Panel Data Drawer (§6.3.5):**
   - Right-side single edit surface styled as a precision engineering folio (Art Nouveau frame, ivory surface, navy typography, no decorative effects inside editable fields).
   - **General Behavior (§6.3.5.2):** Slides from right without obscuring/deactivating Branding or Control Panels. Strictly **one** Data Drawer open at a time (cannot open another while open; opening a new node replaces content). Exited via **Commit**, **Cancel**, or **Close (X)** without save.
   - **Header (§6.3.5.3):** Node Type, Node Name, HID; Commit, Cancel, Close (X) buttons.
   - **Property Groups (§6.3.5.4):** Collapsible vertical groups (`Common Properties`, `Type-specific Properties`); only editable fields editable; empty values displayed as `"Null"`.
   - **Relationship Groups (§6.3.5.5):** Below type-specific properties; lists related nodes (`HID`, `Name`, `ShortDescription`) with **Add**, **Associate**, **Remove relationship**. For `(:State)-[:TRANSITIONS_TO]->(:State)`, displays `TransitionKind`, `Trigger`, `GuardCondition`, `Rationale`, and Countermeasure HID/uuid traceability fields. Selecting Add/Create related node shows a Commit dialog for current drawer first (Cancel cancels the Add/Create). Removing a relationship checks orphan impact: if target would be orphaned, treated as deleted node subject to orphan alert/confirm before Commit.
   - **Staged Editing, Validation & Ownership Notifications (§6.3.5.6–7):** All edits staged in drawer; validated via Backend API before commit; persisted only after Commit confirmation. Frontend submits staged delta; Backend authoritatively computes affected owners and generates notification messages. Confirmation dialog SHOULD display notice when modifying nodes owned by another user. Commit response SHOULD summarize: nodes changed, relationships changed, messages generated, recipients notified. If owner notification generation fails, the **entire commit fails** and no staged changes are treated as committed.
   - **Navigation (§6.3.5.8):** Supports breadcrumb/navigation between related nodes **within** the current SoI. For out-of-SoI related nodes (e.g., `(:Interface)`/`(:Component)` cross-SoI links), attempting edit displays Alert: `"Navigate to: " + n.HID + " to edit"` with a copy-HID icon for pasting into the Navigator Tool.

---

## 2. Add-on Tool Extension Architecture (§6.4)

### Manifest Contract (§6.4)
GUI discovers tools dynamically from registered manifests at startup and renders Control Panel buttons, menus, and Data Drawer launch actions without GUI source changes. Supports install/enable/disable/remove via manifest registration. Tools version independently if Tool API version is compatible.

**Manifest Schema Fields (14):**
- `ToolID` (e.g., `"sstpa.requirements"`, `"sstpa.loss"`)
- `ToolName`, `ToolVersion`, `ToolType` (e.g., `"GRAPH_ANALYSIS"`)
- `ModelTextLanguages`: array of `"SYSML"` and/or `"KERML"`, or `[]` for no Model Text Panel (Message Center, Admin Tool)
- `LaunchLocation`: e.g., `["CONTROL_PANEL", "DATA_DRAWER"]`
- `SupportedNodeContexts`: array of Core/Tool node labels
- `RequiredBackendCapabilities`: array of Backend capability keys checked against the Backend capability-discovery endpoint (API versions, endpoint availability, schema version, feature flags); unavailable capability marks tool unavailable with reason
- `RequiredPermissions`
- `MutatesData` (Boolean), `ChangesCurrentSoI` (Boolean)
- `SupportedExportFormats` (e.g., `["PNG", "SVG", "SYSML", "KERML"]`)
- `MinimumSRSVersion`, `ToolEntryPoint`

### Launch Context & Cross-Tool Focus
Each Add-on Tool receives a **Tool Launch Context** object containing:
1. Current User identity
2. Current SoI `HID` and `uuid`
3. Active Data Drawer node `HID` and `uuid`, if any
4. Launch mode
5. Backend API base URL
6. Read-only or edit-authorized status
7. Active GUI theme token set

*(Note: SRS §6 does not literally name a property `focusHid`; it models invoking/cross-tool node focus via the Launch Context's active Data Drawer node `HID`/`uuid` + launch mode, which cross-tool launchers across Context/State/Trace/Loss/Attack/Goal Keeper/Asset Manager pass to focus/highlight specific target nodes—such as a State, Environment, Asset, Loss, Derived Asset, Entity, or Root Goal—without changing the current SoI.)*

### Authority & Common Shell (§6.4 & §6.4.1)
- Add-on Tools **never** access Neo4j directly; all reads, validations, mutations, and commits pass through GUI → Backend API using staged-edit + Commit confirmation.
- Backend remains authoritative for schema/relationship validation, SoI boundary enforcement, HID/uuid assignment, ownership/notifications, ACID transactions, recursive traversal bounds, and duplicate relationship prevention. Tools cannot introduce unapproved Core Data labels, relationship types, or directions.
- **Common Shell Components:** title/header, current SoI display, invoking node display (when applicable), Commit/Cancel/Close controls, error display, Backend validation result display, active theme styling (`sstpa-default.css` + graph tokens), telemetry hooks, and Model Text Panel (when `ModelTextLanguages` is non-empty).
- **Visual Rules (§6.4.1):** Semantic distinction via shape, color, stroke, line style, label treatment only; **no** decorative Art Nouveau ornamentation inside graph nodes (allowed on frames, legends, side panels, headers). Preserve focus indicators, reduced-motion, and accessibility.

### Model Text Panel (§6.4.2)
Included automatically by the common shell for any tool declaring non-empty `ModelTextLanguages` *(superseded for Goal Keeper by §6.5.11.27, which uses an on-demand View-menu dialog instead of a docked panel)*:
- **Layout:** Docked right edge, collapsible to labeled tab, resizable; collapse state and width persist per tool per User. Language selector shown if both `SYSML` and `KERML` declared; default follows selected node's Model Domain (§3.3.3).
- **Content & Sync:** Displays G2M output (§3.7.5–3.7.8) for primary diagram scope (default) or Selection Scope toggle. Bidirectional selection sync (canvas element ↔ text cursor/range). Monospace font (JetBrains Mono) with keyword highlighting and theme tokens.
- **Editing:** Read-only by default. Edit toggle enabled ONLY if Launch Context grants edit auth AND Backend advertises `model.translate.write`. **Mutual exclusion:** entering text Edit mode freezes canvas staging and vice versa; a single Commit NEVER merges canvas-staged and text-staged changes. Debounced validation via `POST /api/model/validate` with inline line/col diagnostics + rule ID. Commit executes `POST /api/model/commit` via standard staged-diff confirmation, enforcing M2G tool-authority rules (§3.7.9).
- **Export:** Copy and Export (`.sysml` / `.kerml`); tools with panel add `"SYSML"`/`"KERML"` to `SupportedExportFormats`.
- **Performance:** Render 1,000-element scope in < 500 ms after G2M receipt.

---

## 3. Add-on Tools Inventory — Tools 1 through 9 (§6.5.1–§6.5.9)

*(Note on `ToolID`: SRS §6 explicitly specifies `"sstpa.requirements"` in the §6.4 schema example and `"sstpa.loss"` in §6.5.10.22.3; literal `ToolID` strings for the remaining 15 tools are not hardcoded in Section 6.)*

### 1. §6.5.1 — The Navigator Tool
- **Brand / ToolID:** `"Navigator Tool"` *(ToolID not hardcoded in §6)*. Essential GUI tool: displayed at **2× width** in upper-left of Control Panel.
- **Purpose:** Traverse project hierarchy and move laterally to user-owned projects/examples/sandboxes; select active SoI; search/locate any node; cross-SoI association selection (e.g., connect SoI `(:Interface)` to external `(:Connection)`); visualize `(:Connection)` participants/owners; clone nodes from other Systems into current SoI; export hierarchy graphics.
- **Invocation & Context:** On Control Panel icon click; invocable at any time even when no SoI is selected. Default view: `(:Project)` at top/center anchor + `(:System)` nodes (hiding intermediate `(:Component)` nodes); optional expanded scopes: (1) Hierarchy only (`Project`+`System`), (2) Hierarchy + primary nodes, (3) Hierarchy + primary & secondary nodes (non-System nodes visually attached to containing System).
- **Modes of Operation (4):**
  1. **SoI Selection Mode:** Select a `(:System)` as current SoI; on confirmation all GUI panels update. (Temporary selection never changes SoI until confirmed.)
  2. **Association Selection Mode:** Select out-of-SoI node for association (e.g., `(:Interface)-[:PARTICIPATES_IN]->(:Connection)`, `(:Requirement)-[:PARENTS]->(:Requirement)`) without changing current SoI; returns node to caller. Shows source HID, type, intended relationship; valid targets highlighted, invalid muted.
  3. **Search / Locate Mode:** Exact HID/uuid (auto-centers & auto-selects, faster than general search), partial Name/ShortDescription (case-insensitive), node type & mode-valid filters, exact-match toggle, incremental debounced search. Synchronized Search Results Panel with relevance sort and "show more results".
  4. **Clone Mode:** Duplicates a node from another SoI into a valid destination parent (explicit exception to Out-of-SoI editing constraint; never modifies source). Two clone types:
     - *Clone Node (Properties Only):* Copies all properties, strips all inbound/outbound relationships, assigns new `uuid` + destination SoI HID Index + sequence number, creates exactly one valid parent relationship.
     - *Clone Node with Requirements:* Available only when source node has `[:HAS_REQUIREMENT]`. Copies node + all related `(:Requirement)` nodes and `[:HAS_REQUIREMENT]` edges only (all other relationships stripped). Cloned `(:Requirement)` nodes get new `uuid`/HID, `Orphan = True`, and are linked via `(:Purpose)-[:HAS_REQUIREMENT]->(:Requirement)` in destination SoI.
- **UI Components & Visual/SysML-KerML Requirements:**
  - Components: `HierarchySearchDialog`, `HierarchyGraphPane`, `HierarchySearchPanel`, `SelectionContextHeader`, `NodeInspectorMiniPanel` (HID, Name, Type, uuid, SoI, ShortDescription, interactive Path-to-Root, copy HID/uuid), `ModeActionBar`, Minimap, Legend (dynamic, shape/color only).
  - Graph: Obsidian/Neo4j Browser style; force-directed & hierarchical layout modes with spatial continuity/layout stability; zoom, pan, fit, center, keyboard nav, Escape to close.
  - Visual encoding: Unique shape + fill + stroke per node type (`Project`, `System`, `Interface`, `Requirement`, others lower emphasis); line style/thickness/color for relationships; **NO icons** for node types, relationship types, or states. Distinct states: Current SoI, temp selection, hover, search match, valid/invalid/non-selectable. Independent label toggles (HID, Name, Type; none / selected-only / all; collision reduction).
  - **Model Text Panel (§6.5.1.29):** `ModelTextLanguages: ["SYSML", "KERML"]`, **read-only**. Language follows selected node's Model Domain (§3.3.3). Scope: selected node + displayed neighborhood (`NODESET`).
- **Validation & Constraints:** ACID transactional clone; pre-mutation validation of allowed relationship types, parent-child compatibility, HID/sequence collision prevention; invalid parent targets disabled. Attempting to edit an out-of-SoI node displays `"Navigate to: [HID] to edit"`.
- **Exports:** `PNG`, `SVG` (current viewport or full visible graph, preserving shapes/colors/labels/styles; uses custom SVG serializer per §6.5.10.22.32), plus read-only `.sysml`/`.kerml` via Model Text Panel.

---

### 2. §6.5.2 — The Requirements Tool
- **Brand / ToolID:** `"Requirements Tool"`, `ToolID: "sstpa.requirements"` (per §6.4 manifest example).
- **Purpose:** Manage system `(:Requirement)` nodes, allocations (`[:HAS_REQUIREMENT]`), parentage (`[:PARENTS]`), and `(:Verification)` nodes; visualize SysML 2 Requirement Diagrams with configurable parentage/lineage tier depth; detect/resolve orphan & barren requirements; assist crafting requirement text.
- **Invocation & Context:** Launched only from Control Panel.
  - Active Data Drawer on `(:Requirement)` → **Requirements Hierarchy View** centered on that Requirement.
  - Active Data Drawer on any requirement-bearing entity (`Capability`/`Project`, `System`, `Purpose`, `Connection`, `Component`/`Element`, `Interface`, `SystemFunction`, `Constraint`, `Countermeasure`) → **Requirements Allocation View** showing node and allocated requirements.
  - Supports switching between views (Hierarchy ↔ Allocation) and back-arrow revert to invoking context.
- **Modes / Views:**
  - **Hierarchy View:** Focused requirement with configurable parent depth (Tier N upward), child depth (downward), or combined view; expand/collapse branches.
  - **Allocation View:** Valid requirement-bearing node and all allocated `(:Requirement)` nodes; supports creating/associating allocations.
  - *(Note: §6.5.2.5 heading is blank in SRS; views are specified in §6.5.2.3 & §6.5.2.9.)*
- **Domain Algorithms & Tier System (§6.5.2.6):**
  - Tier number = distance between requirement's owning `(:System)` sub-graph (by HID Index) and `(:Project)`/`(:Capability)`: Tier 0 = Project-level, Tier 1 = direct child System, Tier 2 = child of Component in Tier 1 System, Tier N = N sub-graph hops.
  - **Cross-SoI Parentage Rule:** Allowed across tier boundaries (even Tier 5 parenting Tier 4 in another branch) **provided** the two SoIs' lowest common ancestor is at a strictly lower tier than both (prevents parenting an ancestor / cycle).
- **Visual & SysML 2 Requirements:**
  - SysML 2 Requirement Diagram conventions (textual notation in Model Text Panel is authoritative on conflicts). Structured blocks with toggleable `HID`, `Name`, `RStatement`. Directed edges for `[:PARENTS]`, labeled edges for associations (`Purpose`, `Connection`, `Component`, `Interface`, `SystemFunction`, `Constraint`, `Countermeasure`). Shape & color only (no icons). Hierarchical tier layout (default) + re-layout on demand.
  - Editing via right-side staged Data Drawer: `RStatement`, `VMethod`, `VStatement`, `Name`, `ShortDescription`. Creation requires valid parent requirement + valid `[:HAS_REQUIREMENT]` owner.
  - **Model Text Panel (§6.5.2.21):** `ModelTextLanguages: ["SYSML"]`. Scope: displayed requirement hierarchy. Renders requirement usages with subjects, `doc` statements, `#parents` dependencies, and `verify` relationships (§3.7.6). Edit mode authorized ONLY for `(:Requirement)` nodes and `[:PARENTS]` / `[:HAS_REQUIREMENT]` / `[:VERIFIED_BY]` relationships.
- **Validation & Deletion:** Backend validates all associations, prevents invalid targets (visually distinguished), enforces ACID commit. Deletion uses Alert/Confirm showing dependent relationships and orphan warnings; never cascades outside SoI without explicit confirmation.
- **Exports:** `PNG`, `SVG` (viewport or full diagram; custom SVG serializer per §6.5.10.22.32), `.sysml` via Model Text Panel.

---

### 3. §6.5.3 — Reports Tool
- **Brand / ToolID:** `"Reports Tool"` *(ToolID not hardcoded in §6)*.
- **Purpose:** Generate text-based engineering reports for the active SoI (extensible in future to user-defined formats). Also consumes Controls Tool baseline data (§6.5.17.17) and embeds Use-Case/State/Goal Keeper artifacts.
- **Invocation / Context / Modes:** *(§6.5.3.2–§6.5.3.5 headings largely stubbed; Reports Dropdown Menu lists 4 core reports, plus Controls Tool §6.5.17.17 adds 9 RMF/CSA/Resilience reports.)*
- **Built-in Reports (Dropdown Menu):**
  1. **System Description Report (§6.5.3.6):** Hierarchical text description of SoI, primary nodes & relationships, followed by secondary nodes & relationships.
  2. **System Specification Report (§6.5.3.7):** Begins with SoI description & properties; one section per primary element type with `[:HAS_REQUIREMENT]`, sub-section per entity, ordered list of requirements (`uuid`, `RStatement`).
  3. **Requirement-Traceability Gap Analysis (§6.5.3.8):** Same organization as System Specification, displaying `uuid` + analytical properties: `Baseline` (read-only reported), `Orphan`, `Barren` (not user-editable; **computed/set by report generation**):
     - **`Orphan = True`** if requirement has **no parent `(:Requirement)`**.
     - **`Barren = True`** if requirement has **no child `(:Requirement)`** OR **no incoming `[:HAS_REQUIREMENT]` other than from `(:Purpose)`**.
     - Valid incoming `[:HAS_REQUIREMENT]` sources: `(:Connection)`, `(:Interface)`, `(:SystemFunction)`, `(:Component)`, `(:Purpose)`, `(:Constraint)`, `(:Countermeasure)`.
  4. **Controls List** (plus §6.5.17.17 Controls Tool report suite: SRTM, RMF Data Package, Control Implementation Summary, Tailoring Report, Overlay Report, CSA Traceability Report, Cyber Resilience Traceability Report, CSA-to-Control Matrix, CSA-to-Requirement Matrix, Cyber Survivability Design Report).
- **Model Text Panel & Embedding (§6.5.3.9):** `ModelTextLanguages: ["SYSML", "KERML"]`, **read-only**. System Description and System Specification reports SHALL offer an optional appendix embedding G2M SysML 2.0 and KerML 1.0 text for the report scope (monospace, profile version noted).
- **Exports:** Plain Text, Markdown, MS Word (`.docx`), PDF; plus `.sysml`/`.kerml` appendix/export.

---

### 4. §6.5.4 — Reference Tool ("Reference Catalog Tool")
- **Brand / ToolID:** `"Reference Tool"` / `"Reference Catalog Tool"` *(ToolID not hardcoded in §6)*.
- **Purpose:** Browse read-only imported Reference Data (normalized, interoperable MITRE ATT&CK, MITRE ATLAS, MITRE EMB3D, NIST SP 800-53 Controls, CNSSI 1253 relationship tables, unclassified RMF Overlays, MITRE Cyber Survivability Attributes & CREF / MTR210700R1), inspect properties/relationships/cyber-campaigns, and assign `[:REFERENCES]` or return items for clone-and-own workflows into the active SoI without changing SoI.
- **Invocation & Context (§6.5.4.3):** Opens in **Assignment Mode** if Data Drawer is open for a supported node type: `(:SecurityControl)`, `(:Component)`, `(:System)`, `(:Hazard)`, `(:Attack)`, `(:Countermeasure)`. Otherwise opens in **Research Mode**. Displays source node HID, Name, Type, current SoI, and allowed framework filters. Can switch to Research Mode anytime and back; cannot enter Assignment Mode without valid active Data Drawer node.
- **Modes of Operation (2):**
  1. **Research Mode (Browse/Inspect):** Navigate framework hierarchies (NIST 800-53 family/control/enhancement; ATT&CK tactic/technique; EMB3D category/property-threat-mitigation) and related items; read-only inspector; no SSTPA node modification.
  2. **Assignment Mode:** Select a valid reference item (following internal references if needed), validate compatibility via Backend, create exactly one `[:REFERENCES]` edge (or return item to caller for clone-and-own in Context/Attack/Loss Tools). Invalid item types visually muted/hidden.
- **UI Layout (§6.5.4.6):** `ReferenceCatalogDialog`, `ReferenceFrameworkSelector`, `ReferenceTypeFilterBar`, `ReferenceSearchPanel` (exact `ExternalID` fast path, partial `Name`/`ShortDescription`, framework/type filters, incremental search), `ReferenceHierarchyPane`, `ReferenceResultsGrid`, `ReferenceInspectorPanel` (read-only: Framework name/version, `ExternalID`, item type, `Name`, `ShortDescription`, `LongDescription`, `SourceURI`, parent/child/related/framework-specific fields), `ReferenceActionBar`.
- **Model Text Panel (§6.5.4.16):** `ModelTextLanguages: ["KERML"]`, **read-only**. Applies to Core Data nodes shown (e.g., clone targets). When a Reference Graph item is selected, displays `"Licensed reference content — not translated (Section 3.7.2)"` plus the `#externalref` annotation that would appear on referencing Core nodes.
- **Validation & Constraints:** Reference items are strictly read-only (never modified by GUI). Assigning `[:REFERENCES]` is explicitly permitted despite reference items lying outside the current SoI. Removing a reference deletes only `[:REFERENCES]`. Transactional rollback on failure.

---

### 5. §6.5.5 — The State Tool
- **Brand / ToolID:** `"State Tool"` *(ToolID not hardcoded in §6)*.
- **Purpose:** Visualize, create, edit, and analyze SysML 2.0-aligned State Transition diagrams for the active SoI using `(:State)` nodes and canonical `(:State)-[:TRANSITIONS_TO]->(:State)` relationships (NEVER creating a `Transition` node), plus manage `StateSequence` and `[:VALID_IN]` (`State` → `Environment`) relationships and associate `(:Hazard)`, `(:Countermeasure)`, `(:Requirement)`.
- **Invocation & Context (§6.5.5.3–4):** Launched from Control Panel. Supported contexts:
  - `(:State)` → **Diagram View** centered on that State.
  - `(:Countermeasure)`, `(:Hazard)`, `(:Requirement)` → **Context View** highlighting related states/transitions.
  - `(:Environment)` → **Diagram View** distinguishing States with `[:VALID_IN]` to that Environment (and Criteria/Relationship View filtered to those States ordered by `StateSequence`).
  - `(:Loss)` → **Criteria / Relationship View** filtered to States with `[:VALID_IN]` to the Loss's Environment, ordered by `StateSequence`.
  - `(:System)` or none → full active-SoI **Diagram View**.
- **Modes of Operation (3):**
  1. **Diagram View:** Full SoI state-transition diagram; create/edit `(:State)` and `[:TRANSITIONS_TO]` via staged commit.
  2. **Context View:** Filtered analytical view centered on invoking State/Countermeasure/Hazard/Requirement, highlighting related transitions/nodes.
  3. **Criteria / Relationship View:** Graph-like analytical view showing transition criteria (`Trigger`, `GuardCondition`, `Rationale`, `Priority`, `ResidualRiskNote`), `StateSequence` ordinal badge on State blocks, `[:VALID_IN]` edges to `(:Environment)` (visually distinct from `[:TRANSITIONS_TO]`), and expandable related `(:Hazard)`, `(:Countermeasure)`, `(:Requirement)` overlays.
- **Domain Rules & Properties:**
  - Transitions are strictly relationships `(:State)-[:TRANSITIONS_TO]->(:State)` with properties: `TransitionKind` (`FUNCTIONAL`, `COUNTERMEASURE_REQUIRED`, `BOTH`), `Trigger`, `GuardCondition`, `Rationale`, `RequiredByCountermeasureHID`, `RequiredByCountermeasureUUID`, `Priority`, `ResidualRiskNote`.
  - Preferred modeling rule: if a state pair serves both functional and countermeasure purposes, use a single `[:TRANSITIONS_TO]` with `TransitionKind = BOTH`.
  - If `TransitionKind` is `COUNTERMEASURE_REQUIRED` or `BOTH`, `RequiredByCountermeasureHID` and/or `RequiredByCountermeasureUUID` pointing to an existing `(:Countermeasure)` (same SoI unless explicitly justified) is **mandatory** before Commit.
  - Related associations: `(:State)-[:HAS_HAZARD]->(:Hazard)`, `(:Countermeasure)-[:APPLIES_TO_STATE]->(:State)`, `(:Countermeasure)/valid owner-[:HAS_REQUIREMENT]->(:Requirement)`.
  - Per-State convenience editing (§6.5.5.13.1): `StateSequence` ("Lifecycle Sequence", non-negative integer or `Null`, used for Loss Tool SAND sequencing) and per-State `[:VALID_IN]` Environment list (bulk editing belongs to Context Tool).
- **Visual & SysML 2 Requirements:**
  - SysML 2.0 state blocks (toggleable HID, Name, ShortDescription), directed transitions labeled with Trigger/GuardCondition, visual distinction (line style, stroke, color, label, glow — NO icons) for `FUNCTIONAL`, `COUNTERMEASURE_REQUIRED`, `BOTH`, selected/hover/editable/invalid states. State-diagram layout + force-directed layout for Criteria View.
  - **Model Text Panel (§6.5.5.22):** `ModelTextLanguages: ["SYSML"]`. Scope: SoI state model. Renders `state` usages and `transition` usages (`first`/`then` form) with `TransitionKind`, `Trigger`, `GuardCondition`, `Rationale` (§3.7.6). Edit mode supports `(:State)` and `[:TRANSITIONS_TO]` mutations; `[:VALID_IN]` is displayed read-only here (edited in Context Tool).
- **Validation & Exports:** Same-SoI endpoints, duplicate logical transition check, non-negative integer `StateSequence`, same-SoI `[:VALID_IN]`. Removing `[:VALID_IN]` that leaves a `(:Loss)` with zero valid States produces a **non-blocking WARNING**. Exports: `PNG`, `SVG` (viewport or full; custom serializer per §6.5.10.22.32), `.sysml`.

---

### 6. §6.5.6 — The Flow Tool
- **Brand / ToolID:** `"Flow Tool"` *(ToolID not hardcoded in §6; heading indented `### 6.5.6` in SRS)*.
- **Purpose:** Model independent Functional Flows (SysML 2 Activity Diagrams) and cast flows into STPA Control Flow Diagrams using `(:SystemFunction)`, `(:Interface)`, `(:Connection)`, and `(:ControlStructure)` role nodes (`ControlAlgorithm`, `ControlledProcess`, `ProcessModel`, `ControlAction`, `Feedback`). Stores canvas visual layout in structured JSON property on `(:FunctionalFlow)` or `(:ControlStructure)`.
- **Invocation & Context (§6.5.6.3):** Launched from Control Panel.
  - Data Drawer on `(:SystemFunction)` or `(:Interface)` → **Functional Flow Mode**, centered on that node.
  - Data Drawer on `(:ControlStructure)`, `(:ControlAlgorithm)`, `(:ProcessModel)`, `(:ControlledProcess)`, `(:ControlAction)`, `(:Feedback)` → **STPA Control Flow Mode**.
  - Default (no drawer) → **Functional Flow Mode**. If multiple `(:FunctionalFlow)` or `(:ControlStructure)` nodes exist, presents name list for user selection. Never changes SoI.
- **Modes of Operation (2):**
  1. **Functional Flow Mode (§6.5.6.7):** Displays/creates/edits `(:SystemFunction)` and `(:Interface)` and relationships:
     - `(:SystemFunction)-[:FLOWS_TO_FUNCTION]->(:SystemFunction)`
     - `(:SystemFunction)-[:FLOWS_TO_INTERFACE]->(:Interface)`
     - `(:Interface)-[:CONNECTS]->(:SystemFunction)`
     - `(:Interface)-[:PARTICIPATES_IN]->(:Connection)` (cross-SoI Connection ownership permitted)
     - Supports physical & logical (OSI-based) flow properties, `(:Requirement)` / `(:Countermeasure)` assignment, **Countermeasure Overlay** (filter/visualize flows impacted by Countermeasures), and **Feedback** visualization.
  2. **STPA Control Flow Mode (§6.5.6.10–14):** Displays `(:ControlStructure)` and child nodes (`ControlAlgorithm`, `ControlledProcess`, `ProcessModel`, `ControlAction`, `Feedback`) and loop relationships:
     - `(:ControlAlgorithm)-[:GENERATES]->(:ControlAction)`
     - `(:ControlAction)-[:COMMANDS]->(:ControlledProcess)`
     - `(:ControlledProcess)-[:PRODUCES]->(:Feedback)`
     - `(:Feedback)-[:INFORMS]->(:ProcessModel)`
     - `(:ProcessModel)-[:TUNES]->(:ControlAlgorithm)`
     - Allows relating `(:Hazard)` to `(:ControlAction)` and `(:Countermeasure)` to `(:Feedback)`.
     - **STPA Role Casting Rules (§6.5.6.13):**
       - `(:SystemFunction)` MAY be cast to: `ControlAlgorithm`, `ControlledProcess`, `ProcessModel`.
       - `(:Interface)` MAY be cast to: `ControlAlgorithm`, `ControlledProcess`.
       - `(:Interface)` **SHALL NOT** be cast to `ProcessModel` (rejected by validation).
- **Visual & SysML/KerML Requirements:**
  - SysML 2.0 conformant functional/control flow canvas; directed edges distinguishing Function vs Interface, Physical vs Logical flow, Control (STPA) vs linear vs Feedback flow; shape & color only (no icons); right-side Data Drawer-style edit panel; user canvas positioning persisted in structured JSON property.
  - **Model Text Panel (§6.5.6.24):** `ModelTextLanguages: ["SYSML", "KERML"]`. Functional Flow mode renders **SysML 2.0** (`view` usage with `expose` members and succession flows, §3.7.6); STPA Control Flow mode renders **KerML 1.0** (Control Structure package with STPA role features and loop connectors). Edit mode follows active mode's authorized relationship set.
- **Validation & Exports:** Same-SoI constraints (except cross-SoI `PARTICIPATES_IN` to external `Connection`), STPA casting constraints, duplicate prevention, ACID commit. Exports: `PNG`, `SVG` (custom serializer per §6.5.10.22.32), `.sysml`/`.kerml`.

---

### 7. §6.5.7 — The Asset Manager Tool
- **Brand / ToolID:** `"Asset Manager Tool"` *(ToolID not hardcoded in §6; heading indented `### 6.5.7` in SRS)*.
- **Purpose:** Table-oriented, progressively disclosed workspace to create, edit, organize, and analyze `(:Asset)` nodes (PRIMARY vs DERIVED), `(:Regime)` / `(:MasterRegime)` certification structures, Asset allocations (`Component`, `SystemFunction`, `Interface`, `State`, `Environment`), and view/access associated `(:Loss)` and Root `(:GsnGoal)` nodes. Also graphically depicts Asset hierarchies (Organic/Horizontal/Derived) and related elements.
- **Invocation & Context (§6.5.7.3):** Launched from Control Panel. `(:Asset)` → focused on that Asset; `(:System)` or none → all SoI Assets; `(:Component)`/`(:SystemFunction)`/`(:Interface)`/`(:State)`/`(:Environment)` → filtered to Assets associated with that node. Never changes SoI.
- **Modes of Operation (4):**
  1. **Table View:** Primary sortable/filterable/searchable/multi-select table with 3-level progressive disclosure (Level 1 summary row → Level 2 inline Core/Criticality/Assurance/Regime/relationships → Level 3 full detail panel/modal). Columns: `HID`, `Name`, `Asset Type` (`PRIMARY`/`DERIVED`), `Criticality` (multi), `Assurance` (multi), `Associated Regimes`, `Elements`, `Functions`, `Interfaces`, `States`, `Environments`, `Derived From`, `Number of Loss nodes`, `Goal Structure status`, `Validation status`.
  2. **Detail View:** Full Asset property and relationship editing, Loss integration (shows Loss HID, Criticality, Assurance, Environment assignment status, associated Goal, `AttackTreeStatus` badge, `TreeIsValid` check/X, `PathCount`, `validationFindings` count & read-only panel; launch Loss Tool or Context Tool), and Goal integration (Root Goal status, completeness, evidence indicator, launch Goal Keeper).
  3. **Regime View:** Manage reusable `(:MasterRegime)` templates (`Name`, `Authority`, `Standard`, `Description`, `Certification Scope`, metadata); clone into Asset-specific `(:Regime)` via `(:Asset)-[:HAS_REGIME]->(:Regime)` with new HID/uuid; inline editing.
  4. **Validation View:** Missing relationships, incomplete definitions, inconsistent Criticality/Assurance, **"Loss nodes without Environment"** (with `"Launch Context Tool"` button), and **"Invalidated Attack Trees"** (`AttackTreeStatus = INVALIDATED` with finding summary and `"Open in Loss Tool"` button).
- **Domain Algorithms & Auto-Generation (§6.5.7.6, .9, .12):**
  - **PRIMARY vs DERIVED Assets:** PRIMARY defines own Criticality & Assurance. DERIVED requires `(:Asset)-[:DERIVED_FROM]->(:Asset)` to ≥1 PRIMARY Asset, **inherits Criticality** (visually indicated), and may define additional/different Assurance values.
  - **Automatic Loss & Root Goal Skeleton Generation (§6.5.7.9):** Triggered atomically on committing a new `(:Asset)` or adding Criticality/Assurance flags. For each `(Criticality C, Assurance S)` pair where both are `True` and no unallocated `(:Loss)` exists for `(Asset, C, S)`:
    - Creates `(:Loss)` with only `C=True`, `S=True`, `Name = "Compromise {Asset.Name} {C} {S}"`, `ShortDescription = "Pending Environment assignment. Created from Asset {Asset.HID}."`, `AttackTreeStatus = NOT_BUILT`, `TreeIsValid = False`, `TreeHasRVs = False`, `PathCount = Null`, **no `[:HAS_ENVIRONMENT]`** (Environment dimension is owned by Context Tool), linked via `(:Asset)-[:HAS_LOSS]->(:Loss)`.
    - Creates Root `(:GsnGoal)` with `GoalStatement = "The {C} of {S} of {Asset.Name} is acceptable."`, linked via `(:Asset)-[:HAS_GOAL]->(:GsnGoal)`.
    - Removing a Criticality/Assurance flag triggers a **WARNING** naming unsupported Loss nodes (never auto-deletes). Post-creation notifies user to use Context Tool to assign Environments.
- **Model Text Panel (§6.5.7.20):** `ModelTextLanguages: ["KERML"]`. Scope: Asset table selection — `Asset`, `DerivedAsset`, `Regime`, `Loss`, and root `GsnGoal` features with `HasLoss`, `HasGoal`, `HasRegime`, and `Derives` connectors (§3.7.6).
- **Validation & Exports:** Blocking errors (e.g., DERIVED missing PRIMARY, invalid/out-of-SoI relationships) vs non-blocking warnings (`AttackTreeStatus = INVALIDATED`, missing Regime per Criticality) vs INFO (unassigned Loss Environment). Supports pagination/lazy loading. Exports `.kerml` via Model Text Panel.

---

### 8. §6.5.8 — The Context Tool
- **Brand / ToolID:** `"Context Tool"` *(ToolID not hardcoded in §6; heading indented `### 6.5.8` in SRS)*.
- **Purpose:** Authoritative workspace for active SoI operational contexts: CRUD `(:Environment)`, manage `(:State)-[:VALID_IN]->(:Environment)`, assign `StateSequence` lifecycle ordering on `(:State)`, manage `(:Hazard)` associations to Environments/States (including Reference Data clone from `(:AK_Group)` / `(:AK_Technique)`), allocate `(:Loss)-[:HAS_ENVIRONMENT]->(:Environment)` (bridging Asset Manager → Loss Tool), and auto-generate `(:Loss)` + Root `(:GsnGoal)` for completed `(Asset, Criticality, Assurance, Environment)` tuples.
- **Invocation & Context (§6.5.8.3–4):** Supported contexts: `(:Environment)` → Environment Detail Mode centered on it; `(:State)` → State-Environment Matrix Mode with row highlighted; `(:Loss)` → Loss Allocation Mode with Loss highlighted; `(:Asset)` → Loss Allocation Mode filtered to Asset; `(:Hazard)` → Environment Detail Mode for its Environment; `(:System)`/none → Environment Detail Mode showing all SoI Environments.
- **Layout & Modes of Operation (3) (§6.5.8.2, .5):** Left panel always shows scrollable Environment list (HID, Name, State count, Hazard count, Loss assigned/unassigned badge, New Environment, Search). Right panel switches by mode:
  1. **Environment Detail Mode (default):** Top: editable Environment properties. Middle: State Assignments table (all SoI States sorted by `StateSequence` asc; inline `StateSequence` edit, `[:VALID_IN]` checkbox, display-only OR/SAND tree logic). Bottom: Hazard Associations table (`[:HAS_HAZARD]`, Add existing/new/Clone from Reference, "Also Applies to State" to add `(:State)-[:HAS_HAZARD]->(:Hazard)`, Remove with orphan check). Plus read-only summary graph (Environment + `VALID_IN` States + `HAS_HAZARD` Hazards) reflecting staged changes live.
  2. **State-Environment Matrix Mode:** Full `States (rows, sorted by StateSequence then HID)` × `Environments (columns, sorted by Name)` checkbox grid for `[:VALID_IN]`. Includes inline `StateSequence` edit, **"Set Sequences"** drag-reorder mode (auto-assigns `0, 1, 2...` from row order), filters (assigned States, populated Environments, unassigned States), single-transaction commit.
  3. **Loss Allocation Mode:** Collapsible hierarchical table (Asset rows → child Loss rows showing Loss HID, Criticality, Assurance, Environment or amber/red `"Unassigned"`, color-coded `AttackTreeStatus` badge [grey `NOT_BUILT`, blue `AUTO_GENERATED`, green `ANALYST_REFINED`, gold/amber `BASELINED`, purple `EXPORTED`, red `!` `INVALIDATED`], `TreeIsValid`, `PathCount`, Assign/Remove Environment, Open in Loss Tool, Launch Asset Manager). Filters (unassigned, assigned, `INVALIDATED`, by Asset, by Environment) + **"Generate Missing"** button.
- **Domain Algorithms (§6.5.8.6–7):**
  - **Loss & Goal Auto-Generation:** Triggered (with mandatory confirmation dialog showing summary table of counts & tuples) on first Environment assignment to an unallocated Loss, committing a new Environment, or `"Generate Missing"`. For each missing `(Asset A, Criticality C, Assurance S, Environment E)`:
    - If Asset Manager already created an unallocated `(:Loss)` for `(A, C, S)`, **reuse it** by adding `[:HAS_ENVIRONMENT]` (no duplicate!). For additional Environments beyond the first, create a new `(:Loss)` (`Name = "Compromise {A.Name} {C} {S} in {E.Name}"`, `ShortDescription = "Loss of {S} of {A.Name} ({C}) in the {E.Name} environment."`, `AttackTreeStatus = NOT_BUILT`, `TreeIsValid = False`, `TreeHasRVs = False`, `PathCount = Null`), `(:Asset)-[:HAS_LOSS]->(:Loss)`, `(:Loss)-[:HAS_ENVIRONMENT]->(:Environment E)`, and Root `(:GsnGoal)` (`GoalStatement = "The {C} of {S} of {A.Name} in {E.Name} is acceptable."`) + `(:Asset)-[:HAS_GOAL]->(:GsnGoal)` in one ACID transaction. Unique name collision appends counter suffix.
  - **`StateSequence` Propagation:** Non-negative integers starting at `0` (ties allowed for parallel modes; unset sorted last by HID). Pre-populates `SANDSequence` on Loss Tool `[:AT_RELATES_TO]` edges (unset States placed after max assigned `StateSequence`).
- **Model Text Panel (§6.5.8.16):** `ModelTextLanguages: ["SYSML", "KERML"]`. Environment definition displays **SysML 2.0** (`#environment` parts); Hazard management, `[:VALID_IN]` scoping, and Loss allocation display **KerML 1.0** (`Hazard` features, `ValidIn` and `LossEnvironment` connectors). Edit mode follows active pane.
- **Validation & Exports:** Blocking: non-null Environment Name, same-SoI `[:VALID_IN]`, non-negative integer `StateSequence`, **1-to-1 `[:HAS_ENVIRONMENT]` per Loss** (cannot assign second Environment to same Loss), unique Loss names. Non-blocking warnings: States with no `[:VALID_IN]`, Environments with no States, Assets with no Environment-allocated Losses. Performance: <2s load/matrix (50×50, 200 Losses), <10s auto-gen (200 nodes). Exports: Environment Summary Report (`.md`), State-Environment Matrix (`.csv`), Loss Allocation Summary (`.csv`), `.sysml`/`.kerml`.

---

### 9. §6.5.9 — Trace Tool
- **Brand / ToolID:** `"Trace Tool"` *(ToolID not hardcoded in §6; heading indented `### 6.5.9` in SRS)*.
- **Purpose:** Perform Asset Trace Analysis for a single `(:Asset)` in the active SoI via a 2D matrix of Entities (rows: `Interface`, `SystemFunction`, `Component`) × States (columns: `State`) assigning state-scoped `[:HOLDS]`, `[:TRANSPORTS]`, or `[:USES]` relationships (`entity → Asset` with `TraceStateHID`). **Pure graph tool** — NEVER creates/modifies JSON files. Feeds the Loss Tool Tier 2 Attack Tree population and propagates Criticality/Assurance + protection Requirements.
- **Invocation & Context (§6.5.9.3–4):** `(:Asset)` → pre-loads Asset; `(:Interface)`/`(:SystemFunction)`/`(:Component)`/`(:State)` → opens Asset selector then highlights invoking row/column; `(:System)`/none → Asset selector (if no Assets exist, prompts link to Asset Manager). Top bar includes Asset selector/"Change Asset", `TraceStatus` badge (`NEW SESSION` / `PRIOR TRACE EXISTS` / `CONTAINS INVALIDATIONS`), **Loss Tool Readiness** summary badge (`Ready`/`Partial`/`Not Traced` counts), and **"Launch Loss Tool"** button (enabled if ≥1 Loss for Asset has `AttackTreeStatus = NOT_BUILT` or `INVALIDATED`).
- **Modes of Operation (5) (§6.5.9.5):**
  1. **Trace Entry Mode (default):** 2D matrix with fixed row labels (grouped: Interfaces → Functions → Elements; compact vs expanded row-height toggle) and fixed State column headers (right-click State header → `"View in Context Tool"` in State-Environment Matrix Mode).
     - Cell click cycles: `empty → HOLDS (H) → TRANSPORTS (T) → USES (U) → empty` (right-click explicit menu + Clear). Color + letter label for accessibility. Distinct staged styling, muted strikethrough `S` for `SUPERSEDED`, warning `!` for `INVALIDATED`.
     - Rightmost toggleable **Loss Tool Readiness column** (visible by default): `Ready` (green, ≥1 `CURRENT`), `Partial` (yellow, `SUPERSEDED`/`INVALIDATED`), `Not Traced` (grey, none). Row & column summary count badges. Right collapsible Detail/Summary Panel (cell detail, Asset Criticality/Assurance, Criticality Source summary, staged changes).
  2. **Validation Mode:** Reports 10 finding categories: Unassigned Entities, Entities Without Requirements, Invalidated Relationships, Superseded Relationships, Criticality Inconsistency, Orphaned Requirements, Duplicate Protection Requirements, **Loss Trees With No Trace Data** (with `"Fix in Trace Entry Mode"`), **Loss Trees With Partial Trace Data**, and **States Not Assigned to Any Environment** (with `"Fix in Context Tool"`). Supports navigating to node, marking Invalidated as `AcknowledgedInvalidation = True` (suppresses future alerts without altering `TraceStatus`), or initiating re-trace.
  3. **Criticality Review Mode:** Per-entity audit table showing each Criticality flag (`SafetyCritical`, `MissionCritical`, `FlightCritical`, `SecurityCritical`), current value, list of contributing source Assets (via `CURRENT` relationships), and single- vs multi-source removal impact.
  4. **New Entity Mode:** Create new `(:Interface)`, `(:SystemFunction)`, `(:Component)`, or `(:State)` within active SoI (separate ACID transaction by default; immediately appears in matrix; **cannot** create `(:Asset)`).
  5. **Export Mode:** Generates tabular & analytical exports.
- **Domain Algorithms — 6-Phase Atomic Commit (§6.5.9.6) & Invalidation (§6.5.9.9–10):**
  Pre-commit summary dialog shows counts of new/superseded relationships, new Requirements, and Requirements to be orphaned (warns on destructive clears). Executes atomically (full rollback on failure):
  - **Phase 1 — Relationship Supersession:** Existing `[:HOLDS]`/`[:TRANSPORTS]`/`[:USES]` for `(entity, Asset)` with changed type, cleared cell, or different `TraceStateHID` on touched cells → set `TraceStatus = SUPERSEDED` (untouched cells remain `CURRENT` unchanged during re-trace).
  - **Phase 2 — Relationship Creation:** For each staged cell, create `(entity)-[:HOLDS|:TRANSPORTS|:USES]->(Asset)` with `TraceStateHID`, `TraceDate`, `TraceVersion = max(existing)+1`, `TraceStatus = CURRENT`, `TraceSessionID = session_uuid`, plus optional `TraceNote`, `AcknowledgedInvalidation = False`.
  - **Phase 3 — Criticality & Assurance Inheritance (ALL Assets):** For every entity with `CURRENT` relationships to **any** Asset in SoI (not just committed Asset), compute **logical OR-union** across all 11 flags (`SafetyCritical`, `MissionCritical`, `FlightCritical`, `SecurityCritical`, `Confidentiality`, `Availability`, `Authenticity`, `NonRepudiation`, `Certifiable`, `Privacy`, `Trustworthy`) and **MAX** across Level integers (`SafetyLevel`, `MissionLevel`, `FlightLevel`, `SecurityLevel`). If zero `CURRENT` relationships remain, set all flags `False` and Levels `Null`.
  - **Phase 4 — Connection Criticality Inheritance:** For each `(:Interface)` with `CURRENT` Asset relationships, propagate the same OR-union / MAX logic to every `(:Connection)` it links to via `[:PARTICIPATES_IN]`.
  - **Phase 5 — Protection Requirement Generation:** For each entity with `CURRENT` link to committed Asset and each `True` Assurance flag, check exact `RStatement` match: `"{entity Name} SHALL protect the {Assurance property label} of {Asset Name}."`. If absent, create `(:Requirement)` (`VMethod = Inspection`, `Orphan = False`, `Barren = True`) and link both `(entity)-[:HAS_REQUIREMENT]->(:Requirement)` and `(:Purpose)-[:HAS_REQUIREMENT]->(:Requirement)`.
  - **Phase 6 — Orphaned Requirement Detection:** Any protection Requirement for committed Asset on Entity E where E no longer has a `CURRENT` link to Asset → set `Orphan = True` (never auto-deletes).
  - **Invalidation Detection (§6.5.9.9):** On open or `"Check Validity"`, sets `TraceStatus = INVALIDATED` if referenced entity or `TraceStateHID` State no longer exists in SoI; raises non-blocking Warning if entity Name/ShortDescription changed since commit or an inherited `(:Connection)` lost all participating Interfaces.
- **Model Text Panel (§6.5.9.17):** `ModelTextLanguages: ["KERML"]`, **read-only** in this version. Scope: active trace matrix (`Holds`/`Transports`/`Uses` connectors with metadata where `TraceStatus = CURRENT`). All mutations strictly via matrix Commit.
- **Performance & Exports:** <3s load (20 States × 300 entities), <5s commit (100 assignments), pagination >300 entities. Exports: Trace Matrix (`CSV`, `Markdown`), Trace Analysis Report (`Markdown`, `JSON`), Criticality Source Report (`CSV`, `Markdown` — certification evidence), `.kerml`.

*(Part 2 follows immediately with Tools 10–17: §6.5.10 Loss Tool + Oct 4 2026 Amendment, §6.5.11 Goal Keeper Tool + Oct 4 2026 Amendment, §6.5.12 Use-Case Tool, §6.5.13 Connection Tool, §6.5.14 Message Center, §6.5.15 Admin Tool, §6.5.16 Attack Tool, §6.5.17 Controls Tool.)*