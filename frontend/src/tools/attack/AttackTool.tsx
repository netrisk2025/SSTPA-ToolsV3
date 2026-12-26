import { BookOpen, ChevronRight, Plus } from "lucide-react";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { AttackLevel, CoreNode, CoreRelationship, ReferenceNode } from "@/types/models";
import { api } from "@/api/client";
import { useCommitMutation } from "@/api/queries";
import { ToolShell } from "@/components/shell/ToolShell";
import { measureDiagramNode, SysMLCompartmentNode } from "@/components/sysml";
import {
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  Input,
  Modal,
  SegmentedControl,
  Select,
  Textarea,
  type StatusTone,
} from "@/components/ui/Primitives";
import { getToolManifest } from "@/domain/manifests";
import { NODE_SCHEMA } from "@/domain/schema";
import { downloadText } from "@/domain/sysmlFormat";
import { useWorkspaceStore } from "@/store/useWorkspaceStore";
import { DryRunCommitDialog } from "../loss/support/CommitDialog";
import {
  assurances,
  criticalities,
  ENTITY_LABELS,
  isDraftId,
  newDraftId,
  type GraphIndex,
} from "../loss/support/graph";
import { cardSpec } from "../loss/support/nodeSpec";
import {
  errorText,
  useDiagramExports,
  useModelPanel,
  useRefresh,
  useSoIIndex,
  useUnsavedGuard,
  type AnalysisToolProps,
} from "../loss/support/toolSupport";
import { ReferencePickerModal } from "../reference/ReferenceBrowser";
import { attackLevelFor, REFERENCE_TARGETS } from "../reference/referenceData";
import { AttackDetail } from "./AttackDetail";
import { ATTACK_FEATURES, AttackHierarchy } from "./AttackHierarchy";
import {
  addRelationship,
  applyDraft,
  assetScope,
  catalogExport,
  coverageCsv,
  draftRequest,
  draftSize,
  EMPTY_DRAFT,
  exploitsOf,
  hierarchyMarkdown,
  LEVELS,
  levelOf,
  lossScope,
  parentError,
  parentOf,
  readinessOf,
  removeAttack,
  removeRelationship,
  setParent,
  setProperties,
  type AttackDraft,
  type Readiness,
} from "./attackModel";

type Mode = "entity" | "hierarchy";
const READINESS_TONE: Record<Readiness, StatusTone> = { Ready: "success", "No attacks": "warning", "Not traced": "neutral" };

/* -------------------------------------------------------------- roster */

function EntityRoster({
  view,
  scope,
  selected,
  onSelect,
}: {
  view: GraphIndex;
  scope: Set<string> | null;
  selected: string | null;
  onSelect: (hid: string) => void;
}) {
  const [text, setText] = useState("");
  const [type, setType] = useState("");
  const [withAttacks, setWithAttacks] = useState(false);
  const [critical, setCritical] = useState(false);
  const matches = (node: CoreNode) =>
    (!scope || scope.has(node.hid)) &&
    (!withAttacks || view.in(node.hid, "EXPLOITS").length > 0) &&
    (!critical || criticalities(node).length > 0) &&
    `${node.hid} ${node.name}`.toLowerCase().includes(text.trim().toLowerCase());
  const groups = ENTITY_LABELS.filter((label) => !type || label === type).map((label) => ({
    label,
    nodes: view.list(label).filter(matches),
  }));
  return (
    <nav className="sa-side" aria-label="Entity roster">
      <div className="sa-block" style={{ padding: "var(--space-3)", gap: "var(--space-2)" }}>
        <Input aria-label="Filter entities" type="search" placeholder="HID or name" value={text} onChange={(event) => setText(event.target.value)} />
        <Select
          aria-label="Entity type"
          value={type}
          onChange={(event) => setType(event.target.value)}
          options={[
            { value: "", label: "All entity types" },
            ...ENTITY_LABELS.map((label) => ({ value: label, label: NODE_SCHEMA[label].displayName })),
          ]}
        />
        <div className="sa-row">
          <Checkbox label="Has attacks" checked={withAttacks} onChange={setWithAttacks} />
          <Checkbox label="Critical" checked={critical} onChange={setCritical} />
        </div>
      </div>
      {groups.map(({ label, nodes }) => (
        <section key={label} aria-label={NODE_SCHEMA[label].displayName}>
          <div className="sa-group">
            <span>{NODE_SCHEMA[label].displayName}</span>
            <span className="ui-mono">{NODE_SCHEMA[label].stereotype}</span>
            <span className="ui-spacer" />
            {nodes.length}
          </div>
          {nodes.map((node) => {
            const readiness = readinessOf(view, node.hid);
            const count = view.in(node.hid, "EXPLOITS").length;
            return (
              <button
                key={node.hid}
                type="button"
                className="sa-item"
                aria-current={node.hid === selected}
                onClick={() => onSelect(node.hid)}
              >
                <span className="sa-item-text">
                  <span>{node.name}</span>
                  <span className="ui-mono">{node.hid}</span>
                </span>
                <span className="ui-count" title="Attacks">
                  {count}
                </span>
                <Badge tone={READINESS_TONE[readiness]} title="Loss Tool readiness">
                  {readiness}
                </Badge>
              </button>
            );
          })}
        </section>
      ))}
    </nav>
  );
}

/* --------------------------------------------------------- entity view */

function AttackCard({ attack }: { attack: CoreNode }) {
  const spec = useMemo(() => cardSpec(attack, ATTACK_FEATURES), [attack]);
  const { width, height } = measureDiagramNode({ kind: "sysml", spec });
  return (
    <svg className="sa-card-svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <SysMLCompartmentNode spec={spec} />
    </svg>
  );
}

function AttackBranch({
  attack,
  attacks,
  view,
  cards,
  selected,
  onSelect,
}: {
  attack: CoreNode;
  attacks: CoreNode[];
  view: GraphIndex;
  cards: boolean;
  selected: string | null;
  onSelect: (hid: string) => void;
}) {
  const [open, setOpen] = useState(true);
  const children = attacks.filter((child) => parentOf(view, child.hid)?.hid === attack.hid);
  return (
    <li>
      <div className="sa-tree-row">
        <button
          type="button"
          className="sa-toggle"
          aria-expanded={open}
          aria-label={`${open ? "Collapse" : "Expand"} ${attack.name}`}
          disabled={children.length === 0}
          onClick={() => setOpen(!open)}
        >
          <ChevronRight size={12} strokeWidth={1.5} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="sa-item"
          aria-current={attack.hid === selected}
          aria-label={`${attack.hid} ${attack.name}`}
          onClick={() => onSelect(attack.hid)}
        >
          {cards ? (
            <AttackCard attack={attack} />
          ) : (
            <>
              <Badge mono>{levelOf(attack)}</Badge>
              <span className="sa-item-text">
                <span>{attack.name || "Unnamed"}</span>
                <span className="ui-mono">
                  {NODE_SCHEMA.Attack.stereotype} {isDraftId(attack.hid) ? "" : attack.hid}
                </span>
              </span>
              {isDraftId(attack.hid) && <Badge outline>not yet committed</Badge>}
              {attack.properties.IsRVCandidate === true && <Badge tone="warning">RV candidate</Badge>}
              {view.in(attack.hid, "BLOCKS").length > 0 && (
                <span className="ui-count" title="Countermeasures">
                  {view.in(attack.hid, "BLOCKS").length} blocks
                </span>
              )}
            </>
          )}
        </button>
      </div>
      {open && children.length > 0 && (
        <ul className="sa-tree">
          {children.map((child) => (
            <AttackBranch key={child.hid} attack={child} attacks={attacks} view={view} cards={cards} selected={selected} onSelect={onSelect} />
          ))}
        </ul>
      )}
    </li>
  );
}

/* -------------------------------------------------------------- create */

function CreateAttackDialog({
  entity,
  onCreate,
  onClose,
}: {
  entity: CoreNode | undefined;
  onCreate: (properties: Record<string, unknown>) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [level, setLevel] = useState<AttackLevel>("TACTIC");
  return (
    <Modal
      open
      title="New Attack"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!name.trim() || !description.trim()}
            onClick={() =>
              onCreate({ Name: name.trim(), ShortDescription: description.trim(), AttackLevel: level, IsRVCandidate: false })
            }
          >
            Stage
          </Button>
        </>
      }
    >
      <div className="sa-form">
        <dl className="ui-properties">
          <dt className="ui-mono">EXPLOITS</dt>
          <dd>{entity ? `${entity.hid} ${entity.name}` : "Unassociated — cannot appear in Attack Tree"}</dd>
        </dl>
        <Input label="Name" required value={name} onChange={(event) => setName(event.target.value)} />
        <Textarea label="ShortDescription" required maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} />
        <Select
          label="AttackLevel"
          value={level}
          onChange={(event) => setLevel(event.target.value as AttackLevel)}
          options={LEVELS.map((value) => ({ value, label: value }))}
        />
      </div>
    </Modal>
  );
}

function CreateHazardDialog({
  attack,
  environments,
  defaultEnvironment,
  onCreate,
  onClose,
}: {
  attack: CoreNode;
  environments: CoreNode[];
  defaultEnvironment: string;
  onCreate: (environmentHid: string, properties: Record<string, unknown>) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [environmentHid, setEnvironmentHid] = useState(defaultEnvironment || environments[0]?.hid || "");
  return (
    <Modal
      open
      title="Create Hazard"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!name.trim() || !description.trim() || !environmentHid}
            onClick={() => onCreate(environmentHid, { Name: name.trim(), ShortDescription: description.trim() })}
          >
            Stage
          </Button>
        </>
      }
    >
      <div className="sa-form">
        <dl className="ui-properties">
          <dt className="ui-mono">USES_ATTACK</dt>
          <dd>
            <span className="ui-mono">{isDraftId(attack.hid) ? "not yet committed" : attack.hid}</span> {attack.name || "Unnamed"}
          </dd>
        </dl>
        <Select
          label="Environment [:HAS_HAZARD]"
          value={environmentHid}
          onChange={(event) => setEnvironmentHid(event.target.value)}
          options={environments.map((node) => ({ value: node.hid, label: `${node.hid} ${node.name}` }))}
        />
        <Input label="Name" required value={name} onChange={(event) => setName(event.target.value)} />
        <Textarea label="ShortDescription" required maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} />
      </div>
    </Modal>
  );
}

/* ---------------------------------------------------------------- tool */

export function AttackTool({ context, onOpenNode, onOpenTool }: AnalysisToolProps) {
  const manifest = getToolManifest("attack")!;
  const { index: live, error, isLoading } = useSoIIndex(context.soiHID);
  const [mode, setMode] = useState<Mode>(
    context.launchMode === "hierarchy" || context.focusNodeLabel === "Asset" ? "hierarchy" : "entity",
  );
  const [draft, setDraft] = useState<AttackDraft>(EMPTY_DRAFT);
  const [entity, setEntity] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [scopeHid, setScopeHid] = useState(
    context.focusNodeLabel === "Asset" || context.focusNodeLabel === "Loss" ? (context.focusNodeHID ?? "") : "",
  );
  const [level, setLevel] = useState("");
  const [association, setAssociation] = useState("");
  const [cards, setCards] = useState<"list" | "cards">("list");
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [dialog, setDialog] = useState<"create" | "hazard" | "clone" | "commit" | "revert" | null>(null);
  const [deleting, setDeleting] = useState<CoreNode | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const toast = useWorkspaceStore((state) => state.toast);
  const refresh = useRefresh();
  const commit = useCommitMutation();

  const view = useMemo(() => (live ? applyDraft(live, draft, context.soiHID) : null), [live, draft, context.soiHID]);
  const staged = draftSize(draft);
  useUnsavedGuard(staged > 0);
  const selection = useMemo(() => (selected && !isDraftId(selected) ? [selected] : []), [selected]);
  const model = useModelPanel({
    slug: "attack",
    context,
    selection,
    staged: staged > 0,
    onSelectHid: (hid) => {
      if (view?.node(hid)?.label === "Attack") setSelected(hid);
    },
  });
  const readOnly = context.readOnly || model.editing;

  // Apply the invoking node once the graph is available.
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!live || focused) return;
    setFocused(true);
    const node = live.node(context.focusNodeHID);
    if (node && ENTITY_LABELS.includes(node.label)) setEntity(node.hid);
    if (node?.label === "Attack") {
      setSelected(node.hid);
      setEntity(live.out(node.hid, "EXPLOITS")[0]?.targetHID ?? null);
    }
  }, [live, focused, context.focusNodeHID]);

  const scope = useMemo(() => {
    const node = view?.node(scopeHid);
    if (!view || !node) return null;
    return node.label === "Loss" ? lossScope(view, node.hid) : assetScope(view, node.hid);
  }, [view, scopeHid]);
  const problems = useMemo(() => {
    if (!view) return [];
    return view.list("Attack").flatMap((attack) => {
      const parent = parentOf(view, attack.hid);
      const reason = parent && parentError(attack, parent);
      return [
        ...(attack.name.trim() ? [] : [`${attack.hid}: Name required`]),
        ...(reason ? [`${attack.name}: ${reason}`] : []),
      ];
    });
  }, [view]);
  const hierarchy = useMemo(
    () =>
      view
        ? view
            .list("Attack")
            .filter(
              (attack) =>
                (!level || levelOf(attack) === level) &&
                (!scope || scope.attacks.has(attack.hid)) &&
                (!association ||
                  (association === "none"
                    ? view.out(attack.hid, "EXPLOITS").length === 0
                    : view.out(attack.hid, "EXPLOITS").some((edge) => edge.targetHID === association))),
            )
        : [],
    [view, level, scope, association],
  );
  const diagram = useDiagramExports(
    `${context.soiHID}-attack-hierarchy`,
    `Attack hierarchy ${context.soiHID}`,
    mode === "hierarchy" && hierarchy.length > 0,
  );

  const clone = useMutation({
    mutationFn: async (item: ReferenceNode) => {
      const response = await api.reference.clone({
        soiHID: context.soiHID,
        refFramework: item.frameworkName,
        refExternalId: item.externalId,
        createNewCoreLabel: "Attack",
        parentId: entity!,
      });
      const hid = response.createdNodes.find(({ node }) => node.label === "Attack")?.hid;
      if (!hid) throw new Error("The clone response did not include the new Attack.");
      return { hid, level: attackLevelFor(item) };
    },
    onSuccess: async ({ hid, level: mapped }) => {
      // The clone endpoint applies the default TACTIC level; other mappings are staged for review.
      if (mapped !== "TACTIC") setDraft((current) => ({ ...current, updates: { ...current.updates, [hid]: { AttackLevel: mapped } } }));
      setDialog(null);
      setSelected(hid);
      setInspectorOpen(true);
      toast(`${hid} cloned.${mapped !== "TACTIC" ? ` AttackLevel ${mapped} staged.` : ""}`, "success");
      await refresh();
    },
  });
  const request = useMemo(() => draftRequest(draft, context.soiHID), [draft, context.soiHID]);

  if (!live || !view)
    return (
      <ToolShell manifest={manifest} context={context} error={error ? errorText(error) : null}>
        <EmptyState title={isLoading ? "Loading" : "No data"} />
      </ToolShell>
    );

  const entityNode = view.node(entity);
  const attacks = entityNode ? exploitsOf(view, entityNode.hid).filter((attack) => !scope || scope.attacks.has(attack.hid)) : [];
  const roots = attacks.filter((attack) => !attacks.some((other) => other.hid === parentOf(view, attack.hid)?.hid));
  const attack = view.node(selected);
  const selectedAttack = attack?.label === "Attack" ? attack : null;
  const environments = view.list("Environment");
  const defaultEnvironment =
    (view.node(scopeHid)?.label === "Loss" ? view.out(scopeHid, "HAS_ENVIRONMENT")[0]?.targetHID : undefined) ??
    environments[0]?.hid ??
    "";
  const reparent = (child: string, parent: string) => {
    const reason = parentError(view.node(child)!, view.node(parent)!);
    setNotice(reason);
    if (!reason) setDraft((current) => setParent(current, live, view, child, parent));
  };
  const scopeOptions = [
    { value: "", label: "All assets" },
    ...view.list("Asset").map((node) => ({
      value: node.hid,
      label: [`${node.hid} ${node.name}`, criticalities(node).join(", "), assurances(node).join(", ")].filter(Boolean).join(" · "),
    })),
    ...view.list("Loss").map((node) => ({ value: node.hid, label: `${node.hid} ${node.name}` })),
  ];
  const toolbar: ReactNode = (
    <>
      <Button size="sm" icon={Plus} disabled={readOnly} onClick={() => setDialog("create")}>
        New Attack
      </Button>
      <Button
        size="sm"
        icon={Plus}
        disabled={readOnly || !selectedAttack || environments.length === 0}
        title={!selectedAttack ? "Select an Attack first" : environments.length === 0 ? "SoI has no Environment" : undefined}
        onClick={() => setDialog("hazard")}
      >
        Create Hazard
      </Button>
      <Button
        size="sm"
        icon={BookOpen}
        disabled={readOnly || !entityNode}
        title={entityNode ? undefined : "Select an entity first"}
        onClick={() => {
          clone.reset();
          setDialog("clone");
        }}
      >
        Clone from Reference
      </Button>
      {onOpenTool && (
        <Button size="sm" variant="ghost" onClick={() => onOpenTool("loss", scope && view.node(scopeHid)?.label === "Loss" ? scopeHid : undefined)}>
          Loss Tool
        </Button>
      )}
    </>
  );

  return (
    <ToolShell<Mode>
      manifest={manifest}
      context={context}
      modes={[
        { value: "entity", label: "Entity" },
        { value: "hierarchy", label: "Hierarchy" },
      ]}
      mode={mode}
      onModeChange={setMode}
      error={error ? errorText(error) : (notice ?? (problems.length > 0 ? problems.join(" ") : null))}
      stagedCount={staged}
      toolbar={toolbar}
      actions={{
        revert: { disabled: staged === 0, onRun: () => setDialog("revert") },
        commit: {
          disabled: readOnly || staged === 0 || problems.length > 0,
          title: problems[0],
          onRun: () => {
            commit.reset();
            setDialog("commit");
          },
        },
        exports: [
          {
            id: "coverage",
            label: "Entity Attack Coverage CSV",
            onRun: () => downloadText(coverageCsv(view), `${context.soiHID}-attack-coverage.csv`, "text/csv;charset=utf-8"),
          },
          {
            id: "catalog-csv",
            label: "Attack Catalog CSV",
            onRun: () => downloadText(catalogExport(view, "csv"), `${context.soiHID}-attack-catalog.csv`, "text/csv;charset=utf-8"),
          },
          {
            id: "catalog-md",
            label: "Attack Catalog Markdown",
            onRun: () => downloadText(catalogExport(view, "md"), `${context.soiHID}-attack-catalog.md`, "text/markdown;charset=utf-8"),
          },
          {
            id: "hierarchy-md",
            label: "Attack Hierarchy Markdown",
            onRun: () => downloadText(hierarchyMarkdown(view, context.soiHID), `${context.soiHID}-attack-hierarchy.md`, "text/markdown;charset=utf-8"),
          },
          ...diagram.options,
        ],
      }}
      inspector={
        <AttackDetail
          attack={selectedAttack}
          view={view}
          readOnly={readOnly}
          onEdit={(hid, properties) => setDraft((current) => setProperties(current, hid, properties))}
          onLink={(hid, type, target) => setDraft((current) => addRelationship(current, live, hid, type, target))}
          onUnlink={(edge: CoreRelationship) =>
            setDraft((current) =>
              edge.type === "USES_ATTACK" && isDraftId(edge.sourceHID)
                ? removeAttack(current, live, edge.sourceHID)
                : removeRelationship(current, edge),
            )
          }
          onParent={(hid, parent) => setDraft((current) => setParent(current, live, view, hid, parent))}
          onDelete={(node) => (isDraftId(node.hid) ? setDraft((current) => removeAttack(current, live, node.hid)) : setDeleting(node))}
          onCreateHazard={environments.length > 0 ? () => setDialog("hazard") : undefined}
          onSelectAttack={setSelected}
          onOpenNode={onOpenNode}
        />
      }
      inspectorOpen={inspectorOpen}
      onInspectorOpenChange={setInspectorOpen}
      modelText={model.element}
      modelTextOpen={model.open}
      onModelTextOpenChange={model.setOpen}
    >
      <div className="sa-bar">
        <Select aria-label="Asset scope" value={scopeHid} onChange={(event) => setScopeHid(event.target.value)} options={scopeOptions} />
        {mode === "hierarchy" ? (
          <>
            <Select
              aria-label="AttackLevel"
              value={level}
              onChange={(event) => setLevel(event.target.value)}
              options={[{ value: "", label: "All levels" }, ...LEVELS.map((value) => ({ value, label: value }))]}
            />
            <Select
              aria-label="Entity association"
              value={association}
              onChange={(event) => setAssociation(event.target.value)}
              options={[
                { value: "", label: "All entities" },
                { value: "none", label: "Unassociated" },
                ...view.list(...ENTITY_LABELS).map((node) => ({ value: node.hid, label: `${node.hid} ${node.name}` })),
              ]}
            />
            <span className="ui-count">{hierarchy.length} attacks</span>
          </>
        ) : (
          <SegmentedControl
            label="Attack presentation"
            size="sm"
            options={[
              { value: "list", label: "List" },
              { value: "cards", label: "Cards" },
            ]}
            value={cards}
            onChange={setCards}
          />
        )}
      </div>
      {mode === "entity" ? (
        <div className="sa-columns">
          <EntityRoster view={view} scope={scope?.entities ?? null} selected={entity} onSelect={setEntity} />
          <div className="sa-pane" aria-label="Attack associations">
            {entityNode ? (
              <>
                <div className="sa-bar">
                  <span className="ui-mono">{NODE_SCHEMA[entityNode.label].stereotype}</span>
                  <strong>{entityNode.name}</strong>
                  <Badge mono>{entityNode.hid}</Badge>
                  {criticalities(entityNode).map((name) => (
                    <Badge key={name} outline>
                      {name}
                    </Badge>
                  ))}
                </div>
                {roots.length > 0 ? (
                  <ul className="sa-tree">
                    {roots.map((root) => (
                      <AttackBranch
                        key={root.hid}
                        attack={root}
                        attacks={attacks}
                        view={view}
                        cards={cards === "cards"}
                        selected={selected}
                        onSelect={(hid) => {
                          setSelected(hid);
                          setInspectorOpen(true);
                        }}
                      />
                    ))}
                  </ul>
                ) : (
                  <EmptyState title="No attacks exploit this entity" />
                )}
              </>
            ) : (
              <EmptyState title="Select an entity" />
            )}
          </div>
        </div>
      ) : (
        <AttackHierarchy
          view={view}
          attacks={hierarchy}
          sceneKey={`${context.soiHID}/${scopeHid}/${level}/${association}`}
          selected={selected}
          readOnly={readOnly}
          svgRef={diagram.svgRef}
          onSelect={(hid) => {
            setNotice(null);
            setSelected(hid);
          }}
          onOpen={(hid) => !isDraftId(hid) && onOpenNode?.(hid)}
          onReparent={reparent}
        />
      )}

      {dialog === "create" && (
        <CreateAttackDialog
          entity={mode === "entity" ? entityNode : undefined}
          onClose={() => setDialog(null)}
          onCreate={(properties) => {
            const tempId = newDraftId();
            setDraft((current) => {
              const next = { ...current, creates: [...current.creates, { tempId, label: "Attack" as const, properties }] };
              return mode === "entity" && entityNode ? addRelationship(next, live, tempId, "EXPLOITS", entityNode.hid) : next;
            });
            setSelected(tempId);
            setInspectorOpen(true);
            setDialog(null);
          }}
        />
      )}
      {dialog === "hazard" && selectedAttack && (
        <CreateHazardDialog
          attack={selectedAttack}
          environments={environments}
          defaultEnvironment={defaultEnvironment}
          onClose={() => setDialog(null)}
          onCreate={(environmentHid, properties) => {
            const tempId = newDraftId();
            setDraft((current) => {
              let next: AttackDraft = {
                ...current,
                creates: [...current.creates, { tempId, label: "Hazard" as const, properties }],
              };
              next = addRelationship(next, live, environmentHid, "HAS_HAZARD", tempId);
              next = addRelationship(next, live, tempId, "USES_ATTACK", selectedAttack.hid);
              return next;
            });
            setInspectorOpen(true);
            setDialog(null);
          }}
        />
      )}
      {dialog === "clone" && (
        <ReferencePickerModal
          open
          title={`Clone Attack for ${entityNode?.hid}`}
          allowedTypes={REFERENCE_TARGETS.Attack!}
          confirmLabel="Clone"
          busy={clone.isPending}
          error={clone.error ? errorText(clone.error) : null}
          onConfirm={(item) => clone.mutate(item)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "commit" && (
        <DryRunCommitDialog
          request={request}
          busy={commit.isPending}
          error={commit.error ? errorText(commit.error) : null}
          onCancel={() => setDialog(null)}
          onConfirm={() =>
            commit.mutate(request, {
              onSuccess: (response) => {
                const created = response.createdNodes.find((item) => item.tempId === selected);
                setDraft(EMPTY_DRAFT);
                setSelected(created?.hid ?? (selected && !isDraftId(selected) ? selected : null));
                setDialog(null);
                toast("Attack changes committed.", "success");
              },
            })
          }
        />
      )}
      <ConfirmDialog
        open={dialog === "revert"}
        title="Discard staged changes?"
        message={`${staged} staged ${staged === 1 ? "change" : "changes"} will be discarded.`}
        confirmLabel="Discard"
        danger
        onCancel={() => setDialog(null)}
        onConfirm={() => {
          setDraft(EMPTY_DRAFT);
          setDialog(null);
        }}
      />
      <ConfirmDialog
        open={deleting !== null}
        title="Stage deletion?"
        message={
          deleting && (
            <p>
              <span className="ui-mono">{deleting.hid}</span> {deleting.name} and its {live.in(deleting.hid).length + live.out(deleting.hid).length}{" "}
              relationships will be removed on commit. Attack Trees that contain it become invalidated.
            </p>
          )
        }
        confirmLabel="Stage deletion"
        danger
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          if (deleting) setDraft((current) => removeAttack(current, live, deleting.hid));
          setDeleting(null);
          setSelected(null);
        }}
      />
    </ToolShell>
  );
}
