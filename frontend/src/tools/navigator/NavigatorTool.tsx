import { Copy } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import type { Scope } from "@/api/client";
import { useHierarchy, useNodeContext, useSearch } from "@/api/queries";
import { ToolShell } from "@/components/shell/ToolShell";
import { SysMLDiagramCanvas, type DiagramCanvasHandle } from "@/components/sysml";
import { Badge, Button, Checkbox, ConfirmDialog, EmptyState, IconButton, Input, SegmentedControl, Select } from "@/components/ui/Primitives";
import { NODE_SCHEMA, REL_SCHEMA, relationshipRule } from "@/domain/schema";
import type { CoreNode, NodeLabel } from "@/types/models";
import { cloneBlocker, cloneLabel, cloneStep, parentRules } from "./clone";
import { hierarchyScene, type LabelVisibility } from "./scene";
import {
  applyDraft,
  canRelate,
  compareHid,
  copyText,
  createRel,
  diagramExports,
  errorText,
  fileName,
  isStaged,
  labelLegend,
  Legend,
  linked,
  ListPane,
  manifestFor,
  NodeRow,
  NodeSelect,
  nodesOf,
  nodeTitle,
  Section,
  tierOf,
  useAutoLayout,
  useCommitFlow,
  useLocalPositions,
  useModelPanel,
  useStaging,
  useToolHost,
  type ToolProps,
} from "./toolkit";

type Mode = "select" | "associate" | "search" | "clone";
const MODES: Array<{ value: Mode; label: string }> = [
  { value: "select", label: "SoI Selection" },
  { value: "associate", label: "Association" },
  { value: "search", label: "Search / Locate" },
  { value: "clone", label: "Clone" },
];
const SCOPES: Array<{ value: Scope; label: string }> = [
  { value: "hierarchy", label: "Hierarchy" },
  { value: "primary", label: "Primary" },
  { value: "full", label: "Full" },
];
const TYPES = [{ value: "", label: "All types" }, ...Object.values(NODE_SCHEMA).map(({ label, displayName }) => ({ value: label, label: displayName }))];
const EXACT_ID = /^(?:[A-Z]+_[\w.]+_\d+|[0-9a-f]{8}-[0-9a-f-]{27})$/i;
const PAGE = 100;
const NO_NODES: CoreNode[] = [];

/** Relationships that may cross SoI boundaries, from either end of the source node. */
function associationOptions(label: NodeLabel | undefined) {
  if (!label) return [];
  return REL_SCHEMA.filter((rule) => rule.crossSoI && !["HAS_SYSTEM", "REFERENCES"].includes(rule.type)).flatMap((rule) => {
    if (rule.type === "PARENTS" && !rule.sources.includes("Requirement")) return [];
    const far = (labels: readonly string[]) => labels.filter((item): item is NodeLabel => item !== "Reference")[0];
    return [
      ...(rule.sources.includes(label) ? [{ key: `${rule.type}:out`, type: rule.type, out: true, target: far(rule.targets) }] : []),
      ...(rule.targets.includes(label) ? [{ key: `${rule.type}:in`, type: rule.type, out: false, target: far(rule.sources) }] : []),
    ];
  });
}

function relevance(node: CoreNode, query: string) {
  const name = node.name.toLowerCase();
  if ([node.hid.toLowerCase(), node.uuid.toLowerCase()].includes(query)) return 0;
  return name === query ? 1 : name.startsWith(query) ? 2 : name.includes(query) ? 3 : 4;
}

function NavigatorView(props: ToolProps) {
  const { context } = props;
  const host = useToolHost(props);
  const [mode, setMode] = useState<Mode>(MODES.find(({ value }) => value === context.launchMode)?.value ?? "select");
  const [scope, setScope] = useState<Scope>("hierarchy");
  const [sandboxes, setSandboxes] = useState(true);
  const [depth, setDepth] = useState(0);
  const [allRelationships, setAllRelationships] = useState(false);
  const [direction, setDirection] = useState<"DOWN" | "RIGHT">("DOWN");
  const [labels, setLabels] = useState<LabelVisibility>({ hid: true, name: true, type: true });
  const [selected, setSelected] = useState<string | null>(context.focusNodeHID || context.soiHID || null);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [confirming, setConfirming] = useState<CoreNode | null>(null);

  const [query, setQuery] = useState("");
  const [type, setType] = useState("");
  const [exact, setExact] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const needle = useDeferredValue(query.trim());

  const [sourceHid, setSourceHid] = useState(context.focusNodeHID ?? "");
  const [associationKey, setAssociationKey] = useState("");
  const [cloneHid, setCloneHid] = useState("");
  const [withRequirements, setWithRequirements] = useState(false);
  const [parentKey, setParentKey] = useState("");

  // Association and cloning need every node; the scene still honours the chosen scope.
  const hierarchy = useHierarchy(mode === "associate" || mode === "clone" ? "full" : scope, sandboxes);
  const staging = useStaging({ slug: "navigator", context });
  const graph = useMemo(
    () => applyDraft(hierarchy.data?.nodes ?? [], hierarchy.data?.relationships ?? [], staging.draft, context.user.userName),
    [hierarchy.data, staging.draft, context.user.userName],
  );
  const { actions, modal, error } = useCommitFlow({ slug: "navigator", context, staging, nodes: graph.byHid });

  /* ---- search ---- */
  const identifier = EXACT_ID.test(needle) ? needle : null;
  const located = useNodeContext(identifier);
  const search = useSearch(identifier ? "" : needle, { type: (type || undefined) as NodeLabel | undefined, exact, limit });
  const results = useMemo(() => {
    if (identifier) return located.data ? [located.data.node] : NO_NODES;
    if (!needle) return NO_NODES;
    const lower = needle.toLowerCase();
    return [...(search.data?.items ?? [])].sort((a, b) => relevance(a, lower) - relevance(b, lower) || compareHid(a.hid, b.hid));
  }, [identifier, located.data, needle, search.data]);
  const locatedHid = identifier ? located.data?.node.hid : undefined;

  /* ---- association ---- */
  const source = graph.byHid.get(sourceHid);
  const options = associationOptions(source?.label);
  const association = options.find(({ key }) => key === associationKey) ?? options[0];
  const associating = mode === "associate" && source && association ? { source, association } : null;
  const targetProblem = (node: CoreNode): string | null => {
    if (!associating) return "Select a source node";
    const { source: from, association: link } = associating;
    if (from.soiHID !== context.soiHID) return `Navigate to: ${from.hid} to edit`;
    const [a, b] = link.out ? [from, node] : [node, from];
    if (!canRelate(link.type, a, b)) return `Not a valid ${link.type} target`;
    if (linked(graph, a.hid, link.type).some(({ node: other }) => other.hid === b.hid)) return "Already associated";
    return null;
  };

  /* ---- scene ---- */
  const matchKey = results.map((node) => node.hid).join();
  const matches = useMemo(() => new Set(matchKey ? matchKey.split(",") : []), [matchKey]);
  const include = associating?.association.target ?? null;
  const scene = useMemo(
    () => hierarchyScene(graph, { scope, depth, allRelationships, include, labels, currentSoI: context.soiHID, matches }),
    [graph, scope, depth, allRelationships, include, labels, context.soiHID, matches],
  );
  const sceneKey = [scope, depth, direction, sandboxes, include].join("|");
  const local = useLocalPositions(sceneKey);
  const layout = useAutoLayout({ ...scene, direction, sceneKey, pinned: local.positions });
  const highlighted = useMemo(() => {
    if (associating) return new Set([associating.source.hid, ...scene.core.filter((node) => !targetProblem(node)).map((node) => node.hid)]);
    return mode === "search" && matches.size ? matches : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, matches, scene, graph, associating?.source.hid, associating?.association.key]);

  const canvas = useRef<DiagramCanvasHandle>(null);
  const svg = useRef<SVGSVGElement>(null);
  /** Centres the node, or the System that contains it when the scope hides it. */
  const locate = (node: CoreNode) => {
    setSelected(node.hid);
    setInspectorOpen(true);
    canvas.current?.centerOn(scene.core.some(({ hid }) => hid === node.hid) ? node.hid : node.soiHID);
  };
  const latestLocate = useRef(locate);
  latestLocate.current = locate;
  useEffect(() => {
    if (locatedHid && located.data) latestLocate.current(located.data.node);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locatedHid]);

  /* ---- selection and clone ---- */
  const committed = selected && !isStaged(selected) ? selected : null;
  const detail = useNodeContext(committed);
  const node = (selected && graph.byHid.get(selected)) || detail.data?.node || null;
  const cloneSource = graph.byHid.get(cloneHid);
  const requirements = cloneSource ? linked(graph, cloneSource.hid, "HAS_REQUIREMENT").map((item) => item.node) : NO_NODES;
  const cloning = cloneSource && !cloneBlocker(cloneSource.label);
  const parents = cloning
    ? parentRules(cloneSource.label).flatMap((rule) =>
        nodesOf(graph, context.soiHID, ...rule.sources)
          .filter((parent) => !isStaged(parent.hid) && relationshipRule(rule.type, parent.label, cloneSource.label))
          .map((parent) => ({ value: `${rule.type}|${parent.hid}`, label: `${nodeTitle(parent)} — ${rule.type}` })),
      )
    : [];
  const purpose = context.soiHID ? nodesOf(graph, context.soiHID, "Purpose")[0] : undefined;

  const neighborhood = useMemo(() => {
    if (!committed) return [];
    const shown = new Set(scene.core.map(({ hid }) => hid));
    const adjacent = [
      ...(graph.out.get(committed) ?? []).map((rel) => rel.targetHID),
      ...(graph.in.get(committed) ?? []).map((rel) => rel.sourceHID),
    ];
    return [committed, ...new Set(adjacent.filter((hid) => shown.has(hid)))];
  }, [committed, graph, scene]);
  const model = useModelPanel({
    slug: "navigator",
    context,
    soiHID: context.soiHID || (node?.label === "System" ? node.hid : node?.soiHID),
    selection: neighborhood,
    canvasStaged: staging.count > 0,
    onSelectHid: setSelected,
  });

  const path = detail.data?.pathToRoot ?? [];
  const inspector = node ? (
    <>
      <header className="nv-node">
        <span className="ui-mono nv-stereotype">{NODE_SCHEMA[node.label].stereotype || NODE_SCHEMA[node.label].displayName}</span>
        <h2>{node.name}</h2>
        {node.shortDescription && node.shortDescription !== node.name && <p className="ui-muted">{node.shortDescription}</p>}
      </header>
      {isStaged(node.hid) ? (
        <Badge outline>not yet committed</Badge>
      ) : (
        <dl className="ui-properties">
          <dt>HID</dt>
          <dd className="nv-row">
            <span className="ui-mono ui-selectable">{node.hid}</span>
            <IconButton icon={Copy} label="Copy HID" onClick={() => copyText(node.hid)} />
          </dd>
          <dt>uuid</dt>
          <dd className="nv-row">
            <span className="ui-mono ui-selectable">{node.uuid}</span>
            <IconButton icon={Copy} label="Copy uuid" onClick={() => copyText(node.uuid)} />
          </dd>
          <dt>Type</dt>
          <dd>{NODE_SCHEMA[node.label].displayName}</dd>
          <dt>SoI</dt>
          <dd className="ui-mono">{node.soiHID || "—"}</dd>
          <dt>Owner</dt>
          <dd>{node.owner}</dd>
        </dl>
      )}
      <div className="nv-actions">
        {node.label === "System" && node.hid !== context.soiHID && (
          <Button size="sm" variant="primary" onClick={() => setConfirming(node)}>
            Set as SoI
          </Button>
        )}
        <Button size="sm" onClick={() => host.openNode(node.hid)} disabled={isStaged(node.hid)}>
          Open
        </Button>
        {mode === "clone" && (
          <Button size="sm" disabled={isStaged(node.hid)} onClick={() => setCloneHid(node.hid)}>
            Clone this node
          </Button>
        )}
        {mode === "associate" && node.hid !== sourceHid && associationOptions(node.label).length > 0 && (
          <Button size="sm" disabled={isStaged(node.hid)} onClick={() => setSourceHid(node.hid)}>
            Use as source
          </Button>
        )}
        {associating && (
          <Button
            size="sm"
            variant="primary"
            disabled={Boolean(targetProblem(node)) || !staging.canEdit}
            title={targetProblem(node) ?? staging.locked ?? undefined}
            onClick={() => {
              const { source: from, association: link } = associating;
              staging.stage(createRel({ type: link.type, sourceId: link.out ? from.hid : node.hid, targetId: link.out ? node.hid : from.hid }));
            }}
          >
            Associate
          </Button>
        )}
      </div>
      {path.length > 0 && (
        <Section title="Path to Root">
          <ol className="nv-list">
            {path.map((step) => (
              <NodeRow key={step.hid} node={step} selected={step.hid === selected} onSelect={() => locate(step)} />
            ))}
          </ol>
        </Section>
      )}
    </>
  ) : (
    <EmptyState title={detail.isFetching ? "Loading" : "No selection"} />
  );

  const maxTier = Math.max(1, ...graph.nodes.map(tierOf));
  const total = identifier ? results.length : (search.data?.total ?? 0);
  const title = fileName("Navigator", hierarchy.data?.project?.name ?? "", scope);
  const loadError = hierarchy.error ?? search.error ?? (identifier ? located.error : null);

  return (
    <ToolShell
      manifest={manifestFor("navigator")}
      context={context}
      modes={MODES}
      mode={mode}
      onModeChange={setMode}
      actions={{ ...actions, exports: diagramExports(svg, title, layout.nodes.length > 0) }}
      stagedCount={staging.count}
      error={error ?? layout.error ?? (loadError ? errorText(loadError) : null)}
      status={
        <div className="nv-status">
          <SegmentedControl label="Scope" size="sm" options={SCOPES} value={scope} onChange={setScope} />
          <SegmentedControl
            label="Direction"
            size="sm"
            options={[
              { value: "DOWN", label: "Down" },
              { value: "RIGHT", label: "Right" },
            ]}
            value={direction}
            onChange={setDirection}
          />
          <Select
            aria-label="Tier depth"
            value={String(depth)}
            onChange={(event) => setDepth(Number(event.target.value))}
            options={[
              { value: "0", label: "All tiers" },
              ...Array.from({ length: maxTier }, (_, index) => ({ value: String(index + 1), label: `To tier ${index + 1}` })),
            ]}
          />
          <Checkbox label="HID" checked={labels.hid} onChange={(hid) => setLabels({ ...labels, hid })} />
          <Checkbox label="Name" checked={labels.name} onChange={(name) => setLabels({ ...labels, name })} />
          <Checkbox label="Type" checked={labels.type} onChange={(value) => setLabels({ ...labels, type: value })} />
          <Checkbox label="All relationships" checked={allRelationships} onChange={setAllRelationships} />
          <Checkbox label="Sandboxes" checked={sandboxes} onChange={setSandboxes} />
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
          title={mode === "associate" ? "Association" : mode === "clone" ? "Clone" : "Search"}
          filter={
            <>
              <Input
                type="search"
                aria-label="Search"
                placeholder="HID, uuid, name or description"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setLimit(PAGE);
                }}
              />
              <Select aria-label="Node type" options={TYPES} value={type} onChange={(event) => setType(event.target.value)} />
              <Checkbox label="Exact match" checked={exact} onChange={setExact} />
            </>
          }
        >
          {mode === "associate" && (
            <div className="nv-form">
              <dl className="ui-properties">
                <dt>Source</dt>
                <dd>{source ? nodeTitle(source) : "None"}</dd>
              </dl>
              {source && (
                <Select
                  label="Relationship"
                  value={association?.key ?? ""}
                  disabled={!options.length}
                  onChange={(event) => setAssociationKey(event.target.value)}
                  options={
                    options.length
                      ? options.map(({ key, type: rel, out, target }) => ({
                          value: key,
                          label: out ? `${rel} → ${NODE_SCHEMA[target].displayName}` : `${NODE_SCHEMA[target].displayName} → ${rel}`,
                        }))
                      : [{ value: "", label: "No cross-SoI relationships" }]
                  }
                />
              )}
            </div>
          )}
          {mode === "clone" && (
            <div className="nv-form">
              <dl className="ui-properties">
                <dt>Source</dt>
                <dd>{cloneSource ? nodeTitle(cloneSource) : "None"}</dd>
                <dt>Destination</dt>
                <dd className="ui-mono">{context.soiHID || "No SoI"}</dd>
              </dl>
              {cloneSource && cloneBlocker(cloneSource.label) && <Badge tone="warning">{cloneBlocker(cloneSource.label)}</Badge>}
              {cloning && (
                <>
                  <SegmentedControl
                    label="Clone type"
                    size="sm"
                    options={[
                      { value: "properties", label: "Properties Only" },
                      {
                        value: "requirements",
                        label: "With Requirements",
                        disabled: !requirements.length || !purpose,
                        title: !requirements.length ? "No allocated Requirements" : !purpose ? "Destination SoI has no Purpose" : undefined,
                      },
                    ]}
                    value={withRequirements && requirements.length ? "requirements" : "properties"}
                    onChange={(value) => setWithRequirements(value === "requirements")}
                  />
                  <Select
                    label="Parent"
                    value={parents.some(({ value }) => value === parentKey) ? parentKey : ""}
                    onChange={(event) => setParentKey(event.target.value)}
                    options={[{ value: "", label: parents.length ? "Select" : "No valid parent in SoI" }, ...parents]}
                  />
                  <Button
                    variant="primary"
                    disabled={!staging.canEdit || !parents.some(({ value }) => value === parentKey)}
                    title={staging.locked ?? undefined}
                    onClick={() => {
                      const [parentRelType, parentHID] = parentKey.split("|");
                      const copied = withRequirements ? requirements : NO_NODES;
                      const staged = staging.stage(
                        cloneStep({ source: cloneSource, parentHID, parentRelType, requirements: copied, purposeHID: purpose?.hid ?? null }),
                      );
                      if (staged) setCloneHid("");
                    }}
                  >
                    Stage {cloneLabel(cloneSource.label)} clone
                  </Button>
                </>
              )}
            </div>
          )}
          {needle && (
            <Section title="Results" count={total}>
              <ul className="nv-list">
                {results.map((result) => (
                  <NodeRow
                    key={result.hid}
                    node={result}
                    selected={result.hid === selected}
                    onSelect={() => locate(result)}
                    detail={<span className="nv-item-note ui-mono">{NODE_SCHEMA[result.label].stereotype}</span>}
                  />
                ))}
              </ul>
              {total > results.length && (
                <Button size="sm" variant="ghost" onClick={() => setLimit(limit + PAGE)}>
                  Show more
                </Button>
              )}
              {!results.length && !search.isFetching && !located.isFetching && <p className="ui-muted">No matches</p>}
            </Section>
          )}
        </ListPane>
        <div className="nv-stage">
          <SysMLDiagramCanvas
            nodes={layout.nodes}
            edges={layout.edges}
            sceneKey={layout.sceneKey}
            label="Project hierarchy"
            selectedId={selected}
            onSelect={(target) => {
              if (target.type === "canvas") setSelected(null);
              else if (target.type === "node") setSelected(target.id);
            }}
            onNodeOpen={host.openNode}
            onNodeMove={local.move}
            highlightedNodeIds={highlighted}
            showMinimap
            svgRef={svg}
            handleRef={canvas}
            empty={<EmptyState title={hierarchy.isPending || layout.busy ? "Loading" : "No nodes"} />}
          >
            <Legend items={labelLegend(scene.core)} />
          </SysMLDiagramCanvas>
        </div>
      </div>
      {modal}
      <ConfirmDialog
        open={confirming !== null}
        title="Change System of Interest?"
        message={confirming && `${confirming.hid} ${confirming.name}`}
        confirmLabel="Set as SoI"
        onCancel={() => setConfirming(null)}
        onConfirm={() => {
          if (confirming) host.selectSoI(confirming.hid, confirming.name);
          setConfirming(null);
        }}
      />
    </ToolShell>
  );
}

export function NavigatorTool(props: ToolProps) {
  const { soiHID, focusNodeHID, launchMode } = props.context;
  return <NavigatorView key={[soiHID, focusNodeHID, launchMode].join("|")} {...props} />;
}
export default NavigatorTool;
