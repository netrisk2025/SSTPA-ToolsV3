import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Plus } from "lucide-react";
import { Fragment, useEffect, useMemo, useState } from "react";
import type { CoreNode } from "@/types/models";
import { useSoIGraph } from "@/api/queries";
import { getToolManifest } from "@/domain/manifests";
import { downloadText, markdownCell, tableExport } from "@/domain/sysmlFormat";
import { ToolShell } from "@/components/shell/ToolShell";
import type { DiagramEdge } from "@/components/sysml";
import { Badge, Button, Checkbox, cx, EmptyState, IconButton, Select } from "@/components/ui/Primitives";
import {
  assuranceLabel,
  assurancesOf,
  AttackTreeBadge,
  attributeRows,
  CellCheckbox,
  compareHid,
  compareStates,
  connectorStereotype,
  countEdits,
  CreateNodeDialog,
  criticalitiesOf,
  DataTable,
  fileName,
  HidLink,
  indexGraph,
  IntegerInput,
  Loading,
  matches,
  ModelDiagram,
  nodeSpec,
  plural,
  PropertyForm,
  SearchField,
  Section,
  stateSequence,
  useCommitReview,
  useModelDock,
  useNodeDeltas,
  useStagedGuard,
  type Column,
  type GraphIndex,
  type PropertyDelta,
  type SceneNode,
  type ToolProps,
} from "../assets/toolkit";
import { contextRequest, draftItems, EMPTY_DRAFT, setAllocation, setLink, stagedView, type LinkType, type StagedView } from "./contextEdits";
import { generationDelta, missingTuples, type GenerationScope, type MissingTuple } from "./lossGeneration";

const manifest = getToolManifest("context")!;
const TOOL = manifest.toolId;

const MODES = [
  { value: "detail", label: "Environment Detail" },
  { value: "matrix", label: "State–Environment Matrix" },
  { value: "allocation", label: "Loss Allocation" },
] as const;
type Mode = (typeof MODES)[number]["value"];

const byName = (a: CoreNode, b: CoreNode) => a.name.localeCompare(b.name, undefined, { numeric: true }) || compareHid(a.hid, b.hid);

/** Staged reads and writes that the three modes share. */
interface Editor {
  index: GraphIndex;
  view: StagedView;
  readOnly: boolean;
  link: (type: LinkType, source: string, target: string, present: boolean) => void;
  sequenceOf: (state: CoreNode) => number | null;
  setSequence: (state: CoreNode, value: number | null) => void;
}

export function ContextTool(props: ToolProps) {
  if (!props.context.soiHID) return <EmptyState title="Select a System of Interest" />;
  return <Context key={props.context.soiHID} {...props} />;
}

function launchMode({ launchMode: requested, focusNodeLabel }: ToolProps["context"]): Mode {
  const mode = MODES.find((item) => item.value === requested)?.value;
  if (mode) return mode;
  if (focusNodeLabel === "State") return "matrix";
  return focusNodeLabel === "Loss" || focusNodeLabel === "Asset" ? "allocation" : "detail";
}

function Context({ context, onOpenNode, onOpenTool }: ToolProps) {
  const { soiHID, focusNodeHID, focusNodeLabel } = context;
  const graph = useSoIGraph(soiHID);
  const index = useMemo(() => indexGraph(graph.data?.nodes, graph.data?.relationships), [graph.data]);
  const focusOf = (label: CoreNode["label"]) => (focusNodeLabel === label ? (focusNodeHID ?? null) : null);

  const [mode, setMode] = useState<Mode>(() => launchMode(context));
  const [chosen, setChosen] = useState<string | null>(focusOf("Environment"));
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState<"environment" | "hazard" | null>(null);
  const [generateFor, setGenerateFor] = useState<{ environment: string; prevIndex: GraphIndex } | null>(null);
  const [links, setLinks] = useState(EMPTY_DRAFT);
  const { deltas, edit, reset: resetProperties } = useNodeDeltas();
  const { review, dialog } = useCommitReview();

  const environments = useMemo(() => [...index.list("Environment")].sort(byName), [index]);
  const states = useMemo(() => [...index.list("State")].sort(compareStates), [index]);
  const hazardFocus = focusOf("Hazard");
  const selected =
    environments.find((node) => node.hid === chosen) ??
    (hazardFocus ? index.sources(hazardFocus, "HAS_HAZARD", "Environment")[0] : undefined) ??
    environments[0];

  const draft = useMemo(() => ({ properties: deltas, ...links }), [deltas, links]);
  const request = useMemo(() => contextRequest(soiHID, draft, index), [soiHID, draft, index]);
  const blocked = useStagedGuard(request);
  const readOnly = context.readOnly || blocked;
  const reset = () => {
    setLinks(EMPTY_DRAFT);
    resetProperties();
  };

  const view = useMemo(() => stagedView(index, links), [index, links]);
  const editor: Editor = {
    index,
    view,
    readOnly,
    link: (type, source, target, present) => setLinks((current) => setLink(current, index, type, source, target, present)),
    sequenceOf: (state) => {
      const delta = deltas[state.hid];
      return delta && "StateSequence" in delta ? (delta.StateSequence as number | null) : stateSequence(state);
    },
    setSequence: (state, value) => edit(state, { StateSequence: value }),
  };

  const dock = useModelDock({
    slug: "context",
    context,
    staging: request !== null,
    selection: selected ? [selected.hid] : [],
    paneLanguage: mode === "detail" ? "SYSML" : "KERML",
  });

  const generate = (scope: GenerationScope) => {
    const tuples = missingTuples(index, scope);
    if (tuples.length === 0) return;
    review(
      { toolId: TOOL, soiHID, ...generationDelta(tuples) },
      { title: "Generate missing Losses?", confirmLabel: "Generate", children: <TupleTable tuples={tuples} /> },
    );
  };
  // A new Environment, or a first allocation, offers its missing Losses once the graph has reloaded.
  useEffect(() => {
    if (!generateFor || index === generateFor.prevIndex || !index.get(generateFor.environment)) return;
    setGenerateFor(null);
    generate({ environment: generateFor.environment });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [generateFor, index]);

  const commit = () => {
    if (!request) return;
    const first = Object.entries(links.allocations).find(([loss, environment]) => environment && index.out(loss, "HAS_ENVIRONMENT").length === 0);
    review(request, {
      items: draftItems(draft),
      warnings: orphanWarnings(index, view, links.links),
      onCommitted: () => {
        reset();
        if (first?.[1]) setGenerateFor({ environment: first[1], prevIndex: index });
      },
    });
  };

  const warnings = useMemo(() => contextWarnings(index, view), [index, view]);
  const missing = useMemo(() => missingTuples(index), [index]);
  const invalidName = Object.values(deltas).some((delta) => delta.Name !== undefined && !String(delta.Name).trim());

  let body;
  if (!graph.data) body = <Loading error={graph.error} />;
  else if (mode === "matrix") body = <MatrixMode editor={editor} states={states} environments={environments} focus={focusOf("State")} onOpenNode={onOpenNode} />;
  else if (mode === "allocation")
    body = (
      <AllocationMode
        index={index}
        view={view}
        readOnly={readOnly}
        environments={environments}
        focusAsset={focusOf("Asset")}
        focusLoss={focusOf("Loss")}
        missing={missing}
        staged={request !== null}
        onAllocate={(loss, environment) => setLinks((current) => setAllocation(current, index, loss, environment))}
        onGenerate={generate}
        onOpenNode={onOpenNode}
        onOpenTool={onOpenTool}
      />
    );
  else
    body = selected ? (
      <DetailMode
        key={selected.hid}
        environment={selected}
        editor={editor}
        states={states}
        delta={deltas[selected.hid] ?? {}}
        focusHazard={hazardFocus}
        onEdit={(values) => edit(selected, values)}
        onNewHazard={() => setCreating("hazard")}
        onOpenNode={onOpenNode}
        onOpenTool={onOpenTool}
      />
    ) : (
      <EmptyState title="No environments" />
    );

  const listed = environments.filter((node) => matches(search, node.hid, node.name));
  return (
    <ToolShell
      manifest={manifest}
      context={context}
      modes={[...MODES]}
      mode={mode}
      onModeChange={setMode}
      stagedCount={countEdits(request)}
      actions={{
        revert: { onRun: reset, disabled: !request },
        commit: { onRun: commit, disabled: !request || invalidName, title: invalidName ? "Name is required" : undefined },
        exports: [
          {
            id: "summary",
            label: "Environment Summary (.md)",
            disabled: environments.length === 0,
            onRun: () => downloadText(environmentSummary(soiHID, context.soiName, environments, index), fileName(soiHID, "environments", "md")),
          },
          {
            id: "matrix",
            label: "State–Environment Matrix (.csv)",
            disabled: states.length === 0,
            onRun: () => downloadText(matrixCsv(states, environments, index), fileName(soiHID, "state-environment", "csv"), "text/csv"),
          },
          {
            id: "allocation",
            label: "Loss Allocation (.csv)",
            disabled: index.list("Loss").length === 0,
            onRun: () => downloadText(allocationCsv(index), fileName(soiHID, "loss-allocation", "csv"), "text/csv"),
          },
        ],
      }}
      status={
        graph.data && (
          <>
            <span>{plural(environments.length, "environment")}</span>
            <span>{plural(states.length, "state")}</span>
            {warnings.map((warning) => (
              <Badge key={warning} tone="warning">
                {warning}
              </Badge>
            ))}
            {blocked && <Badge tone="warning">Changes staged elsewhere</Badge>}
          </>
        )
      }
      {...dock}
    >
      <div className="tk-columns">
        <nav className="tk-list" aria-label="Environments">
          <div className="tk-list-head">
            <SearchField label="Search environments" value={search} onChange={setSearch} />
            <IconButton icon={Plus} label="New Environment" disabled={readOnly || !graph.data} onClick={() => setCreating("environment")} />
          </div>
          <ul>
            {listed.map((environment) => (
              <li key={environment.hid}>
                <button
                  type="button"
                  className="tk-item"
                  aria-current={environment.hid === selected?.hid || undefined}
                  onClick={() => setChosen(environment.hid)}
                  onDoubleClick={() => setMode("detail")}
                >
                  <span className="ui-mono">{environment.hid}</span>
                  <span className="tk-item-name">{environment.name}</span>
                  <span className="tk-item-meta">
                    <span>{plural(states.filter((state) => view.linked("VALID_IN", state.hid, environment.hid)).length, "state")}</span>
                    <span>{plural(index.list("Hazard").filter((hazard) => view.linked("HAS_HAZARD", environment.hid, hazard.hid)).length, "hazard")}</span>
                    <span>{plural(index.list("Loss").filter((loss) => view.environmentOf(loss.hid) === environment.hid).length, "loss", "losses")}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {graph.data && listed.length === 0 && <EmptyState title={search ? "No matches" : "No environments"} />}
        </nav>
        <div className="tk-main">{body}</div>
      </div>
      {creating === "environment" && (
        <CreateNodeDialog
          label="Environment"
          title="New Environment"
          groups={["Context"]}
          onClose={() => setCreating(null)}
          onSubmit={(properties) => {
            setCreating(null);
            review(
              { toolId: TOOL, soiHID, createNodes: [{ tempId: "$environment", label: "Environment", parentId: soiHID, parentRelType: "ACTS_IN", properties }] },
              {
                title: "Create environment?",
                onCommitted: (response) => {
                  const hid = response.createdNodes[0]?.hid;
                  if (!hid) return;
                  setChosen(hid);
                  setGenerateFor({ environment: hid, prevIndex: index });
                },
              },
            );
          }}
        />
      )}
      {creating === "hazard" && selected && (
        <CreateNodeDialog
          label="Hazard"
          title="New Hazard"
          onClose={() => setCreating(null)}
          onSubmit={(properties) => {
            setCreating(null);
            review(
              { toolId: TOOL, soiHID, createNodes: [{ tempId: "$hazard", label: "Hazard", parentId: selected.hid, parentRelType: "HAS_HAZARD", properties }] },
              { title: "Create hazard?" },
            );
          }}
        />
      )}
      {dialog}
    </ToolShell>
  );
}

/* ---------------------------------------------------------------- findings */

function contextWarnings(index: GraphIndex, view: StagedView): string[] {
  const environments = index.list("Environment");
  const states = index.list("State");
  const unscoped = states.filter((state) => !environments.some((environment) => view.linked("VALID_IN", state.hid, environment.hid)));
  const empty = environments.filter((environment) => !states.some((state) => view.linked("VALID_IN", state.hid, environment.hid)));
  const unallocated = index.list("Asset").filter((asset) => !index.targets(asset.hid, "HAS_LOSS").some((loss) => view.environmentOf(loss.hid)));
  return [
    ...(unscoped.length ? [`${plural(unscoped.length, "state")} without Environment`] : []),
    ...(empty.length ? [`${plural(empty.length, "environment")} without State`] : []),
    ...(unallocated.length ? [`${plural(unallocated.length, "asset")} without allocated Loss`] : []),
  ];
}

/** Hazards that a removal would leave without an Environment or State. */
function orphanWarnings(index: GraphIndex, view: StagedView, links: Record<string, boolean>): string[] {
  const removed = new Set(Object.entries(links).flatMap(([key, present]) => (key.startsWith("HAS_HAZARD/") && !present ? [key.split("/")[2]] : [])));
  const owners = [...index.list("Environment"), ...index.list("State")];
  return [...removed]
    .filter((hazard) => !owners.some((owner) => view.linked("HAS_HAZARD", owner.hid, hazard)))
    .map((hazard) => `${hazard} ${index.get(hazard)?.name ?? ""} will have no Environment or State.`);
}

/* ------------------------------------------------------ environment detail */

interface DetailModeProps extends Pick<ToolProps, "onOpenNode" | "onOpenTool"> {
  environment: CoreNode;
  editor: Editor;
  states: CoreNode[];
  delta: PropertyDelta;
  focusHazard: string | null;
  onEdit: (values: PropertyDelta) => void;
  onNewHazard: () => void;
}

function DetailMode({ environment, editor, states, delta, focusHazard, onEdit, onNewHazard, onOpenNode, onOpenTool }: DetailModeProps) {
  const { index, view, readOnly, link, sequenceOf, setSequence } = editor;
  const { hid } = environment;
  const [expanded, setExpanded] = useState<string | null>(focusHazard);
  const allHazards = index.list("Hazard");
  const hazards = allHazards.filter((hazard) => view.linked("HAS_HAZARD", hid, hazard.hid));
  const available = allHazards.filter((hazard) => !hazards.includes(hazard));

  const stateColumns: Column<CoreNode>[] = [
    {
      id: "valid",
      header: "Valid In",
      cell: (state) => (
        <CellCheckbox
          label={`${state.name} valid in ${environment.name}`}
          checked={view.linked("VALID_IN", state.hid, hid)}
          disabled={readOnly}
          onChange={(checked) => link("VALID_IN", state.hid, hid, checked)}
        />
      ),
    },
    {
      id: "sequence",
      header: "StateSequence",
      cell: (state) => (
        <IntegerInput compact label={`${state.name} StateSequence`} value={sequenceOf(state)} min={0} disabled={readOnly} onChange={(value) => setSequence(state, value)} />
      ),
    },
    { id: "hid", header: "HID", cell: (state) => <HidLink hid={state.hid} onOpen={onOpenNode} /> },
    { id: "name", header: "State", cell: (state) => state.name },
    { id: "description", header: "Description", cell: (state) => <span className="ui-muted">{state.shortDescription}</span> },
  ];
  const hazardColumns: Column<CoreNode>[] = [
    { id: "hid", header: "HID", sort: (hazard) => hazard.hid, cell: (hazard) => <HidLink hid={hazard.hid} onOpen={onOpenNode} /> },
    { id: "name", header: "Hazard", sort: (hazard) => hazard.name, cell: (hazard) => hazard.name },
    { id: "description", header: "Description", cell: (hazard) => <span className="ui-muted">{hazard.shortDescription}</span> },
    {
      id: "states",
      header: "States",
      numeric: true,
      cell: (hazard) => states.filter((state) => view.linked("HAS_HAZARD", state.hid, hazard.hid)).length,
    },
    {
      id: "remove",
      header: "",
      cell: (hazard) => (
        <Button
          size="sm"
          variant="ghost"
          disabled={readOnly}
          onClick={(event) => {
            event.stopPropagation();
            link("HAS_HAZARD", hid, hazard.hid, false);
          }}
        >
          Remove
        </Button>
      ),
    },
  ];
  return (
    <div className="tk-scroll">
      <Section title={`${hid} ${environment.name}`}>
        <PropertyForm
          node={environment}
          delta={delta}
          readOnly={readOnly}
          groups={["ID", "Description", "Context"]}
          exclude={["HID", "uuid", "TypeName", "OwnerEmail", "Creator", "CreatorEmail", "VersionID"]}
          onChange={(key, value) => onEdit({ [key]: value })}
        />
      </Section>
      <Section title="State Assignments" count={states.filter((state) => view.linked("VALID_IN", state.hid, hid)).length}>
        <DataTable
          label="State Assignments"
          columns={stateColumns}
          rows={states}
          rowKey={(state) => state.hid}
          rowClass={(state) => (view.changed("VALID_IN", state.hid, hid) || sequenceOf(state) !== stateSequence(state) ? "tk-staged" : undefined)}
          empty="No states"
        />
      </Section>
      <Section
        title="Hazard Associations"
        count={hazards.length}
        actions={
          <>
            <Select
              aria-label="Add existing hazard"
              value=""
              disabled={readOnly || available.length === 0}
              options={[{ value: "", label: "Add existing" }, ...available.map((hazard) => ({ value: hazard.hid, label: `${hazard.hid} ${hazard.name}` }))]}
              onChange={(event) => event.target.value && link("HAS_HAZARD", hid, event.target.value, true)}
            />
            <Button size="sm" icon={Plus} disabled={readOnly} onClick={onNewHazard}>
              New Hazard
            </Button>
            <Button size="sm" onClick={() => onOpenTool?.("reference", hid)}>
              Open Reference Tool
            </Button>
          </>
        }
      >
        <DataTable
          label="Hazard Associations"
          columns={hazardColumns}
          rows={hazards}
          rowKey={(hazard) => hazard.hid}
          rowClass={(hazard) => (view.changed("HAS_HAZARD", hid, hazard.hid) ? "tk-staged" : undefined)}
          selectedKey={expanded}
          onSelect={(hazard) => setExpanded(expanded === hazard.hid ? null : hazard.hid)}
          empty="No hazards"
          detail={(hazard) =>
            hazard.hid === expanded && (
              <fieldset className="tk-fieldset">
                <legend>Also applies to State</legend>
                <div className="tk-form tk-form-flags">
                  {states.map((state) => (
                    <Checkbox
                      key={state.hid}
                      label={state.name}
                      checked={view.linked("HAS_HAZARD", state.hid, hazard.hid)}
                      disabled={readOnly}
                      onChange={(checked) => link("HAS_HAZARD", state.hid, hazard.hid, checked)}
                    />
                  ))}
                </div>
              </fieldset>
            )
          }
        />
      </Section>
      <Section title="Summary">
        <div className="tk-diagram">
          <EnvironmentDiagram environment={environment} delta={delta} states={states} hazards={allHazards} editor={editor} onOpen={onOpenNode} />
        </div>
      </Section>
    </div>
  );
}

interface EnvironmentDiagramProps {
  environment: CoreNode;
  delta: PropertyDelta;
  states: CoreNode[];
  hazards: CoreNode[];
  editor: Editor;
  onOpen?: (hid: string) => void;
}

/** The Environment, its valid States, Hazards and allocated Losses, including staged changes. */
function EnvironmentDiagram({ environment, delta, states, hazards, editor, onOpen }: EnvironmentDiagramProps) {
  const { index, view, sequenceOf } = editor;
  const name = String(delta.Name ?? environment.name);
  const doc = String(("Context" in delta ? delta.Context : environment.properties.Context) ?? "") || null;
  const validStates = states.filter((state) => view.linked("VALID_IN", state.hid, environment.hid));
  const active = hazards.filter((hazard) =>
    [environment, ...validStates].some((owner) => view.linked("HAS_HAZARD", owner.hid, hazard.hid)),
  );
  const allocatedLosses = index
    .list("Loss")
    .filter((loss) => view.environmentOf(loss.hid) === environment.hid)
    .sort((a, b) => compareHid(a.hid, b.hid));
  // The layout reruns only when the drawn content changes, not on every render.
  const signature = JSON.stringify([
    name,
    doc,
    validStates.map((state) => [state.hid, sequenceOf(state)]),
    active.map((hazard) => [hazard.hid, [environment, ...validStates].filter((owner) => view.linked("HAS_HAZARD", owner.hid, hazard.hid)).map((owner) => owner.hid)]),
    allocatedLosses.map((loss) => [loss.hid, loss.properties.AttackTreeStatus]),
  ]);
  const scene = useMemo(() => {
    const nodes: SceneNode[] = [
      { id: environment.hid, spec: nodeSpec({ ...environment, name }, { doc }) },
      ...validStates.map((state) => ({ id: state.hid, spec: nodeSpec(state, { ordinal: sequenceOf(state) }) })),
      ...active.map((hazard) => ({ id: hazard.hid, spec: nodeSpec(hazard, { attributes: attributeRows(hazard.properties, []) }) })),
      ...allocatedLosses.map((loss) => ({ id: loss.hid, spec: nodeSpec(loss, { attributes: attributeRows(loss.properties, ["AttackTreeStatus"]) }) })),
    ];
    const connector = (type: LinkType | "HAS_ENVIRONMENT", source: CoreNode, target: CoreNode): DiagramEdge => ({
      id: `${type}/${source.hid}/${target.hid}`,
      sourceId: source.hid,
      targetId: target.hid,
      kind: "directed",
      stereotype: connectorStereotype(type, source.label, target.label),
    });
    return {
      nodes,
      edges: [
        ...validStates.map((state) => connector("VALID_IN", state, environment)),
        ...active.flatMap((hazard) =>
          [environment, ...validStates].filter((owner) => view.linked("HAS_HAZARD", owner.hid, hazard.hid)).map((owner) => connector("HAS_HAZARD", owner, hazard)),
        ),
        ...allocatedLosses.map((loss) => connector("HAS_ENVIRONMENT", loss, environment)),
      ],
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, environment]);
  return <ModelDiagram label={`${environment.name} summary`} nodes={scene.nodes} edges={scene.edges} onOpen={onOpen} />;
}

/* ------------------------------------------------------------------ matrix */

interface MatrixModeProps {
  editor: Editor;
  states: CoreNode[];
  environments: CoreNode[];
  focus: string | null;
  onOpenNode?: (hid: string) => void;
}

function MatrixMode({ editor, states, environments, focus, onOpenNode }: MatrixModeProps) {
  const { view, readOnly, link, sequenceOf, setSequence } = editor;
  const [filter, setFilter] = useState<"" | "assigned" | "unassigned">("");
  const [populated, setPopulated] = useState(false);
  /** Row order while Set Sequences is active. */
  const [order, setOrder] = useState<CoreNode[] | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  /** Order last applied; kept while its sequences are uncommitted so rows do not jump back. */
  const [applied, setApplied] = useState<string[]>([]);
  const unsaved = states.some((state) => sequenceOf(state) !== stateSequence(state));
  const rankOf = (hid: string) => {
    const at = applied.indexOf(hid);
    return at < 0 ? Infinity : at;
  };
  const ordered = unsaved && applied.length > 0 ? [...states].sort((a, b) => rankOf(a.hid) - rankOf(b.hid) || compareStates(a, b)) : states;

  const linkedStates = (environment: CoreNode) => states.filter((state) => view.linked("VALID_IN", state.hid, environment.hid));
  const columns = populated ? environments.filter((environment) => linkedStates(environment).length > 0) : environments;
  const rows =
    order ??
    ordered.filter((state) => {
      if (!filter) return true;
      return environments.some((environment) => view.linked("VALID_IN", state.hid, environment.hid)) === (filter === "assigned");
    });
  const move = (hid: string, to: number) =>
    setOrder((current) => {
      const from = current?.findIndex((state) => state.hid === hid) ?? -1;
      if (!current || from < 0 || to < 0 || to >= current.length || from === to) return current;
      const next = [...current];
      next.splice(to, 0, ...next.splice(from, 1));
      return next;
    });
  const apply = () => {
    if (!order) return;
    order.forEach((state, position) => setSequence(state, position));
    setApplied(order.map((state) => state.hid));
    setOrder(null);
  };

  if (states.length === 0) return <EmptyState title="No states" />;
  return (
    <>
      <div className="tk-bar">
        <Select
          aria-label="States"
          value={filter}
          disabled={order !== null}
          options={[
            { value: "", label: "All states" },
            { value: "assigned", label: "Assigned states" },
            { value: "unassigned", label: "Unassigned states" },
          ]}
          onChange={(event) => setFilter(event.target.value as typeof filter)}
        />
        <Checkbox label="Populated environments only" checked={populated} onChange={setPopulated} />
        <span className="ui-spacer" />
        {order ? (
          <>
            <Button size="sm" onClick={() => setOrder(null)}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" onClick={apply}>
              Apply Order
            </Button>
          </>
        ) : (
          <Button
            size="sm"
            disabled={readOnly}
            onClick={() => setOrder([...states].sort((a, b) => (sequenceOf(a) ?? Infinity) - (sequenceOf(b) ?? Infinity) || compareHid(a.hid, b.hid)))}
          >
            Set Sequences
          </Button>
        )}
      </div>
      <div className="tk-matrix">
        <table aria-label="State–Environment Matrix">
          <thead>
            <tr>
              <th scope="col">State</th>
              <th scope="col">StateSequence</th>
              {columns.map((environment) => (
                <th key={environment.hid} scope="col">
                  <span className="tk-matrix-head">
                    <HidLink hid={environment.hid} onOpen={onOpenNode} />
                    <span>{environment.name}</span>
                    <span className="ui-muted">{linkedStates(environment).length}</span>
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((state, position) => (
              <tr
                key={state.hid}
                className={cx(state.hid === focus && "tk-matrix-focus")}
                draggable={order !== null}
                onDragStart={() => setDragged(state.hid)}
                onDragEnd={() => setDragged(null)}
                onDragOver={(event) => {
                  if (!dragged) return;
                  event.preventDefault();
                  if (dragged !== state.hid) move(dragged, position);
                }}
              >
                <th scope="row">
                  <span className="tk-inline">
                    <HidLink hid={state.hid} onOpen={onOpenNode} />
                    {state.name}
                  </span>
                </th>
                <td className={sequenceOf(state) !== stateSequence(state) ? "tk-matrix-staged" : undefined}>
                  {order ? (
                    <span className="tk-inline">
                      <span className="ui-mono">{position}</span>
                      <IconButton icon={ArrowUp} label={`Move ${state.name} up`} disabled={position === 0} onClick={() => move(state.hid, position - 1)} />
                      <IconButton icon={ArrowDown} label={`Move ${state.name} down`} disabled={position === rows.length - 1} onClick={() => move(state.hid, position + 1)} />
                    </span>
                  ) : (
                    <IntegerInput compact label={`${state.name} StateSequence`} value={sequenceOf(state)} min={0} disabled={readOnly} onChange={(value) => setSequence(state, value)} />
                  )}
                </td>
                {columns.map((environment) => (
                  <td key={environment.hid} className={view.changed("VALID_IN", state.hid, environment.hid) ? "tk-matrix-staged" : undefined}>
                    <CellCheckbox
                      label={`${state.name} valid in ${environment.name}`}
                      checked={view.linked("VALID_IN", state.hid, environment.hid)}
                      disabled={readOnly || order !== null}
                      onChange={(checked) => link("VALID_IN", state.hid, environment.hid, checked)}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <EmptyState title="No matching states" />}
      </div>
    </>
  );
}

/* -------------------------------------------------------------- allocation */

interface AllocationModeProps extends Pick<ToolProps, "onOpenNode" | "onOpenTool"> {
  index: GraphIndex;
  view: StagedView;
  readOnly: boolean;
  environments: CoreNode[];
  focusAsset: string | null;
  focusLoss: string | null;
  missing: MissingTuple[];
  /** Staged changes must be resolved before Losses are generated from the stored graph. */
  staged: boolean;
  onAllocate: (loss: string, environment: string | null) => void;
  onGenerate: (scope: GenerationScope) => void;
}

function AllocationMode({
  index,
  view,
  readOnly,
  environments,
  focusAsset,
  focusLoss,
  missing,
  staged,
  onAllocate,
  onGenerate,
  onOpenNode,
  onOpenTool,
}: AllocationModeProps) {
  const [status, setStatus] = useState("");
  const [assetFilter, setAssetFilter] = useState(focusAsset ?? "");
  const [environmentFilter, setEnvironmentFilter] = useState("");
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());

  const assets = [...index.list("Asset")].sort((a, b) => compareHid(a.hid, b.hid));
  const inScope = missing.filter((tuple) => !assetFilter || tuple.asset.hid === assetFilter);
  const filtering = Boolean(status || environmentFilter);
  const groups = assets
    .filter((asset) => !assetFilter || asset.hid === assetFilter)
    .map((asset) => ({
      asset,
      losses: index
        .targets(asset.hid, "HAS_LOSS")
        .filter((loss) => {
          const environment = view.environmentOf(loss.hid);
          if (environmentFilter && environment !== environmentFilter) return false;
          if (status === "INVALIDATED") return loss.properties.AttackTreeStatus === status;
          return !status || (status === "assigned") === Boolean(environment);
        })
        .sort((a, b) => compareHid(a.hid, b.hid)),
    }))
    .filter((group) => !filtering || group.losses.length > 0);
  const toggle = (hid: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (!next.delete(hid)) next.add(hid);
      return next;
    });

  return (
    <>
      <div className="tk-bar">
        <Select
          aria-label="Allocation"
          value={status}
          options={[
            { value: "", label: "All losses" },
            { value: "unassigned", label: "Unassigned" },
            { value: "assigned", label: "Assigned" },
            { value: "INVALIDATED", label: "Invalidated" },
          ]}
          onChange={(event) => setStatus(event.target.value)}
        />
        <Select
          aria-label="Asset"
          value={assetFilter}
          options={[{ value: "", label: "All assets" }, ...assets.map((asset) => ({ value: asset.hid, label: `${asset.hid} ${asset.name}` }))]}
          onChange={(event) => setAssetFilter(event.target.value)}
        />
        <Select
          aria-label="Environment"
          value={environmentFilter}
          options={[{ value: "", label: "All environments" }, ...environments.map((node) => ({ value: node.hid, label: node.name }))]}
          onChange={(event) => setEnvironmentFilter(event.target.value)}
        />
        <span className="ui-spacer" />
        <span className="ui-muted">{inScope.length} missing</span>
        <Button
          size="sm"
          disabled={readOnly || staged || inScope.length === 0}
          title={staged ? "Commit or revert staged changes first" : undefined}
          onClick={() => onGenerate({ asset: assetFilter || undefined })}
        >
          Generate Missing
        </Button>
      </div>
      {groups.length === 0 ? (
        <EmptyState title={assets.length === 0 ? "No assets" : "No matching losses"} />
      ) : (
        <div className="ui-table-wrap tk-main">
          <table className="ui-table" aria-label="Loss Allocation">
            <thead>
              <tr>
                {["Loss", "Name", "Criticality", "Assurance", "Environment", "Attack Tree", "Tree Valid"].map((title) => (
                  <th key={title} scope="col">
                    {title}
                  </th>
                ))}
                <th scope="col" className="ui-numeric">
                  Paths
                </th>
                <th scope="col" />
              </tr>
            </thead>
            <tbody>
              {groups.map(({ asset, losses }) => {
                const open = !collapsed.has(asset.hid);
                const Chevron = open ? ChevronDown : ChevronRight;
                return (
                  <Fragment key={asset.hid}>
                    <tr className="tk-group">
                      <th scope="rowgroup" colSpan={8}>
                        <span className="tk-inline">
                          <button type="button" className="tk-sort" aria-expanded={open} onClick={() => toggle(asset.hid)}>
                            <Chevron size={14} strokeWidth={1.5} aria-hidden="true" />
                            {asset.name}
                          </button>
                          <HidLink hid={asset.hid} onOpen={onOpenNode} />
                          <span className="ui-count">{losses.length}</span>
                        </span>
                      </th>
                      <td>
                        <Button size="sm" variant="ghost" onClick={() => onOpenTool?.("assets", asset.hid, "detail")}>
                          Open Asset Manager
                        </Button>
                      </td>
                    </tr>
                    {open &&
                      losses.map((loss) => {
                        const environment = view.environmentOf(loss.hid);
                        const changed = environment !== (index.out(loss.hid, "HAS_ENVIRONMENT")[0]?.targetHID ?? null);
                        return (
                          <tr key={loss.hid} className={cx(changed && "tk-staged")} aria-selected={loss.hid === focusLoss || undefined}>
                            <td>
                              <HidLink hid={loss.hid} onOpen={onOpenNode} />
                            </td>
                            <td>{loss.name}</td>
                            <td>{criticalitiesOf(loss.properties).join(", ")}</td>
                            <td>{assurancesOf(loss.properties).map(assuranceLabel).join(", ")}</td>
                            <td>
                              <span className="tk-inline tk-nowrap">
                                <Select
                                  aria-label={`${loss.hid} Environment`}
                                  value={environment ?? ""}
                                  disabled={readOnly}
                                  options={[{ value: "", label: "Unassigned" }, ...environments.map((node) => ({ value: node.hid, label: node.name }))]}
                                  onChange={(event) => onAllocate(loss.hid, event.target.value || null)}
                                />
                                {!environment && <Badge tone="warning">Unassigned</Badge>}
                              </span>
                            </td>
                            <td>
                              <AttackTreeBadge loss={loss} />
                            </td>
                            <td>{loss.properties.TreeIsValid === true ? "Yes" : "No"}</td>
                            <td className="ui-numeric">{String(loss.properties.PathCount ?? "Null")}</td>
                            <td>
                              <Button size="sm" variant="ghost" onClick={() => onOpenTool?.("loss", loss.hid)}>
                                Open in Loss Tool
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function TupleTable({ tuples }: { tuples: MissingTuple[] }) {
  const reused = tuples.filter((tuple) => tuple.reuse).length;
  const goals = tuples.filter((tuple) => !tuple.goalExists).length;
  const columns: Column<MissingTuple>[] = [
    { id: "asset", header: "Asset", sort: (t) => t.asset.name, cell: (t) => t.asset.name },
    { id: "criticality", header: "Criticality", sort: (t) => t.criticality, cell: (t) => t.criticality },
    { id: "assurance", header: "Assurance", sort: (t) => t.assurance, cell: (t) => assuranceLabel(t.assurance) },
    { id: "environment", header: "Environment", sort: (t) => t.environment.name, cell: (t) => t.environment.name },
    { id: "loss", header: "Loss", cell: (t) => (t.reuse ? `Allocate ${t.reuse.hid}` : "Create") },
  ];
  return (
    <>
      <span>
        {[
          `${plural(tuples.length - reused, "Loss", "Losses")} created`,
          ...(reused ? [`${reused} allocated`] : []),
          `${plural(goals, "Root Goal")} created`,
        ].join(", ")}
      </span>
      <DataTable label="Missing Losses" columns={columns} rows={tuples} rowKey={(tuple) => tuple.key} empty="None" />
    </>
  );
}

/* ----------------------------------------------------------------- exports */

function environmentSummary(soiHID: string, soiName: string, environments: CoreNode[], index: GraphIndex): string {
  const cell = markdownCell;
  const table = (title: string, nodes: CoreNode[], header: string[], row: (node: CoreNode) => unknown[]) => [
    `### ${title}`,
    "",
    ...(nodes.length > 0 ? [tableExport([header, ...nodes.map(row)], "md")] : ["None"]),
    "",
  ];
  return [
    `# Environment Summary`,
    "",
    `${cell(soiHID)} ${cell(soiName)}`,
    "",
    ...environments.flatMap((environment) => [
      `## ${cell(environment.hid)} ${cell(environment.name)}`,
      "",
      ...[environment.shortDescription, environment.longDescription, environment.properties.Context].flatMap((text) => (text ? [cell(text), ""] : [])),
      ...table("States", index.sources(environment.hid, "VALID_IN").sort(compareStates), ["HID", "Name", "StateSequence"], (state) => [state.hid, state.name, stateSequence(state) ?? ""]),
      ...table("Hazards", index.targets(environment.hid, "HAS_HAZARD"), ["HID", "Name", "Description"], (hazard) => [hazard.hid, hazard.name, hazard.shortDescription]),
      ...table("Losses", index.sources(environment.hid, "HAS_ENVIRONMENT", "Loss"), ["HID", "Name", "AttackTreeStatus"], (loss) => [loss.hid, loss.name, loss.properties.AttackTreeStatus]),
    ]),
  ].join("\n");
}

function matrixCsv(states: CoreNode[], environments: CoreNode[], index: GraphIndex): string {
  return tableExport(
    [
      ["State HID", "State", "StateSequence", ...environments.map((environment) => `${environment.hid} ${environment.name}`)],
      ...states.map((state) => {
        const valid = new Set(index.out(state.hid, "VALID_IN").map((relationship) => relationship.targetHID));
        return [state.hid, state.name, stateSequence(state) ?? "", ...environments.map((environment) => (valid.has(environment.hid) ? "VALID_IN" : ""))];
      }),
    ],
    "csv",
  );
}

function allocationCsv(index: GraphIndex): string {
  return tableExport(
    [
      ["Asset HID", "Asset", "Loss HID", "Loss", "Criticality", "Assurance", "Environment HID", "Environment", "AttackTreeStatus", "TreeIsValid", "PathCount"],
      ...index.list("Asset").flatMap((asset) =>
        index.targets(asset.hid, "HAS_LOSS").map((loss) => {
          const environment = index.targets(loss.hid, "HAS_ENVIRONMENT")[0];
          return [
            asset.hid,
            asset.name,
            loss.hid,
            loss.name,
            criticalitiesOf(loss.properties).join("; "),
            assurancesOf(loss.properties).map(assuranceLabel).join("; "),
            environment?.hid,
            environment?.name ?? "Unassigned",
            loss.properties.AttackTreeStatus,
            loss.properties.TreeIsValid,
            loss.properties.PathCount,
          ];
        }),
      ),
    ],
    "csv",
  );
}
