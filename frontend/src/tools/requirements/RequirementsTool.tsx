import { ArrowLeft, Plus } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useHierarchy } from "@/api/queries";
import { ToolShell } from "@/components/shell/ToolShell";
import { SysMLDiagramCanvas } from "@/components/sysml";
import {
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  IconButton,
  Input,
  SegmentedControl,
  Select,
  Textarea,
} from "@/components/ui/Primitives";
import { NODE_SCHEMA } from "@/domain/schema";
import type { CoreNode } from "@/types/models";
import {
  applyDraft,
  chain,
  createNode,
  createRel,
  deleteNode,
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
  reaches,
  RelationSection,
  StageDialog,
  tierOf,
  useAutoLayout,
  useCommitFlow,
  useFilter,
  useLocalPositions,
  useModelPanel,
  useStaging,
  useToolHost,
  type ModelGraph,
  type Staging,
  type ToolProps,
} from "../navigator/toolkit";
import { allocationRequirements, BEARERS, hierarchyRequirements, mayParent, type RequirementDisplay } from "./scene";

type View = "hierarchy" | "allocation";
interface Place {
  view: View;
  focus: string | null;
}
const VIEWS: Array<{ value: View; label: string }> = [
  { value: "hierarchy", label: "Hierarchy" },
  { value: "allocation", label: "Allocation" },
];
const GAPS = [
  { value: "all", label: "All" },
  { value: "Orphan", label: "Orphan" },
  { value: "Barren", label: "Barren" },
] as const;
const DEPTHS = [0, 1, 2, 3, 4, 5].map((value) => ({ value: String(value), label: String(value) })).concat({ value: "-1", label: "All" });
const METHODS = ["", "Inspection", "Demonstration", "Analysis", "Test", "Similarity"].map((value) => ({ value, label: value || "Null" }));
const REQUIREMENT_KEYS = ["Name", "RStatement", "VMethod", "VStatement", "Baseline", "Orphan", "Barren"];
const VERIFICATION_KEYS = ["Name", "Procedure", "VStatus"];

const searchText = (node: CoreNode) => `${node.hid} ${node.name} ${node.properties.RStatement ?? ""}`;

function NewRequirement({
  graph,
  staging,
  soiHID,
  admin,
  bearer: initialBearer,
  parent: initialParent,
  onClose,
  onCreated,
}: {
  graph: ModelGraph;
  staging: Staging;
  soiHID: string;
  admin: boolean;
  bearer: string;
  parent: string;
  onClose: () => void;
  onCreated: (hid: string) => void;
}) {
  const [name, setName] = useState("");
  const [statement, setStatement] = useState("");
  const [method, setMethod] = useState("");
  const [bearer, setBearer] = useState(initialBearer);
  const [parent, setParent] = useState(initialParent);
  const bearers = [...(admin ? nodesOf(graph, "", "Project") : []), ...nodesOf(graph, soiHID, ...BEARERS)];
  const owner = graph.byHid.get(bearer);
  // The new Requirement joins the bearer's SoI, so the bearer stands in for it.
  const parents = owner ? nodesOf(graph, "", "Requirement").filter((node) => mayParent(node, owner)) : [];
  const root = owner?.label === "Project" || (owner !== undefined && parents.length === 0);
  const complete = Boolean(name.trim() && statement.trim() && owner && (root || parent));
  return (
    <StageDialog
      title="New Requirement"
      open
      disabled={!complete}
      onClose={onClose}
      onStage={() => {
        const tempId = newTempId();
        const staged = staging.stage(
          chain(
            createNode({
              tempId,
              label: "Requirement",
              parentId: bearer,
              parentRelType: "HAS_REQUIREMENT",
              properties: { Name: name.trim(), RStatement: statement.trim(), VMethod: method || null },
            }),
            ...(parent ? [createRel({ type: "PARENTS", sourceId: parent, targetId: tempId })] : []),
          ),
        );
        if (staged) onCreated(tempId);
        return staged;
      }}
    >
      <Input label="Name" value={name} data-autofocus onChange={(event) => setName(event.target.value)} />
      <Textarea label="RStatement" value={statement} onChange={(event) => setStatement(event.target.value)} />
      <Select label="VMethod" options={METHODS} value={method} onChange={(event) => setMethod(event.target.value)} />
      <NodeSelect
        label="Bearer (HAS_REQUIREMENT)"
        nodes={bearers}
        value={bearer}
        onChange={(hid) => {
          setBearer(hid);
          setParent("");
        }}
      />
      <NodeSelect label="Parent Requirement (PARENTS)" nodes={parents} value={parent} onChange={setParent} placeholder={root ? "None" : "Select"} />
    </StageDialog>
  );
}

function RequirementsView(props: ToolProps) {
  const { context } = props;
  const soiHID = context.soiHID || NO_SOI;
  const host = useToolHost(props);
  const focusLabel = context.focusNodeLabel ?? labelOfHid(context.focusNodeHID);
  const start: Place = {
    view: focusLabel && focusLabel !== "Requirement" && BEARERS.includes(focusLabel) ? "allocation" : "hierarchy",
    focus: focusLabel && (focusLabel === "Requirement" || BEARERS.includes(focusLabel)) ? (context.focusNodeHID ?? null) : null,
  };
  const [trail, setTrail] = useState<Place[]>([start]);
  const place = trail[trail.length - 1];
  const go = (next: Partial<Place>) => setTrail((current) => [...current, { ...current[current.length - 1], ...next }]);

  const [selected, setSelected] = useState<string | null>(start.focus);
  const [up, setUp] = useState(-1);
  const [down, setDown] = useState(1);
  const [display, setDisplay] = useState<RequirementDisplay>({ hid: true, name: true, statement: true, verification: true, bearers: false });
  const [gap, setGap] = useState<(typeof GAPS)[number]["value"]>("all");
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [creating, setCreating] = useState<{ bearer: string; parent: string } | null>(null);
  const [removing, setRemoving] = useState<CoreNode | null>(null);

  // Parentage crosses SoI boundaries, so the whole project graph is needed.
  const hierarchy = useHierarchy("full");
  const staging = useStaging({ slug: "requirements", context });
  const graph = useMemo(
    () => applyDraft(hierarchy.data?.nodes ?? [], hierarchy.data?.relationships ?? [], staging.draft, context.user.userName),
    [hierarchy.data, staging.draft, context.user.userName],
  );
  const { actions, modal, error } = useCommitFlow({
    slug: "requirements",
    context,
    staging,
    nodes: graph.byHid,
    onCommitted: ({ createdNodes }) => {
      const hid = createdNodes.find(({ tempId }) => tempId === selected)?.hid;
      setTrail((current) =>
        current.map((entry) => ({ ...entry, focus: createdNodes.find(({ tempId }) => tempId === entry.focus)?.hid ?? entry.focus })),
      );
      if (hid) setSelected(hid);
    },
  });

  const focus = place.focus && graph.byHid.has(place.focus) ? place.focus : null;
  const requirements = useMemo(() => nodesOf(graph, soiHID, "Requirement"), [graph, soiHID]);
  const bearers = useMemo(
    () => [...nodesOf(graph, "", "Project"), ...nodesOf(graph, soiHID, ...BEARERS)],
    [graph, soiHID],
  );
  const scene = useMemo(() => {
    if (place.view === "hierarchy")
      return hierarchyRequirements(graph, focus ? [focus] : requirements.map((node) => node.hid), focus ? up : 0, focus ? down : 0, display);
    const loaded = bearers.filter((node) => node.label !== "Project" && linked(graph, node.hid, "HAS_REQUIREMENT").length);
    return allocationRequirements(graph, focus ? [focus] : loaded.map((node) => node.hid), display);
  }, [graph, place.view, focus, requirements, bearers, up, down, display]);
  const sceneKey = [place.view, focus, up, down, display.bearers, display.verification].join("|");
  const local = useLocalPositions(sceneKey);
  const layout = useAutoLayout({ ...scene, sceneKey, pinned: local.positions });
  const svg = useRef<SVGSVGElement>(null);

  const listed = place.view === "hierarchy" ? requirements.filter((node) => gap === "all" || node.properties[gap] === true) : bearers;
  const { matches, input } = useFilter(listed, searchText);
  const node = selected ? graph.byHid.get(selected) : undefined;
  const model = useModelPanel({
    slug: "requirements",
    context,
    selection: node ? [node.hid, ...scene.core.filter(({ hid }) => hid !== node.hid).map(({ hid }) => hid)] : [],
    canvasStaged: staging.count > 0,
    onSelectHid: setSelected,
  });

  const open = (hid: string) => {
    const label = graph.byHid.get(hid)?.label;
    setSelected(hid);
    if (label === "Requirement") go({ view: "hierarchy", focus: hid });
    else if (label && BEARERS.includes(label)) go({ view: "allocation", focus: hid });
  };
  const inSoI = node !== undefined && (node.soiHID === context.soiHID || isStaged(node.hid));
  const section = node && { subject: node, graph, staging: inSoI ? staging : { ...staging, canEdit: false }, onSelect: open };

  const inspector = node && section ? (
    <>
      <NodeHeader node={node} soiHID={context.soiHID} host={host} />
      {node.label === "Requirement" && (
        <>
          <PropertyEditor node={node} graph={graph} staging={staging} soiHID={context.soiHID} keys={REQUIREMENT_KEYS} />
          <RelationSection
            {...section}
            title="Parents"
            type="PARENTS"
            label="Requirement"
            direction="in"
            allow={(candidate) => mayParent(candidate, node) && !reaches(graph, node.hid, candidate.hid, "PARENTS")}
          />
          <RelationSection
            {...section}
            title="Children"
            type="PARENTS"
            label="Requirement"
            allow={(candidate) => mayParent(node, candidate) && !reaches(graph, candidate.hid, node.hid, "PARENTS")}
          />
          <RelationSection {...section} title="Verified by" type="VERIFIED_BY" label="Verification" create={{}} />
          {BEARERS.map((label) => {
            const allocated = linked(graph, node.hid, "HAS_REQUIREMENT", "in").some((item) => item.node.label === label);
            const available = inSoI && bearers.some((bearer) => bearer.label === label && bearer.label !== "Project");
            return (
              (allocated || available) && (
                <RelationSection
                  key={label}
                  {...section}
                  title={NODE_SCHEMA[label].displayName}
                  type="HAS_REQUIREMENT"
                  label={label}
                  direction="in"
                />
              )
            );
          })}
          {inSoI && staging.canEdit && (
            <div className="nv-actions">
              <Button size="sm" icon={Plus} onClick={() => setCreating({ bearer: "", parent: node.hid })}>
                Child Requirement
              </Button>
              <Button size="sm" variant="danger" onClick={() => setRemoving(node)}>
                Delete
              </Button>
            </div>
          )}
        </>
      )}
      {node.label === "Verification" && (
        <PropertyEditor node={node} graph={graph} staging={staging} soiHID={context.soiHID} keys={VERIFICATION_KEYS} />
      )}
      {BEARERS.includes(node.label) && (
        <>
          <RelationSection {...section} title="Requirements" type="HAS_REQUIREMENT" label="Requirement" />
          {inSoI && staging.canEdit && (
            <div className="nv-actions">
              <Button size="sm" icon={Plus} onClick={() => setCreating({ bearer: node.hid, parent: "" })}>
                Requirement
              </Button>
            </div>
          )}
        </>
      )}
    </>
  ) : (
    <EmptyState title="No selection" />
  );

  const dependents = removing
    ? [...(graph.in.get(removing.hid) ?? []), ...(graph.out.get(removing.hid) ?? [])].map((rel) => ({
        id: rel.id,
        text: `${rel.sourceHID} ${rel.type} ${rel.targetHID}`,
      }))
    : [];
  const newlyOrphaned = removing
    ? linked(graph, removing.hid, "PARENTS").filter(({ node: child }) => linked(graph, child.hid, "PARENTS", "in").length === 1)
    : [];
  const toggles: Array<[keyof RequirementDisplay, string]> = [
    ["hid", "HID"],
    ["name", "Name"],
    ["statement", "RStatement"],
    ["verification", "Verification"],
    ...(place.view === "hierarchy" ? ([["bearers", "Bearers"]] as Array<[keyof RequirementDisplay, string]>) : []),
  ];

  return (
    <ToolShell
      manifest={manifestFor("requirements")}
      context={context}
      modes={VIEWS}
      mode={place.view}
      onModeChange={(view) => {
        const label = focus ? graph.byHid.get(focus)?.label : undefined;
        go({ view, focus: label && (label === "Requirement") === (view === "hierarchy") ? focus : null });
      }}
      toolbar={
        <>
          <IconButton icon={ArrowLeft} label="Back" disabled={trail.length < 2} onClick={() => setTrail((current) => current.slice(0, -1))} />
          <Button size="sm" icon={Plus} disabled={!staging.canEdit || !context.soiHID} title={staging.locked ?? undefined} onClick={() => setCreating({ bearer: "", parent: "" })}>
            Requirement
          </Button>
        </>
      }
      actions={{ ...actions, exports: diagramExports(svg, fileName("Requirements", context.soiHID, place.view, focus ?? ""), layout.nodes.length > 0) }}
      stagedCount={staging.count}
      error={error ?? layout.error ?? (hierarchy.error ? errorText(hierarchy.error) : null)}
      status={
        <div className="nv-status">
          {place.view === "hierarchy" && (
            <>
              <Select label="Up" options={DEPTHS} value={String(up)} disabled={!focus} onChange={(event) => setUp(Number(event.target.value))} />
              <Select label="Down" options={DEPTHS} value={String(down)} disabled={!focus} onChange={(event) => setDown(Number(event.target.value))} />
            </>
          )}
          {toggles.map(([key, label]) => (
            <Checkbox key={key} label={label} checked={display[key]} onChange={(checked) => setDisplay({ ...display, [key]: checked })} />
          ))}
          {focus ? (
            <Button size="sm" variant="ghost" onClick={() => go({ focus: null })}>
              Show all
            </Button>
          ) : null}
          {local.positions && Object.keys(local.positions).length > 0 && (
            <Button size="sm" onClick={local.reset}>
              Re-layout
            </Button>
          )}
        </div>
      }
      inspector={inspector}
      inspectorOpen={inspectorOpen}
      onInspectorOpenChange={setInspectorOpen}
      {...model}
    >
      <div className="nv-split">
        <ListPane
          title={place.view === "hierarchy" ? "Requirements" : "Bearers"}
          filter={
            <>
              {input}
              {place.view === "hierarchy" && (
                <SegmentedControl label="Gaps" size="sm" options={[...GAPS]} value={gap} onChange={setGap} />
              )}
            </>
          }
        >
          <ul className="nv-list">
            {matches.map((item) => (
              <NodeRow
                key={item.hid}
                node={item}
                selected={item.hid === focus}
                onSelect={() => open(item.hid)}
                detail={
                  place.view === "hierarchy" ? (
                    <span className="nv-item-note">
                      Tier {tierOf(item)}
                      {item.properties.Orphan === true && " · Orphan"}
                      {item.properties.Barren === true && " · Barren"}
                    </span>
                  ) : (
                    <Badge outline>{linked(graph, item.hid, "HAS_REQUIREMENT").length}</Badge>
                  )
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
            label="Requirement diagram"
            selectedId={selected}
            onSelect={(target) => setSelected(target.type === "node" ? target.id : null)}
            onNodeOpen={open}
            onNodeMove={local.move}
            svgRef={svg}
            showMinimap
            empty={
              <EmptyState
                title={!context.soiHID ? "Select a System of Interest" : hierarchy.isPending || layout.busy ? "Loading" : "No Requirements"}
              />
            }
          >
            <Legend items={labelLegend(scene.core)} />
          </SysMLDiagramCanvas>
        </div>
      </div>
      {modal}
      {creating && (
        <NewRequirement
          graph={graph}
          staging={staging}
          soiHID={context.soiHID}
          admin={context.user.role === "ROOT_ADMIN"}
          bearer={creating.bearer}
          parent={creating.parent}
          onClose={() => setCreating(null)}
          onCreated={setSelected}
        />
      )}
      <ConfirmDialog
        open={removing !== null}
        danger
        title={`Delete ${removing ? nodeTitle(removing) : ""}?`}
        confirmLabel="Stage deletion"
        message={
          <>
            {newlyOrphaned.length > 0 && (
              <div className="ui-notice ui-tone-warning">
                <strong>Orphaned by this deletion</strong>
                <ul>
                  {newlyOrphaned.map(({ node: child }) => (
                    <li key={child.hid}>{nodeTitle(child)}</li>
                  ))}
                </ul>
              </div>
            )}
            <ul className="nv-list ui-mono">
              {dependents.map(({ id, text }) => (
                <li key={id}>{text}</li>
              ))}
            </ul>
          </>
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

export function RequirementsTool(props: ToolProps) {
  const { soiHID, focusNodeHID, launchMode } = props.context;
  return <RequirementsView key={[soiHID, focusNodeHID, launchMode].join("|")} {...props} />;
}
export default RequirementsTool;
