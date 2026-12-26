import { Plus } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useSoIGraph } from "@/api/queries";
import { ToolShell } from "@/components/shell/ToolShell";
import { SysMLDiagramCanvas, type DiagramContextMenuEvent, type Point, type Viewport } from "@/components/sysml";
import {
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  ContextMenu,
  EmptyState,
  Input,
  Select,
  Textarea,
  type MenuItem,
} from "@/components/ui/Primitives";
import { downloadText } from "@/domain/sysmlFormat";
import type { CoreNode } from "@/types/models";
import {
  applyDraft,
  chain,
  createNode,
  createRel,
  deleteNode,
  deleteRel,
  diagramExports,
  errorText,
  fileName,
  isOwnershipOfStaged,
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
  reaches,
  RelationSection,
  Section,
  StageDialog,
  StatusList,
  storedViewport,
  updateNode,
  updateRel,
  useCommitFlow,
  useFilter,
  useModelPanel,
  useStaging,
  useToolHost,
  type Draft,
  type StageStep,
  type ToolProps,
} from "../navigator/toolkit";
import {
  ACTOR_TYPES,
  actorNodeId,
  actorsOf,
  completeness,
  hardRules,
  layoutDrift,
  membersOf,
  nextActorId,
  useCaseMarkdown,
  useCaseReport,
  type Actor,
  type ActorType,
  type Finding,
} from "./model";
import { useCaseLayout, useCaseScene } from "./scene";

type Mode = "list" | "edit" | "validation" | "export";
const MODES: Array<{ value: Mode; label: string }> = [
  { value: "list", label: "List" },
  { value: "edit", label: "Edit" },
  { value: "validation", label: "Validation" },
  { value: "export", label: "Export" },
];
const USE_CASE_KEYS = [
  "Name",
  "UCStatement",
  "Precondition",
  "Postcondition",
  "NormalFlow",
  "AlternateFlows",
  "ExceptionFlows",
  "Priority",
  "Rationale",
  "IsComplete",
  "ValidationStatus",
];
const REQUIREMENT_KEYS = ["Name", "RStatement", "VMethod", "VStatement", "Orphan", "Barren"];
const TYPE_OPTIONS = ACTOR_TYPES.map((value) => ({ value, label: value }));
const TONE = { pass: "success", warning: "warning", error: "error" } as const;
const STATE = { pass: "Pass", warning: "Open", error: "Error" } as const;

function NewUseCase({ onClose, onCreate }: { onClose: () => void; onCreate: (name: string, statement: string) => boolean }) {
  const [name, setName] = useState("");
  const [statement, setStatement] = useState("");
  return (
    <StageDialog title="New Use Case" open disabled={!name.trim()} onClose={onClose} onStage={() => onCreate(name.trim(), statement.trim())}>
      <Input label="Name" value={name} data-autofocus onChange={(event) => setName(event.target.value)} />
      <Textarea label="UCStatement" value={statement} onChange={(event) => setStatement(event.target.value)} />
    </StageDialog>
  );
}

function NewActor({ interfaces, onClose, onCreate }: { interfaces: CoreNode[]; onClose: () => void; onCreate: (actor: Omit<Actor, "ActorID">) => boolean }) {
  const [name, setName] = useState("");
  const [type, setType] = useState<ActorType>("Human");
  const [description, setDescription] = useState("");
  const [through, setThrough] = useState("");
  return (
    <StageDialog
      title="New Actor"
      open
      disabled={!name.trim()}
      onClose={onClose}
      onStage={() =>
        onCreate({ ActorName: name.trim(), ActorType: type, ActorDescription: description.trim(), InterfaceHIDs: through ? [through] : [] })
      }
    >
      <Input label="ActorName" value={name} data-autofocus onChange={(event) => setName(event.target.value)} />
      <Select label="ActorType" options={TYPE_OPTIONS} value={type} onChange={(event) => setType(event.target.value as ActorType)} />
      <Textarea label="ActorDescription" value={description} onChange={(event) => setDescription(event.target.value)} />
      <NodeSelect label="Interface" placeholder="None" nodes={interfaces} value={through} onChange={setThrough} />
    </StageDialog>
  );
}

function UseCaseView(props: ToolProps) {
  const { context } = props;
  const soiHID = context.soiHID || NO_SOI;
  const host = useToolHost(props);
  const focusLabel = context.focusNodeLabel ?? labelOfHid(context.focusNodeHID);
  const launched = MODES.find(({ value }) => value === context.launchMode)?.value;
  const [mode, setMode] = useState<Mode>(launched ?? (focusLabel === "UseCase" ? "edit" : "list"));
  const [current, setCurrent] = useState<string | null>(focusLabel === "UseCase" ? (context.focusNodeHID ?? null) : null);
  /** Launched from a Function or Interface: offer only the Use Cases it takes part in. */
  const [participant, setParticipant] = useState<string | null>(
    focusLabel === "SystemFunction" || focusLabel === "Interface" ? (context.focusNodeHID ?? null) : null,
  );
  const [selected, setSelected] = useState<string | null>(null);
  const [requirementsOverlay, setRequirementsOverlay] = useState(false);
  const [markers, setMarkers] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [creating, setCreating] = useState<"usecase" | "actor" | null>(null);
  const [menu, setMenu] = useState<DiagramContextMenuEvent | null>(null);
  const [removingActor, setRemovingActor] = useState<Actor | null>(null);
  const [removing, setRemoving] = useState<CoreNode | null>(null);
  const viewport = useRef<Viewport | null>(null);
  const svg = useRef<SVGSVGElement>(null);

  // Requirements of Functions and Interfaces sit deeper than the default depth.
  const query = useSoIGraph(context.soiHID, 6);
  const staging = useStaging({ slug: "usecase", context });
  const graph = useMemo(
    () => applyDraft(query.data?.nodes ?? [], query.data?.relationships ?? [], staging.draft, context.user.userName),
    [query.data, staging.draft, context.user.userName],
  );
  const soi = graph.byHid.get(context.soiHID);
  const purpose = nodesOf(graph, soiHID, "Purpose")[0];
  const useCases = useMemo(() => nodesOf(graph, soiHID, "UseCase"), [graph, soiHID]);
  const useCase = (current && graph.byHid.get(current)) || null;
  const scene = useMemo(
    () => (soi && useCase ? useCaseScene(graph, useCase, soi, { requirements: requirementsOverlay, markers }) : null),
    [graph, soi, useCase, requirementsOverlay, markers],
  );

  /** Use Cases the staged delta edits. One merely included or extended keeps its stored layout. */
  const touched = useMemo(() => {
    const { draft } = staging;
    const ids = [
      ...(draft.createNodes ?? []).map(({ tempId }) => tempId),
      ...(draft.updateNodes ?? []).map(({ id }) => id),
      ...(draft.createRelationships ?? []).map(({ sourceId }) => sourceId),
      ...(draft.deleteRelationships ?? []).flatMap(({ id }) => {
        const rel = graph.baseRels.get(id);
        return rel ? [rel.sourceHID] : [];
      }),
    ];
    return [...new Set(ids)].flatMap((id) => {
      const node = graph.byHid.get(id);
      return node?.label === "UseCase" ? [node] : [];
    });
  }, [staging, graph]);

  const layoutOf = (node: CoreNode, moved?: Record<string, Point>) => {
    if (!soi) return null;
    const own = node.hid === useCase?.hid;
    const picture = own && scene ? scene : useCaseScene(graph, node, soi, { requirements: false, markers });
    return useCaseLayout(graph, node, soi, picture, moved, own ? storedViewport(svg.current, viewport.current, picture.boundary) : undefined);
  };
  const prepare = (draft: Draft) =>
    touched.reduce((next, node) => {
      const layout = layoutOf(node);
      return layout ? updateNode(node.hid, { UseCaseDiagramJSON: JSON.stringify(layout) })(next) : next;
    }, draft);
  const blockers = touched.flatMap((node) =>
    hardRules(graph, node)
      .filter(({ severity }) => severity === "error")
      .map(({ rule }) => `${nodeTitle(node)}: ${rule}`),
  );
  const { actions, modal, error } = useCommitFlow({
    slug: "usecase",
    context,
    staging,
    nodes: graph.byHid,
    blockers,
    prepare,
    onCommitted: ({ createdNodes }) => {
      const hidOf = (id: string | null) => createdNodes.find(({ tempId }) => tempId === id)?.hid ?? id;
      setCurrent(hidOf);
      setSelected(hidOf);
    },
  });

  const actors = useCase ? actorsOf(useCase) : [];
  const interfaces = useMemo(() => nodesOf(graph, soiHID, "Interface"), [graph, soiHID]);
  const node = selected ? graph.byHid.get(selected) : undefined;
  const actor = selected?.startsWith("actor:") ? actors.find(({ ActorID }) => actorNodeId(ActorID) === selected) : undefined;
  const extension = selected ? graph.relationships.find((rel) => rel.id === selected && rel.type === "EXTENDS") : undefined;
  const subject = node ?? useCase;

  const saveActors = (next: Actor[], ...before: StageStep[]) =>
    useCase !== null &&
    staging.stage(
      chain(...before, updateNode(useCase.hid, { ActorList: JSON.stringify(next) }, graph.base.get(useCase.hid))),
    );
  const editActor = (id: string, change: Partial<Actor>, ...before: StageStep[]) =>
    saveActors(
      actors.map((entry) => (entry.ActorID === id ? { ...entry, ...change } : entry)),
      ...before,
    );
  /** An Actor may only use Interfaces the Use Case involves. */
  const involve = (hid: string): StageStep[] =>
    useCase && hid && !linked(graph, useCase.hid, "INVOLVES").some((item) => item.node.hid === hid)
      ? [createRel({ type: "INVOLVES", sourceId: useCase.hid, targetId: hid })]
      : [];
  const releaseInterface = (hid: string, relId: string) =>
    saveActors(
      actors.map((entry) => ({ ...entry, InterfaceHIDs: entry.InterfaceHIDs.filter((item) => item !== hid) })),
      deleteRel(relId),
    );

  const open = (hid: string, next: Mode = mode === "list" ? "edit" : mode) => {
    setCurrent(hid);
    setSelected(null);
    setMode(next);
  };
  /** Follows a link: another Use Case opens its own diagram. */
  const follow = (id: string) => {
    if (graph.byHid.get(id)?.label === "UseCase" && id !== current) open(id, "edit");
    else {
      setSelected(id);
      setInspectorOpen(true);
    }
  };

  const listed = participant
    ? useCases.filter((item) => linked(graph, item.hid, ["INCLUDES", "INVOLVES"]).some((link) => link.node.hid === participant))
    : useCases;
  const { matches, input } = useFilter(listed, (item) => {
    const members = membersOf(graph, item);
    return [
      item.hid,
      item.name,
      ...members.actors.map((entry) => entry.ActorName),
      ...[...members.interfaces, ...members.functions].flatMap(({ hid, name }) => [hid, name]),
    ].join(" ");
  });
  const model = useModelPanel({
    slug: "usecase",
    context,
    selection: useCase && scene ? [node?.hid ?? useCase.hid, ...scene.nodes.map(({ id }) => id).filter((id) => graph.byHid.has(id))] : [],
    canvasStaged: staging.count > 0,
    onSelectHid: follow,
  });

  /* ---- inspector ---- */
  const section = subject && { subject, graph, staging, onSelect: follow };
  const actorEditor = actor && (
    <>
      <header className="nv-node">
        <span className="ui-mono nv-stereotype">«{actor.ActorType}»</span>
        <h2>{actor.ActorName}</h2>
        <span className="ui-mono nv-hid">{actor.ActorID}</span>
      </header>
      <div className="nv-fields">
        <Input
          label="ActorName"
          value={actor.ActorName}
          disabled={!staging.canEdit}
          error={actor.ActorName.trim() ? null : "Required"}
          onChange={(event) => editActor(actor.ActorID, { ActorName: event.target.value })}
        />
        <Select
          label="ActorType"
          options={TYPE_OPTIONS}
          value={actor.ActorType}
          disabled={!staging.canEdit}
          onChange={(event) => editActor(actor.ActorID, { ActorType: event.target.value as ActorType })}
        />
        <Textarea
          label="ActorDescription"
          value={actor.ActorDescription}
          disabled={!staging.canEdit}
          onChange={(event) => editActor(actor.ActorID, { ActorDescription: event.target.value })}
        />
      </div>
      <Section title="Interfaces" count={actor.InterfaceHIDs.length}>
        <ul className="nv-list">
          {actor.InterfaceHIDs.flatMap((hid) => graph.byHid.get(hid) ?? []).map((item) => (
            <NodeRow
              key={item.hid}
              node={item}
              onSelect={() => follow(item.hid)}
              onRemove={
                staging.canEdit
                  ? () => editActor(actor.ActorID, { InterfaceHIDs: actor.InterfaceHIDs.filter((hid) => hid !== item.hid) })
                  : undefined
              }
            />
          ))}
        </ul>
        {staging.canEdit && (
          <NodeSelect
            placeholder="Associate"
            nodes={interfaces.filter(({ hid }) => !actor.InterfaceHIDs.includes(hid))}
            value=""
            onChange={(hid) => hid && editActor(actor.ActorID, { InterfaceHIDs: [...actor.InterfaceHIDs, hid] }, ...involve(hid))}
          />
        )}
      </Section>
      {staging.canEdit && (
        <div className="nv-actions">
          <Button size="sm" variant="danger" onClick={() => setRemovingActor(actor)}>
            Remove Actor
          </Button>
        </div>
      )}
    </>
  );
  const nodeEditor = subject && section && (
    <>
      <NodeHeader node={subject} soiHID={context.soiHID} host={host} />
      <PropertyEditor
        node={subject}
        graph={graph}
        staging={staging}
        soiHID={context.soiHID}
        keys={subject.label === "UseCase" ? USE_CASE_KEYS : subject.label === "Requirement" ? REQUIREMENT_KEYS : ["Name"]}
      />
      {subject.label === "UseCase" && (
        <>
          <Section
            title="Actors"
            count={actorsOf(subject).length}
            actions={
              staging.canEdit &&
              subject.hid === current && (
                <Button size="sm" variant="ghost" icon={Plus} onClick={() => setCreating("actor")}>
                  Actor
                </Button>
              )
            }
          >
            <ul className="nv-list">
              {actorsOf(subject).map((entry) => (
                <li key={entry.ActorID} className="nv-item">
                  <button type="button" disabled={subject.hid !== current} onClick={() => follow(actorNodeId(entry.ActorID))}>
                    <span className="ui-mono nv-hid">{entry.ActorID}</span>
                    <span className="nv-name">{entry.ActorName}</span>
                    <span className="nv-item-note">
                      {entry.ActorType} · Interfaces {entry.InterfaceHIDs.length}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Section>
          <RelationSection
            {...section}
            title="Interfaces"
            type="INVOLVES"
            label="Interface"
            create={{ owner: soi ? { hid: soi.hid, type: "HAS_INTERFACE" } : null }}
            onRemove={(item, relId) => releaseInterface(item.hid, relId)}
          />
          <RelationSection
            {...section}
            title="Functions"
            type="INCLUDES"
            label="SystemFunction"
            create={{ owner: soi ? { hid: soi.hid, type: "HAS_FUNCTION" } : null }}
          />
          <RelationSection
            {...section}
            title="«include»"
            type="INCLUDES_UC"
            label="UseCase"
            allow={(candidate) => !reaches(graph, candidate.hid, subject.hid, "INCLUDES_UC")}
          />
          <RelationSection
            {...section}
            title="«extend»"
            type="EXTENDS"
            label="UseCase"
            allow={(candidate) => !reaches(graph, candidate.hid, subject.hid, "EXTENDS")}
          />
        </>
      )}
      {(subject.label === "Interface" || subject.label === "SystemFunction") && (
        <>
          <RelationSection {...section} title="Requirements" type="HAS_REQUIREMENT" label="Requirement" create={{}} />
          <Section title="Use Cases">
            <ul className="nv-list">
              {linked(graph, subject.hid, ["INCLUDES", "INVOLVES"], "in").map(({ node: item }) => (
                <NodeRow key={item.hid} node={item} selected={item.hid === current} onSelect={() => open(item.hid, "edit")} />
              ))}
            </ul>
          </Section>
        </>
      )}
      {subject.label === "Interface" && (
        <Section title="Actors">
          <ul className="nv-list">
            {actors
              .filter((entry) => entry.InterfaceHIDs.includes(subject.hid))
              .map((entry) => (
                <li key={entry.ActorID} className="nv-item">
                  <button type="button" onClick={() => follow(actorNodeId(entry.ActorID))}>
                    <span className="ui-mono nv-hid">{entry.ActorID}</span>
                    <span className="nv-name">{entry.ActorName}</span>
                  </button>
                </li>
              ))}
          </ul>
        </Section>
      )}
      {staging.canEdit && subject.label === "UseCase" && (
        <div className="nv-actions">
          <Button size="sm" variant="danger" onClick={() => setRemoving(subject)}>
            Delete
          </Button>
        </div>
      )}
    </>
  );
  const extensionEditor = extension && (
    <>
      <header className="nv-node">
        <span className="ui-mono nv-stereotype">«extend»</span>
        <h2>
          {graph.byHid.get(extension.sourceHID)?.name} extends {graph.byHid.get(extension.targetHID)?.name}
        </h2>
      </header>
      <Input
        label="ExtensionPoint"
        value={String(extension.properties.ExtensionPoint ?? "")}
        disabled={!staging.canEdit}
        onChange={(event) => staging.stage(updateRel(extension.id, { ExtensionPoint: event.target.value || null }, graph.baseRels.get(extension.id)))}
      />
    </>
  );
  const inspector = actorEditor || extensionEditor || nodeEditor || <EmptyState title="No selection" />;

  /* ---- canvas ---- */
  const neighbours = new Set(
    selected && scene ? scene.edges.flatMap(({ sourceId, targetId }) => (sourceId === selected ? [targetId] : targetId === selected ? [sourceId] : [])) : [],
  );
  const move = (id: string, point: Point) => {
    const layout = useCase && layoutOf(useCase, { [id]: point });
    if (useCase && layout) staging.stage(updateNode(useCase.hid, { UseCaseDiagramJSON: JSON.stringify(layout) }, graph.base.get(useCase.hid)));
  };
  const menuNode = menu?.target.type === "node" ? graph.byHid.get(menu.target.id) : undefined;
  const menuRel =
    menuNode && useCase
      ? graph.relationships.find(
          (rel) =>
            !isOwnershipOfStaged(rel) &&
            ["INCLUDES", "INVOLVES", "INCLUDES_UC", "EXTENDS"].includes(rel.type) &&
            ((rel.sourceHID === useCase.hid && rel.targetHID === menuNode.hid) || (rel.targetHID === useCase.hid && rel.sourceHID === menuNode.hid)),
        )
      : undefined;
  const menuItems: MenuItem[] = menuNode
    ? [
        { id: "edit", label: "Edit properties", onSelect: () => follow(menuNode.hid) },
        { id: "open", label: "Open in Data Drawer", disabled: isStaged(menuNode.hid), onSelect: () => host.openNode(menuNode.hid) },
        ...(menuNode.label === "UseCase"
          ? []
          : [{ id: "associate", label: "Requirements", onSelect: () => host.openTool("requirements", menuNode.hid), disabled: isStaged(menuNode.hid) }]),
        { type: "separator", id: "separator" },
        {
          id: "remove",
          label: "Remove association",
          disabled: !menuRel || !staging.canEdit,
          onSelect: () => {
            if (!menuRel) return;
            if (menuRel.type === "INVOLVES") releaseInterface(menuNode.hid, menuRel.id);
            else staging.stage(deleteRel(menuRel.id));
          },
        },
        { id: "delete", label: "Delete", danger: true, disabled: !staging.canEdit, onSelect: () => setRemoving(menuNode) },
      ]
    : [];
  const canvas = (
    <div className="nv-stage">
      <SysMLDiagramCanvas
        nodes={(scene?.nodes ?? []).map((item) => (neighbours.has(item.id) && mode === "edit" ? { ...item, emphasized: true } : item))}
        edges={scene?.edges ?? []}
        sceneKey={[current, mode, requirementsOverlay].join("|")}
        label={useCase ? `Use Case diagram ${useCase.name}` : "Use Case diagram"}
        selectedId={mode === "edit" ? selected : null}
        onSelect={mode === "edit" ? (target) => setSelected(target.type === "canvas" ? null : target.id) : undefined}
        onNodeOpen={mode === "edit" ? follow : undefined}
        onNodeMove={mode === "edit" && staging.canEdit ? move : undefined}
        onContextMenu={mode === "edit" ? setMenu : undefined}
        onViewportChange={(next) => {
          viewport.current = next;
        }}
        showMinimap={mode === "edit"}
        showGrid={mode === "edit"}
        svgRef={svg}
        empty={<EmptyState title={query.isPending && context.soiHID ? "Loading" : "Select a Use Case"} />}
      >
        {scene && mode === "edit" && (
          <Legend items={labelLegend(scene.nodes.flatMap(({ id }) => graph.byHid.get(id) ?? []))} />
        )}
      </SysMLDiagramCanvas>
    </div>
  );

  const table = (
    <div className="nv-page">
      {matches.length ? (
        <table className="ui-table">
          <thead>
            <tr>
              <th>HID</th>
              <th>Name</th>
              <th>Description</th>
              <th className="ui-numeric">Interfaces</th>
              <th className="ui-numeric">Functions</th>
              <th className="ui-numeric">Actors</th>
              <th>Complete</th>
              <th>ValidationStatus</th>
            </tr>
          </thead>
          <tbody>
            {matches.map((item) => {
              const members = membersOf(graph, item);
              const rules = completeness(graph, item);
              const passed = rules.filter(({ severity }) => severity === "pass").length;
              return (
                <tr key={item.hid} aria-selected={item.hid === current} onDoubleClick={() => open(item.hid, "edit")}>
                  <td className="ui-mono">{isStaged(item.hid) ? "staged" : item.hid}</td>
                  <td>
                    <Button size="sm" variant="ghost" onClick={() => open(item.hid, "edit")}>
                      {item.name}
                    </Button>
                  </td>
                  <td>{item.shortDescription}</td>
                  <td className="ui-numeric">{members.interfaces.length}</td>
                  <td className="ui-numeric">{members.functions.length}</td>
                  <td className="ui-numeric">{members.actors.length}</td>
                  <td>
                    <Badge tone={passed === rules.length ? "success" : "warning"}>
                      {passed}/{rules.length}
                    </Badge>
                  </td>
                  <td>{String(item.properties.ValidationStatus ?? "NotValidated")}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <EmptyState
          title={!context.soiHID ? "Select a System of Interest" : query.isPending ? "Loading" : useCases.length ? "No matches" : "No Use Cases"}
          action={
            !useCases.length && purpose && staging.canEdit ? (
              <Button icon={Plus} onClick={() => setCreating("usecase")}>
                New Use Case
              </Button>
            ) : undefined
          }
        />
      )}
    </div>
  );

  const ruleList = (title: string, findings: Finding[]) => (
    <Section title={title}>
      {findings.map(({ rule, severity, subjects, remedy }) => (
        <div key={rule} className="nv-rule">
          <Badge tone={TONE[severity]}>{STATE[severity]}</Badge>
          <div>
            <div>{rule}</div>
            {remedy && <div className="ui-muted">{remedy}</div>}
            {subjects.map(({ id, label }, index) => (
              <Button
                key={`${id}|${index}`}
                size="sm"
                variant="ghost"
                disabled={!graph.byHid.has(id) && !id.startsWith("actor:")}
                onClick={() => {
                  setMode("edit");
                  follow(id);
                }}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>
      ))}
    </Section>
  );
  const validation = (
    <div className="nv-page">
      {useCase ? (
        <>
          <h2>{nodeTitle(useCase)}</h2>
          {ruleList("Completeness", completeness(graph, useCase))}
          {ruleList("Commit rules", hardRules(graph, useCase))}
          {ruleList("Layout", [layoutDrift(graph, useCase)])}
        </>
      ) : (
        <EmptyState title="Select a Use Case" />
      )}
    </div>
  );

  const incomplete = useCase ? completeness(graph, useCase).filter(({ severity }) => severity !== "pass").length : 0;
  const base = fileName("UseCase", useCase && !isStaged(useCase.hid) ? useCase.hid : (useCase?.name ?? context.soiHID));
  const exports = [
    ...diagramExports(svg, base, scene !== null && (mode === "edit" || mode === "export")),
    {
      id: "json",
      label: "JSON diagram",
      disabled: !useCase || !scene,
      onRun: () => {
        const layout = useCase && layoutOf(useCase);
        if (!useCase || !layout) return;
        const nodes = layout.nodes.map((entry) => ({ ...entry, type: graph.byHid.get(entry.hid)?.label }));
        downloadText(JSON.stringify({ ...layout, actorList: actors, nodes }, null, 2), `${base}.json`, "application/json");
      },
    },
    {
      id: "markdown",
      label: "Markdown summary",
      disabled: !useCase,
      onRun: () => useCase && downloadText(useCaseMarkdown(graph, useCase), `${base}.md`, "text/markdown;charset=utf-8"),
    },
    {
      id: "report",
      label: "Markdown report, all Use Cases",
      disabled: !useCases.length,
      onRun: () =>
        downloadText(
          useCaseReport(graph, `${context.soiHID} ${soi?.name ?? ""}`, useCases),
          `${fileName("UseCases", context.soiHID)}.md`,
          "text/markdown;charset=utf-8",
        ),
    },
  ];
  const abandoned = removingActor
    ? removingActor.InterfaceHIDs.filter((hid) => !actors.some((entry) => entry !== removingActor && entry.InterfaceHIDs.includes(hid)))
    : [];
  const dependents = removing ? [...(graph.in.get(removing.hid) ?? []), ...(graph.out.get(removing.hid) ?? [])] : [];

  return (
    <ToolShell
      manifest={manifestFor("usecase")}
      context={context}
      modes={MODES}
      mode={mode}
      onModeChange={setMode}
      toolbar={
        <Button
          size="sm"
          icon={Plus}
          disabled={!staging.canEdit || !purpose}
          title={staging.locked ?? (purpose ? undefined : "SoI has no Purpose")}
          onClick={() => setCreating("usecase")}
        >
          New Use Case
        </Button>
      }
      actions={{ ...actions, exports }}
      stagedCount={staging.count}
      error={error ?? (query.error ? errorText(query.error) : null)}
      status={
        mode === "list" ? (
          <div className="nv-status">
            {input}
            {participant && (
              <>
                <Badge mono>{participant}</Badge>
                <Button size="sm" variant="ghost" onClick={() => setParticipant(null)}>
                  Show all
                </Button>
              </>
            )}
          </div>
        ) : (
          <div className="nv-status">
            {mode !== "validation" && (
              <>
                <Checkbox label="Requirements" checked={requirementsOverlay} onChange={setRequirementsOverlay} />
                <Checkbox label="State markers" checked={markers} onChange={setMarkers} />
              </>
            )}
            {mode === "edit" && useCase && useCase.properties.UseCaseDiagramJSON && !scene?.regenerated ? (
              <Button
                size="sm"
                disabled={!staging.canEdit}
                onClick={() => staging.stage(updateNode(useCase.hid, { UseCaseDiagramJSON: null }, graph.base.get(useCase.hid)))}
              >
                Re-layout
              </Button>
            ) : null}
            <StatusList
              blockers={blockers}
              warnings={[
                ...(incomplete ? [`Completeness: ${9 - incomplete}/9`] : []),
                ...(scene?.regenerated && !staging.count ? ["Layout partially regenerated"] : []),
              ]}
            />
          </div>
        )
      }
      inspector={mode === "edit" ? inspector : undefined}
      inspectorOpen={inspectorOpen}
      onInspectorOpenChange={setInspectorOpen}
      {...model}
    >
      {mode === "list" ? (
        table
      ) : (
        <div className="nv-split">
          {mode !== "export" && (
            <ListPane title="Use Cases" filter={input}>
              <ul className="nv-list">
                {matches.map((item) => (
                  <NodeRow
                    key={item.hid}
                    node={item}
                    selected={item.hid === current}
                    onSelect={() => open(item.hid)}
                    detail={
                      <span className="nv-item-note">
                        {completeness(graph, item).filter(({ severity }) => severity === "pass").length}/9
                      </span>
                    }
                  />
                ))}
              </ul>
            </ListPane>
          )}
          {mode === "validation" ? validation : canvas}
        </div>
      )}
      {modal}
      <ContextMenu
        open={menuNode !== undefined}
        x={menu?.clientX ?? 0}
        y={menu?.clientY ?? 0}
        label={menuNode ? nodeTitle(menuNode) : ""}
        items={menuItems}
        onClose={() => setMenu(null)}
      />
      {creating === "usecase" && purpose && (
        <NewUseCase
          onClose={() => setCreating(null)}
          onCreate={(name, statement) => {
            const tempId = newTempId();
            const staged = staging.stage(
              createNode({
                tempId,
                label: "UseCase",
                parentId: purpose.hid,
                parentRelType: "HAS_USECASE",
                properties: { Name: name, UCStatement: statement || null, ActorList: "[]" },
              }),
            );
            if (staged) {
              setParticipant(null);
              open(tempId, "edit");
            }
            return staged;
          }}
        />
      )}
      {creating === "actor" && useCase && (
        <NewActor
          interfaces={interfaces}
          onClose={() => setCreating(null)}
          onCreate={(entry) => {
            const ActorID = nextActorId(actors);
            const staged = saveActors([...actors, { ActorID, ...entry }], ...entry.InterfaceHIDs.flatMap(involve));
            if (staged) setSelected(actorNodeId(ActorID));
            return staged;
          }}
        />
      )}
      <ConfirmDialog
        open={removingActor !== null}
        danger
        title={`Remove ${removingActor?.ActorName ?? ""}?`}
        confirmLabel="Stage removal"
        message={
          abandoned.length > 0 && (
            <div className="ui-notice ui-tone-warning">Interfaces left without an Actor: {abandoned.join(", ")}</div>
          )
        }
        onCancel={() => setRemovingActor(null)}
        onConfirm={() => {
          if (removingActor && saveActors(actors.filter((entry) => entry !== removingActor))) setSelected(null);
          setRemovingActor(null);
        }}
      />
      <ConfirmDialog
        open={removing !== null}
        danger
        title={`Delete ${removing ? nodeTitle(removing) : ""}?`}
        confirmLabel="Stage deletion"
        message={
          <ul className="nv-list ui-mono">
            {dependents.map((rel) => (
              <li key={rel.id}>{`${rel.sourceHID} ${rel.type} ${rel.targetHID}`}</li>
            ))}
          </ul>
        }
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) {
            const used = removing.label === "Interface" && actors.some((entry) => entry.InterfaceHIDs.includes(removing.hid));
            const release = used
              ? [
                  updateNode(
                    current ?? "",
                    { ActorList: JSON.stringify(actors.map((entry) => ({ ...entry, InterfaceHIDs: entry.InterfaceHIDs.filter((hid) => hid !== removing.hid) }))) },
                    graph.base.get(current ?? ""),
                  ),
                ]
              : [];
            if (staging.stage(chain(...release, deleteNode(removing.hid)))) {
              setSelected(null);
              if (removing.hid === current) setCurrent(null);
            }
          }
          setRemoving(null);
        }}
      />
    </ToolShell>
  );
}

export function UseCaseTool(props: ToolProps) {
  const { soiHID, focusNodeHID, launchMode } = props.context;
  return <UseCaseView key={[soiHID, focusNodeHID, launchMode].join("|")} {...props} />;
}
export default UseCaseTool;
