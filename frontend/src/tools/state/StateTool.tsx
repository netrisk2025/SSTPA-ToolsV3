import { ArrowRight, Plus } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useSoIGraph } from "@/api/queries";
import { ToolShell } from "@/components/shell/ToolShell";
import { SysMLDiagramCanvas, type DiagramCanvasHandle } from "@/components/sysml";
import { Button, Checkbox, ConfirmDialog, EmptyState, Input, Select, Textarea } from "@/components/ui/Primitives";
import type { CoreNode, CoreRelationship } from "@/types/models";
import {
  applyDraft,
  createNode,
  createRel,
  deleteNode,
  deleteRel,
  diagramExports,
  errorText,
  fileName,
  isStaged,
  labelLegend,
  labelOfHid,
  Legend,
  linked,
  ListPane,
  manifestFor,
  newTempId,
  NO_SOI,
  NodeHeader,
  NodeRow,
  NodeSelect,
  nodesOf,
  nodeTitle,
  PropertyEditor,
  RelationSection,
  Section,
  StageDialog,
  StatusList,
  updateRel,
  useAutoLayout,
  useCenterOnce,
  useCommitFlow,
  useFilter,
  useLocalPositions,
  useModelPanel,
  useStaging,
  useToolHost,
  type ToolProps,
} from "../navigator/toolkit";
import {
  contextOf,
  criteria,
  filterStates,
  governorOf,
  KIND_LEGEND,
  kindOf,
  lossesWithoutStates,
  NO_FILTER,
  RELATED,
  stateScene,
  statesOf,
  TRANSITION_KINDS,
  transitionsOf,
  type StateDisplay,
  type StateFilter,
  type TransitionKind,
} from "./scene";

type Mode = "diagram" | "context" | "criteria";
const MODES: Array<{ value: Mode; label: string }> = [
  { value: "diagram", label: "Diagram" },
  { value: "context", label: "Context" },
  { value: "criteria", label: "Criteria / Relationships" },
];
const KINDS = TRANSITION_KINDS.map((value) => ({ value, label: value }));
const PROPERTY_KEYS: Partial<Record<CoreNode["label"], string[]>> = {
  State: ["Name", "StateSequence", "Priority", "ResidualRiskNote"],
  Requirement: ["Name", "RStatement", "VMethod", "VStatement", "Orphan", "Barren"],
  Environment: ["Name", "Context"],
};

interface TransitionValue {
  TransitionKind: TransitionKind;
  Trigger: string;
  GuardCondition: string;
  Rationale: string;
  countermeasure: string;
}
const NEW_TRANSITION: TransitionValue = { TransitionKind: "FUNCTIONAL", Trigger: "", GuardCondition: "", Rationale: "", countermeasure: "" };

/** Both identifiers are stored; the backend checks one against the other. */
function transitionProperties(value: Partial<TransitionValue>, countermeasures: CoreNode[]) {
  const { countermeasure, ...rest } = value;
  const properties: Record<string, unknown> = Object.fromEntries(Object.entries(rest).map(([key, text]) => [key, text || null]));
  const governor = countermeasures.find((node) => node.hid === countermeasure);
  if (value.TransitionKind === "FUNCTIONAL" || countermeasure !== undefined) {
    properties.RequiredByCountermeasureHID = value.TransitionKind === "FUNCTIONAL" ? null : (governor?.hid ?? null);
    properties.RequiredByCountermeasureUUID = value.TransitionKind === "FUNCTIONAL" ? null : (governor?.uuid ?? null);
  }
  return properties;
}

function TransitionFields({
  value,
  countermeasures,
  disabled,
  onChange,
}: {
  value: TransitionValue;
  countermeasures: CoreNode[];
  disabled?: boolean;
  onChange: (change: Partial<TransitionValue>) => void;
}) {
  return (
    <>
      <Select
        label="TransitionKind"
        options={KINDS}
        value={value.TransitionKind}
        disabled={disabled}
        onChange={(event) => onChange({ TransitionKind: event.target.value as TransitionKind })}
      />
      {value.TransitionKind !== "FUNCTIONAL" && (
        <Select
          label="RequiredByCountermeasure"
          value={value.countermeasure}
          disabled={disabled}
          error={value.countermeasure ? null : "Required"}
          options={[{ value: "", label: "Select" }, ...countermeasures.map((node) => ({ value: node.hid, label: nodeTitle(node) }))]}
          onChange={(event) => onChange({ countermeasure: event.target.value })}
        />
      )}
      <Input label="Trigger" value={value.Trigger} disabled={disabled} onChange={(event) => onChange({ Trigger: event.target.value })} />
      <Input
        label="GuardCondition"
        value={value.GuardCondition}
        disabled={disabled}
        onChange={(event) => onChange({ GuardCondition: event.target.value })}
      />
      <Textarea label="Rationale" value={value.Rationale} disabled={disabled} onChange={(event) => onChange({ Rationale: event.target.value })} />
    </>
  );
}

function NewTransition({
  states,
  countermeasures,
  existing,
  source: initial,
  onClose,
  onCreate,
}: {
  states: CoreNode[];
  countermeasures: CoreNode[];
  existing: CoreRelationship[];
  source: string;
  onClose: () => void;
  onCreate: (source: string, target: string, properties: Record<string, unknown>) => boolean;
}) {
  const [source, setSource] = useState(initial);
  const [target, setTarget] = useState("");
  const [value, setValue] = useState(NEW_TRANSITION);
  const duplicate = existing.some((rel) => rel.sourceHID === source && rel.targetHID === target);
  const governed = value.TransitionKind === "FUNCTIONAL" || value.countermeasure;
  return (
    <StageDialog
      title="New Transition"
      open
      disabled={!source || !target || duplicate || !governed}
      onClose={onClose}
      onStage={() => onCreate(source, target, transitionProperties(value, countermeasures))}
    >
      <NodeSelect label="first" nodes={states} value={source} onChange={setSource} />
      <NodeSelect label="then" nodes={states} value={target} onChange={setTarget} />
      {duplicate && <div className="ui-notice ui-tone-warning">Transition exists. Set its TransitionKind to BOTH instead.</div>}
      <TransitionFields value={value} countermeasures={countermeasures} onChange={(change) => setValue({ ...value, ...change })} />
    </StageDialog>
  );
}

function NewState({ onClose, onCreate }: { onClose: () => void; onCreate: (properties: Record<string, unknown>) => boolean }) {
  const [name, setName] = useState("");
  const [sequence, setSequence] = useState("");
  const invalid = sequence !== "" && !/^\d+$/.test(sequence);
  return (
    <StageDialog
      title="New State"
      open
      disabled={!name.trim() || invalid}
      onClose={onClose}
      onStage={() => onCreate({ Name: name.trim(), StateSequence: sequence === "" ? null : Number(sequence) })}
    >
      <Input label="Name" value={name} data-autofocus onChange={(event) => setName(event.target.value)} />
      <Input
        label="StateSequence"
        inputMode="numeric"
        value={sequence}
        error={invalid ? "Non-negative integer" : null}
        onChange={(event) => setSequence(event.target.value)}
      />
    </StageDialog>
  );
}

function StateView(props: ToolProps) {
  const { context } = props;
  const soiHID = context.soiHID || NO_SOI;
  const host = useToolHost(props);
  const focusLabel = context.focusNodeLabel ?? labelOfHid(context.focusNodeHID);
  const focusHid = context.focusNodeHID ?? null;
  const analytical = focusLabel === "Countermeasure" || focusLabel === "Hazard" || focusLabel === "Requirement";
  const [mode, setMode] = useState<Mode>(
    MODES.find(({ value }) => value === context.launchMode)?.value ?? (analytical ? "context" : focusLabel === "Loss" ? "criteria" : "diagram"),
  );
  const [selected, setSelected] = useState<string | null>(focusLabel && RELATED.includes(focusLabel) ? focusHid : null);
  const [focus, setFocus] = useState<string | null>(focusLabel && RELATED.includes(focusLabel) ? focusHid : null);
  const [onlyContext, setOnlyContext] = useState(true);
  const [display, setDisplay] = useState<StateDisplay>({
    hid: true,
    name: true,
    description: false,
    criteria: true,
    hazards: false,
    countermeasures: false,
    requirements: false,
    environment: focusLabel === "Environment" ? (focusHid ?? "") : "",
  });
  const [chosen, setFilter] = useState<StateFilter | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [creating, setCreating] = useState<"state" | "transition" | null>(null);
  const [removing, setRemoving] = useState<CoreNode | null>(null);
  const canvas = useRef<DiagramCanvasHandle>(null);
  const svg = useRef<SVGSVGElement>(null);

  const query = useSoIGraph(context.soiHID, 6);
  const staging = useStaging({ slug: "state", context });
  const committed = useMemo(() => applyDraft(query.data?.nodes ?? [], query.data?.relationships ?? [], {}), [query.data]);
  const graph = useMemo(
    () => applyDraft(query.data?.nodes ?? [], query.data?.relationships ?? [], staging.draft, context.user.userName),
    [query.data, staging.draft, context.user.userName],
  );
  const states = useMemo(() => statesOf(graph, soiHID), [graph, soiHID]);
  const transitions = useMemo(() => transitionsOf(graph), [graph]);
  const environments = nodesOf(graph, soiHID, "Environment");
  const countermeasures = nodesOf(graph, soiHID, "Countermeasure");
  const governors = countermeasures.filter((node) => !isStaged(node.hid));
  const security = nodesOf(graph, soiHID, "Security")[0];

  // Launched from a Loss, the criteria view covers its Environment.
  const lossEnvironment = focusLabel === "Loss" && focusHid ? (linked(graph, focusHid, "HAS_ENVIRONMENT")[0]?.node.hid ?? "") : "";
  const filter = useMemo<StateFilter>(
    () => chosen ?? { ...NO_FILTER, environment: focusLabel === "Environment" ? (focusHid ?? "") : lossEnvironment },
    [chosen, focusLabel, focusHid, lossEnvironment],
  );

  const blockers = useMemo(() => {
    const pairs = new Set<string>();
    return transitions.flatMap((rel) => {
      const pair = `${rel.sourceHID}|${rel.targetHID}`;
      const repeated = pairs.has(pair);
      pairs.add(pair);
      const edited = isStaged(rel.id) || graph.changed.has(rel.id);
      const governor = graph.byHid.get(governorOf(rel));
      return [
        ...(repeated ? [`Duplicate transition ${rel.sourceHID} → ${rel.targetHID}`] : []),
        ...(edited && kindOf(rel) !== "FUNCTIONAL" && governor?.label !== "Countermeasure"
          ? [`Transition ${rel.sourceHID} → ${rel.targetHID}: Countermeasure required`]
          : []),
      ];
    });
  }, [transitions, graph]);
  const warnings = useMemo(() => {
    if (!staging.count) return [];
    const before = lossesWithoutStates(committed);
    return [...lossesWithoutStates(graph)].filter((hid) => !before.has(hid)).map((hid) => `${hid}: no valid State remains`);
  }, [committed, graph, staging.count]);
  const { actions, modal, error } = useCommitFlow({
    slug: "state",
    context,
    staging,
    nodes: graph.byHid,
    blockers,
    onCommitted: ({ createdNodes }) => {
      const hidOf = (id: string | null) => createdNodes.find(({ tempId }) => tempId === id)?.hid ?? id;
      setSelected((id) => (id?.startsWith("~") ? null : hidOf(id)));
      setFocus(hidOf);
    },
  });

  /* ---- scene ---- */
  const focused = (focus && graph.byHid.get(focus)) || undefined;
  const related = useMemo(() => (focused ? contextOf(graph, focused) : null), [graph, focused]);
  const scene = useMemo(() => {
    const everything = { states: new Set(states.map((node) => node.hid)), transitions: new Set(transitions.map((rel) => rel.id)) };
    if (mode === "criteria") return stateScene(graph, states, filterStates(graph, states, filter), display);
    if (mode === "context")
      return related && focused
        ? stateScene(
            graph,
            states,
            { ...(onlyContext ? related : everything), focus: focused },
            { ...display, hazards: true, countermeasures: true, requirements: true },
          )
        : { nodes: [], edges: [], core: [] };
    return stateScene(graph, states, everything, display);
  }, [mode, graph, states, transitions, filter, display, related, focused, onlyContext]);
  const overlays = [display.hazards, display.countermeasures, display.requirements, display.environment];
  const sceneKey = [mode, mode === "context" && [focus, onlyContext], mode === "criteria" && Object.values(filter), overlays].join("|");
  const local = useLocalPositions(sceneKey);
  const layout = useAutoLayout({ ...scene, direction: "RIGHT", gap: display.criteria ? 150 : 70, lane: display.criteria ? 80 : 0, sceneKey, pinned: local.positions });
  useCenterOnce(canvas, focusLabel === "State" ? focusHid : null, layout.nodes);
  const highlight = mode === "context" && !onlyContext && related && focus ? related : null;

  const transition = selected ? transitions.find((rel) => rel.id === selected) : undefined;
  const node = selected ? graph.byHid.get(selected) : undefined;
  const select = (id: string) => {
    setSelected(id);
    setInspectorOpen(true);
    const target = graph.byHid.get(id);
    if (mode === "context" && target && RELATED.includes(target.label)) setFocus(id);
    else if (target) canvas.current?.centerOn(id);
  };
  const model = useModelPanel({
    slug: "state",
    context,
    selection: node ? [node.hid] : transition ? [transition.sourceHID, transition.targetHID] : scene.core.map(({ hid }) => hid),
    canvasStaged: staging.count > 0,
    onSelectHid: select,
  });

  /* ---- list ---- */
  const listed =
    mode === "context"
      ? [
          ...states,
          ...countermeasures,
          ...nodesOf(graph, soiHID, "Hazard"),
          ...nodesOf(graph, soiHID, "Requirement").filter((item) =>
            linked(graph, item.hid, "HAS_REQUIREMENT", "in").some((owner) => owner.node.label === "Countermeasure"),
          ),
        ]
      : states;
  const { matches, input } = useFilter(listed, (item) => `${item.hid} ${item.uuid} ${item.name}`);

  /* ---- inspector ---- */
  const section = node && { subject: node, graph, staging, onSelect: select };
  const transitionRow = (rel: CoreRelationship, far: string) => (
    <li key={rel.id} className="nv-item">
      <button type="button" onClick={() => setSelected(rel.id)}>
        <span className="ui-mono nv-hid">{isStaged(far) ? "staged" : far}</span>
        <span className="nv-name">{graph.byHid.get(far)?.name}</span>
        <span className="nv-item-note">
          {kindOf(rel)} {criteria(rel)}
        </span>
      </button>
    </li>
  );
  const stateInspector = node?.label === "State" && section && (
    <>
      <RelationSection {...section} title="Environments (VALID_IN)" type="VALID_IN" label="Environment" />
      <Section
        title="Transitions"
        actions={
          staging.canEdit && (
            <Button size="sm" variant="ghost" icon={Plus} onClick={() => setCreating("transition")}>
              Transition
            </Button>
          )
        }
      >
        <ul className="nv-list" aria-label="Outgoing">
          {(graph.out.get(node.hid) ?? []).filter((rel) => rel.type === "TRANSITIONS_TO").map((rel) => transitionRow(rel, rel.targetHID))}
        </ul>
        <div className="nv-group">Incoming</div>
        <ul className="nv-list" aria-label="Incoming">
          {(graph.in.get(node.hid) ?? []).filter((rel) => rel.type === "TRANSITIONS_TO").map((rel) => transitionRow(rel, rel.sourceHID))}
        </ul>
      </Section>
      <RelationSection {...section} title="Hazards" type="HAS_HAZARD" label="Hazard" create={{}} />
      <RelationSection
        {...section}
        title="Countermeasures"
        type="APPLIES_TO_STATE"
        label="Countermeasure"
        direction="in"
        create={{ owner: security ? { hid: security.hid, type: "HAS_COUNTERMEASURE" } : null }}
      />
      {staging.canEdit && (
        <div className="nv-actions">
          <Button size="sm" variant="danger" onClick={() => setRemoving(node)}>
            Delete
          </Button>
        </div>
      )}
    </>
  );
  const nodeInspector = node && section && (
    <>
      <NodeHeader node={node} soiHID={context.soiHID} host={host} />
      <PropertyEditor node={node} graph={graph} staging={staging} soiHID={context.soiHID} keys={PROPERTY_KEYS[node.label] ?? ["Name"]} />
      {stateInspector}
      {node.label === "Countermeasure" && (
        <>
          <RelationSection {...section} title="States" type="APPLIES_TO_STATE" label="State" />
          <Section title="Governed Transitions">
            <ul className="nv-list">
              {transitions
                .filter((rel) => governorOf(rel) === node.hid)
                .map((rel) => (
                  <li key={rel.id} className="nv-item">
                    <button type="button" onClick={() => setSelected(rel.id)}>
                      <span className="ui-mono nv-hid">
                        {rel.sourceHID} → {rel.targetHID}
                      </span>
                      <span className="nv-item-note">{criteria(rel)}</span>
                    </button>
                  </li>
                ))}
            </ul>
          </Section>
          <RelationSection {...section} title="Requirements" type="HAS_REQUIREMENT" label="Requirement" create={{}} />
        </>
      )}
      {node.label === "Hazard" && <RelationSection {...section} title="States" type="HAS_HAZARD" label="State" direction="in" />}
      {node.label === "Requirement" && (
        <RelationSection {...section} title="Countermeasures" type="HAS_REQUIREMENT" label="Countermeasure" direction="in" />
      )}
      {node.label === "Environment" && <RelationSection {...section} title="States" type="VALID_IN" label="State" direction="in" />}
    </>
  );
  const transitionInspector = transition && (
    <>
      <header className="nv-node">
        <span className="ui-mono nv-stereotype">«transition»</span>
        <h2>
          {graph.byHid.get(transition.sourceHID)?.name} <ArrowRight size={14} aria-label="to" /> {graph.byHid.get(transition.targetHID)?.name}
        </h2>
      </header>
      <div className="nv-fields">
        <TransitionFields
          value={{
            TransitionKind: kindOf(transition),
            Trigger: String(transition.properties.Trigger ?? ""),
            GuardCondition: String(transition.properties.GuardCondition ?? ""),
            Rationale: String(transition.properties.Rationale ?? ""),
            countermeasure: governorOf(transition),
          }}
          countermeasures={governors}
          disabled={!staging.canEdit}
          onChange={(change) =>
            staging.stage(updateRel(transition.id, transitionProperties(change, governors), graph.baseRels.get(transition.id)))
          }
        />
      </div>
      {[...new Set([transition.sourceHID, transition.targetHID, governorOf(transition)].filter(Boolean))].map((hid) => {
        const end = graph.byHid.get(hid);
        if (!end) return null;
        const hazards = linked(graph, hid, "HAS_HAZARD").map((item) => item.node);
        const measures = linked(graph, hid, "APPLIES_TO_STATE", "in").map((item) => item.node);
        const requirements = linked(graph, hid, "HAS_REQUIREMENT").map((item) => item.node);
        return (
          <Section key={hid} title={end.label}>
            <ul className="nv-list">
              {[end, ...hazards, ...measures, ...requirements].map((item) => (
                <NodeRow key={item.hid} node={item} onSelect={() => select(item.hid)} />
              ))}
            </ul>
          </Section>
        );
      })}
      {staging.canEdit && (
        <div className="nv-actions">
          <Button
            size="sm"
            variant="danger"
            onClick={() => {
              if (staging.stage(deleteRel(transition.id))) setSelected(null);
            }}
          >
            Delete Transition
          </Button>
        </div>
      )}
    </>
  );
  const inspector = transitionInspector || nodeInspector || <EmptyState title="No selection" />;

  const toggle = (key: "hid" | "name" | "description" | "criteria" | "hazards" | "countermeasures" | "requirements", label: string) => (
    <Checkbox label={label} checked={display[key]} onChange={(checked) => setDisplay({ ...display, [key]: checked })} />
  );
  const pick = (key: keyof StateFilter, label: string, nodes: CoreNode[]) => (
    <NodeSelect label={label} placeholder="All" nodes={nodes} value={filter[key]} onChange={(hid) => setFilter({ ...filter, [key]: hid })} />
  );
  const visible = new Set(scene.edges.map(({ id }) => id));
  const empty = !context.soiHID
    ? "Select a System of Interest"
    : query.isPending || layout.busy
      ? "Loading"
      : mode === "context" && !focused
        ? "Select a State, Countermeasure, Hazard or Requirement"
        : states.length
          ? "No matching States"
          : "No States";

  return (
    <ToolShell
      manifest={manifestFor("state")}
      context={context}
      modes={MODES}
      mode={mode}
      onModeChange={(next) => {
        if (next === "context" && node && RELATED.includes(node.label)) setFocus(node.hid);
        setMode(next);
      }}
      toolbar={
        <>
          <Button size="sm" icon={Plus} disabled={!staging.canEdit || !context.soiHID} title={staging.locked ?? undefined} onClick={() => setCreating("state")}>
            State
          </Button>
          <Button
            size="sm"
            icon={Plus}
            disabled={!staging.canEdit || !states.length}
            title={staging.locked ?? undefined}
            onClick={() => setCreating("transition")}
          >
            Transition
          </Button>
        </>
      }
      actions={{ ...actions, exports: diagramExports(svg, fileName("State", context.soiHID, mode), layout.nodes.length > 0) }}
      stagedCount={staging.count}
      error={error ?? layout.error ?? (query.error ? errorText(query.error) : null)}
      status={
        <div className="nv-status">
          {mode === "criteria" && (
            <>
              <Select
                label="TransitionKind"
                options={[{ value: "", label: "All" }, ...KINDS]}
                value={filter.kind}
                onChange={(event) => setFilter({ ...filter, kind: event.target.value })}
              />
              {pick("countermeasure", "Countermeasure", countermeasures)}
              {pick("hazard", "Hazard", nodesOf(graph, soiHID, "Hazard"))}
              {pick("requirement", "Requirement", nodesOf(graph, soiHID, "Requirement"))}
              {pick("environment", "VALID_IN", environments)}
            </>
          )}
          {mode === "context" && <Checkbox label="Context only" checked={onlyContext} onChange={setOnlyContext} />}
          {toggle("hid", "HID")}
          {toggle("name", "Name")}
          {toggle("description", "Description")}
          {toggle("criteria", "Criteria")}
          {mode !== "context" && (
            <>
              {toggle("hazards", "Hazards")}
              {toggle("countermeasures", "Countermeasures")}
              {toggle("requirements", "Requirements")}
            </>
          )}
          <Select
            label="Environment"
            value={display.environment}
            options={[
              { value: "", label: "Off" },
              { value: "all", label: "All" },
              ...environments.map((item) => ({ value: item.hid, label: nodeTitle(item) })),
            ]}
            onChange={(event) => setDisplay({ ...display, environment: event.target.value })}
          />
          {local.positions && Object.keys(local.positions).length > 0 && (
            <Button size="sm" onClick={local.reset}>
              Re-layout
            </Button>
          )}
          <StatusList blockers={blockers} warnings={warnings} />
        </div>
      }
      inspector={inspector}
      inspectorOpen={inspectorOpen}
      onInspectorOpenChange={setInspectorOpen}
      {...model}
    >
      <div className="nv-split">
        <ListPane title={mode === "context" ? "Context" : "States"} filter={input}>
          <ul className="nv-list">
            {matches.map((item) => (
              <NodeRow
                key={item.hid}
                node={item}
                selected={item.hid === (mode === "context" ? focus : selected)}
                onSelect={() => select(item.hid)}
                detail={
                  item.label === "State" ? (
                    <span className="nv-item-note">StateSequence {String(item.properties.StateSequence ?? "Not Set")}</span>
                  ) : undefined
                }
              />
            ))}
          </ul>
        </ListPane>
        <div className="nv-stage">
          <SysMLDiagramCanvas
            nodes={layout.nodes}
            edges={layout.edges}
            sceneKey={layout.sceneKey}
            label="State diagram"
            selectedId={selected}
            onSelect={(target) => setSelected(target.type === "canvas" ? null : target.id)}
            onNodeOpen={select}
            onNodeMove={local.move}
            highlightedNodeIds={highlight && focus ? new Set([...highlight.states, focus]) : null}
            highlightedEdgeIds={highlight ? highlight.transitions : null}
            handleRef={canvas}
            svgRef={svg}
            showMinimap
            empty={
              <EmptyState
                title={empty}
                action={
                  empty === "No States" && staging.canEdit ? (
                    <Button icon={Plus} onClick={() => setCreating("state")}>
                      New State
                    </Button>
                  ) : undefined
                }
              />
            }
          >
            {layout.nodes.length > 0 && <Legend items={[...labelLegend(scene.core), ...KIND_LEGEND]} />}
          </SysMLDiagramCanvas>
          {mode === "criteria" && (
            <div className="ui-table-wrap nv-table-dock">
              <table className="ui-table">
                <thead>
                  <tr>
                    <th>first</th>
                    <th>then</th>
                    <th>TransitionKind</th>
                    <th>Trigger</th>
                    <th>GuardCondition</th>
                    <th>Rationale</th>
                    <th>Countermeasure</th>
                    <th className="ui-numeric">Priority</th>
                    <th>ResidualRiskNote</th>
                  </tr>
                </thead>
                <tbody>
                  {transitions
                    .filter(({ id }) => visible.has(id))
                    .map((rel) => {
                      const source = graph.byHid.get(rel.sourceHID);
                      const target = graph.byHid.get(rel.targetHID);
                      return (
                        <tr key={rel.id} aria-selected={rel.id === selected} onClick={() => setSelected(rel.id)}>
                          <td>{source ? nodeTitle(source) : rel.sourceHID}</td>
                          <td>{target ? nodeTitle(target) : rel.targetHID}</td>
                          <td className="ui-mono">{kindOf(rel)}</td>
                          <td>{String(rel.properties.Trigger ?? "")}</td>
                          <td>{String(rel.properties.GuardCondition ?? "")}</td>
                          <td>{String(rel.properties.Rationale ?? "")}</td>
                          <td className="ui-mono">{governorOf(rel)}</td>
                          <td className="ui-numeric">{String(source?.properties.Priority ?? "")}</td>
                          <td>{String(source?.properties.ResidualRiskNote ?? "")}</td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
      {modal}
      {creating === "state" && (
        <NewState
          onClose={() => setCreating(null)}
          onCreate={(properties) => {
            const tempId = newTempId();
            const staged = staging.stage(
              createNode({ tempId, label: "State", parentId: context.soiHID, parentRelType: "EXHIBITS", properties }),
            );
            if (staged) {
              setSelected(tempId);
              setInspectorOpen(true);
            }
            return staged;
          }}
        />
      )}
      {creating === "transition" && (
        <NewTransition
          states={states}
          countermeasures={governors}
          existing={transitions}
          source={node?.label === "State" ? node.hid : ""}
          onClose={() => setCreating(null)}
          onCreate={(sourceId, targetId, properties) => staging.stage(createRel({ type: "TRANSITIONS_TO", sourceId, targetId, properties }))}
        />
      )}
      <ConfirmDialog
        open={removing !== null}
        danger
        title={`Delete ${removing ? nodeTitle(removing) : ""}?`}
        confirmLabel="Stage deletion"
        message={
          removing && (
            <ul className="nv-list ui-mono">
              {[...(graph.in.get(removing.hid) ?? []), ...(graph.out.get(removing.hid) ?? [])].map((rel) => (
                <li key={rel.id}>{`${rel.sourceHID} ${rel.type} ${rel.targetHID}`}</li>
              ))}
            </ul>
          )
        }
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing && staging.stage(deleteNode(removing.hid))) setSelected(null);
          setRemoving(null);
        }}
      />
    </ToolShell>
  );
}

export function StateTool(props: ToolProps) {
  const { soiHID, focusNodeHID, launchMode } = props.context;
  return <StateView key={[soiHID, focusNodeHID, launchMode].join("|")} {...props} />;
}
export default StateTool;
