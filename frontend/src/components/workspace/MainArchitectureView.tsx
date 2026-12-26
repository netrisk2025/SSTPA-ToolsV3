import { ChevronRight, ChevronsDownUp, ChevronsUpDown, Link, Pencil, Plus, Trash2 } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import type { CoreNode, CoreRelationship, NodeLabel } from "@/types/models";
import type { NotationResolver } from "../sysml/diagramTypes";
import { Badge, Button, cx, EmptyState, IconButton } from "../ui/Primitives";

/** One primary section. The domain schema supplies all ten, in order. */
export interface ArchitectureSection {
  label: NodeLabel;
  name: string;
  /** Relationship that places these nodes in the SoI, e.g. `HAS_ELEMENT`. */
  relType: string;
}

/** An outgoing relationship a node may own, whether or not it has any yet. */
export interface RelationshipOption {
  type: string;
  canAdd?: boolean;
  canAssociate?: boolean;
}

export interface MainArchitectureViewProps {
  soi: CoreNode | null;
  nodes: CoreNode[];
  relationships: CoreRelationship[];
  sections: ArchitectureSection[];
  getNotation: NotationResolver;
  getRelationshipOptions?: (node: CoreNode) => RelationshipOption[];
  selectedHID?: string | null;
  loading?: boolean;
  error?: string | null;
  readOnly?: boolean;
  /** Opens the node in the DataDrawer. */
  onInspect: (node: CoreNode) => void;
  onAdd?: (section: ArchitectureSection) => void;
  onAddRelated?: (node: CoreNode, relType: string) => void;
  onAssociate?: (node: CoreNode, relType: string) => void;
  /** The caller confirms, with orphan impact. */
  onDelete?: (node: CoreNode) => void;
}

const PAGE = 100;

interface RelatedEntry {
  relationship: CoreRelationship;
  node: CoreNode | undefined;
}

interface TreeContext
  extends Pick<
    MainArchitectureViewProps,
    "getNotation" | "getRelationshipOptions" | "selectedHID" | "readOnly" | "onInspect" | "onAddRelated" | "onAssociate" | "onDelete"
  > {
  outgoing: Map<string, RelatedEntry[]>;
  soiHID: string;
  isOpen: (path: string) => boolean;
  toggle: (path: string) => void;
}

const TRANSITION_TONE = { FUNCTIONAL: "neutral", COUNTERMEASURE_REQUIRED: "success", BOTH: "accent" } as const;

function TransitionDetail({ relationship }: { relationship: CoreRelationship }) {
  const { TransitionKind: kind, Trigger: trigger, GuardCondition: guard } = relationship.properties;
  const label = [trigger, guard && `[${String(guard)}]`].filter(Boolean).join(" ");
  return (
    <>
      {label && <span className="arch-transition">{label}</span>}
      {typeof kind === "string" && (
        <Badge mono tone={TRANSITION_TONE[kind as keyof typeof TRANSITION_TONE] ?? "neutral"}>
          {kind}
        </Badge>
      )}
    </>
  );
}

function groupRelated(node: CoreNode, context: TreeContext) {
  const groups = new Map<string, { option?: RelationshipOption; entries: RelatedEntry[] }>();
  for (const option of context.getRelationshipOptions?.(node) ?? []) groups.set(option.type, { option, entries: [] });
  const seenRels = new Set<string>();
  const combined = [
    ...(context.outgoing.get(node.uuid) ?? []),
    ...(node.hid !== node.uuid ? (context.outgoing.get(node.hid) ?? []) : []),
  ];
  for (const entry of combined) {
    if (seenRels.has(entry.relationship.id)) continue;
    seenRels.add(entry.relationship.id);
    const group = groups.get(entry.relationship.type) ?? { entries: [] };
    group.entries.push(entry);
    groups.set(entry.relationship.type, group);
  }
  return [...groups].map(([type, group]) => ({ type, ...group }));
}

function NodeCard({ node, via, path, context }: { node: CoreNode; via?: CoreRelationship; path: string; context: TreeContext }) {
  const open = context.isOpen(path);
  const groups = open ? groupRelated(node, context) : [];
  const relatedCount = context.outgoing.get(node.uuid)?.length ?? 0;
  const expandable = relatedCount > 0 || Boolean(context.getRelationshipOptions?.(node).length);
  const external = node.soiHID !== context.soiHID;
  const selected = context.selectedHID === node.hid;
  const title = `${node.hid} ${node.name}`;

  return (
    <li className="arch-item">
      <div className={cx("arch-row", selected && "arch-row-selected")}>
        <button
          type="button"
          className="arch-expand"
          aria-label={open ? `Collapse ${title}` : `Expand ${title}`}
          aria-expanded={open}
          disabled={!expandable}
          onClick={() => context.toggle(path)}
        >
          {expandable && <ChevronRight className="ui-chevron" size={14} strokeWidth={1.5} aria-hidden="true" />}
        </button>
        <button type="button" className="arch-node" aria-current={selected || undefined} onClick={() => context.onInspect(node)}>
          <span className="ui-mono arch-hid">{node.hid}</span>
          <span className="arch-name">{node.name}</span>
          <span className="ui-mono arch-stereotype">{context.getNotation(node.label).stereotype}</span>
          {node.shortDescription && <span className="arch-description">{node.shortDescription}</span>}
        </button>
        {via?.type === "TRANSITIONS_TO" && <TransitionDetail relationship={via} />}
        {external && (
          <Badge outline mono title="Owning SoI">
            {node.soiHID}
          </Badge>
        )}
        {relatedCount > 0 && (
          <span className="ui-count" title="Outgoing relationships">
            {relatedCount}
          </span>
        )}
        {!context.readOnly && !external && (
          <span className="arch-actions">
            <IconButton icon={Pencil} label={`Edit ${title}`} onClick={() => context.onInspect(node)} />
            {context.onDelete && <IconButton icon={Trash2} label={`Delete ${title}`} onClick={() => context.onDelete?.(node)} />}
          </span>
        )}
      </div>
      {open && (
        <div className="arch-children">
          {groups.map((group) => {
            const groupPath = `${path}/${group.type}`;
            // Groups open with their card; toggling records the exception.
            const groupOpen = !context.isOpen(groupPath);
            return (
              <section key={group.type} className="arch-group" aria-label={group.type}>
                <div className="arch-group-head">
                  <button
                    type="button"
                    className="ui-disclosure-toggle"
                    aria-expanded={groupOpen && group.entries.length > 0}
                    disabled={group.entries.length === 0}
                    onClick={() => context.toggle(groupPath)}
                  >
                    <ChevronRight className="ui-chevron" size={12} strokeWidth={1.5} aria-hidden="true" />
                    <span className="ui-mono">{group.type}</span>
                    <span className="ui-count">{group.entries.length}</span>
                  </button>
                  {!context.readOnly && !external && (
                    <span className="arch-actions">
                      {group.option?.canAdd && context.onAddRelated && (
                        <Button size="sm" variant="ghost" icon={Plus} onClick={() => context.onAddRelated?.(node, group.type)}>
                          Add
                        </Button>
                      )}
                      {group.option?.canAssociate && context.onAssociate && (
                        <Button size="sm" variant="ghost" icon={Link} onClick={() => context.onAssociate?.(node, group.type)}>
                          Associate
                        </Button>
                      )}
                    </span>
                  )}
                </div>
                {groupOpen && group.entries.length > 0 && <EntryList entries={group.entries} path={groupPath} context={context} />}
              </section>
            );
          })}
        </div>
      )}
    </li>
  );
}

function EntryList({ entries, path, context }: { entries: RelatedEntry[]; path: string; context: TreeContext }) {
  const [limit, setLimit] = useState(PAGE);
  return (
    <>
      <ul className="arch-list">
        {entries.slice(0, limit).map(({ relationship, node }) =>
          node ? (
            <NodeCard key={relationship.id} node={node} via={relationship} path={`${path}/${node.uuid}`} context={context} />
          ) : (
            // Beyond the loaded depth: identity only.
            <li key={relationship.id} className="arch-item">
              <div className="arch-row arch-row-unloaded">
                <span className="ui-mono arch-hid">{relationship.targetHID}</span>
                <span className="ui-mono arch-stereotype">{context.getNotation(relationship.targetLabel).stereotype}</span>
              </div>
            </li>
          ),
        )}
      </ul>
      {entries.length > limit && (() => {
        const remaining = entries.length - limit;
        const step = Math.min(PAGE, remaining);
        return (
          <Button size="sm" variant="ghost" onClick={() => setLimit(limit + PAGE)}>
            {remaining <= PAGE ? `Show ${remaining} more` : `Show ${step} more (${remaining} remaining)`}
          </Button>
        );
      })()}
    </>
  );
}

export function MainArchitectureView({
  soi,
  nodes,
  relationships,
  sections,
  getNotation,
  getRelationshipOptions,
  selectedHID,
  loading,
  error,
  readOnly,
  onInspect,
  onAdd,
  onAddRelated,
  onAssociate,
  onDelete,
}: MainArchitectureViewProps) {
  const [openPaths, setOpenPaths] = useState<ReadonlySet<string>>(new Set());
  const [closedSections, setClosedSections] = useState<ReadonlySet<NodeLabel>>(new Set());

  const { outgoing, members } = useMemo(() => {
    const byId = new Map<string, CoreNode>();
    for (const node of nodes) {
      byId.set(node.uuid, node);
      if (node.hid) byId.set(node.hid, node);
    }
    const related = new Map<string, RelatedEntry[]>();
    const addRel = (key: string, entry: RelatedEntry) => {
      if (!key) return;
      const list = related.get(key);
      if (list) list.push(entry);
      else related.set(key, [entry]);
    };
    const bySection = new Map<NodeLabel, RelatedEntry[]>(sections.map((section) => [section.label, []]));
    const placement = new Map(sections.map((section) => [`${section.relType}/${section.label}`, section.label]));
    const seenMember = new Set<string>();
    for (const relationship of relationships) {
      const node = byId.get(relationship.targetId) ?? byId.get(relationship.targetHID);
      const entry = { relationship, node };
      addRel(relationship.sourceId, entry);
      if (relationship.sourceHID && relationship.sourceHID !== relationship.sourceId) {
        addRel(relationship.sourceHID, entry);
      }
      const section = placement.get(`${relationship.type}/${relationship.targetLabel}`);
      if (section && node && (!soi?.hid || !node.soiHID || node.soiHID === soi.hid)) {
        const dedup = `${section}:${node.hid || node.uuid}`;
        if (!seenMember.has(dedup)) {
          seenMember.add(dedup);
          bySection.get(section)?.push(entry);
        }
      }
    }
    return { outgoing: related, members: bySection };
  }, [nodes, relationships, sections, soi?.hid]);

  const toggle = useCallback(
    (path: string) =>
      setOpenPaths((current) => {
        const next = new Set(current);
        if (!next.delete(path)) next.add(path);
        return next;
      }),
    [],
  );

  if (!soi) return <EmptyState title="Select a System of Interest" />;

  const context: TreeContext = {
    outgoing,
    soiHID: soi.hid,
    getNotation,
    getRelationshipOptions,
    selectedHID,
    readOnly,
    onInspect,
    onAddRelated,
    onAssociate,
    onDelete,
    isOpen: (path) => openPaths.has(path),
    toggle,
  };
  const allClosed = closedSections.size === sections.length;

  return (
    <div className="arch" aria-busy={loading || undefined}>
      <header className="arch-header">
        <div>
          <span className="ui-mono arch-soi-id">
            {getNotation(soi.label).stereotype} {soi.hid}
          </span>
          <h1>{soi.name}</h1>
          {soi.shortDescription && <p>{soi.shortDescription}</p>}
        </div>
        <div className="arch-header-actions">
          <IconButton
            icon={allClosed ? ChevronsUpDown : ChevronsDownUp}
            label={allClosed ? "Expand all" : "Collapse all"}
            onClick={() => {
              setClosedSections(allClosed ? new Set() : new Set(sections.map((section) => section.label)));
              if (!allClosed) setOpenPaths(new Set());
            }}
          />
          <Button size="sm" icon={readOnly ? undefined : Pencil} onClick={() => onInspect(soi)}>
            {readOnly ? "Inspect" : "Edit"}
          </Button>
        </div>
      </header>

      {error && (
        <div className="ui-notice ui-tone-error" role="alert">
          {error}
        </div>
      )}

      {sections.map((section) => {
        const entries = members.get(section.label) ?? [];
        const open = !closedSections.has(section.label);
        return (
          <section key={section.label} className="arch-section" aria-label={section.name}>
            <div className="arch-section-head">
              <button
                type="button"
                className="ui-disclosure-toggle"
                aria-expanded={open}
                onClick={() =>
                  setClosedSections((current) => {
                    const next = new Set(current);
                    if (!next.delete(section.label)) next.add(section.label);
                    return next;
                  })
                }
              >
                <ChevronRight className="ui-chevron" size={14} strokeWidth={1.5} aria-hidden="true" />
                <h2>{section.name}</h2>
                <span className="ui-mono arch-stereotype">{getNotation(section.label).stereotype}</span>
                <span className="ui-count">{entries.length}</span>
              </button>
              {!readOnly && onAdd && (
                <Button size="sm" variant="ghost" icon={Plus} aria-label={`Add ${section.name}`} onClick={() => onAdd(section)}>
                  Add
                </Button>
              )}
            </div>
            {open && (
              <div className="arch-card">
                {entries.length > 0 ? (
                  <EntryList entries={entries} path={section.label} context={context} />
                ) : (
                  <p className="arch-none">{loading ? "Loading" : "None"}</p>
                )}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
