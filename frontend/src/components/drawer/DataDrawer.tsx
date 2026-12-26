import { ArrowLeft, ArrowRight, Copy, Link, Plus, Unlink, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { CoreNode } from "@/types/models";
import type { NotationResolver } from "../sysml/diagramTypes";
import { Badge, Button, ConfirmDialog, cx, Disclosure, EmptyState, IconButton, ResizeHandle } from "../ui/Primitives";
import { CommitConfirmModal } from "./CommitConfirmModal";
import type { CommitPreview, DrawerField, DrawerRelationshipGroup, DrawerRelationshipItem, DrawerValue } from "./drawerTypes";
import { PropertyField } from "./PropertyField";

export type { CommitPreview, DrawerField, DrawerRelationshipGroup, DrawerRelationshipItem, DrawerValue } from "./drawerTypes";
export { CommitConfirmModal, type CommitConfirmModalProps } from "./CommitConfirmModal";
export { PropertyField, type PropertyFieldProps } from "./PropertyField";

export interface DataDrawerProps {
  node: CoreNode | null;
  getNotation: NotationResolver;
  fields: DrawerField[];
  relationships: DrawerRelationshipGroup[];
  /** Node belongs to another SoI: read-only, with the navigate notice. */
  outOfSoI?: boolean;
  readOnly?: boolean;
  /** Created but not committed; no HID yet. */
  staged?: boolean;
  dirty: boolean;
  loading?: boolean;
  error?: string | null;
  width?: number;
  onWidthChange?: (width: number) => void;

  onFieldChange: (key: string, value: DrawerValue) => void;
  onRelationshipFieldChange?: (relationshipId: string, key: string, value: DrawerValue) => void;
  onAddRelated?: (group: DrawerRelationshipGroup) => void;
  onAssociate?: (group: DrawerRelationshipGroup) => void;
  onRemoveRelationship?: (group: DrawerRelationshipGroup, item: DrawerRelationshipItem) => void;
  onOpenNode?: (node: CoreNode) => void;

  /** Commit pressed: build `commitPreview` and set `confirming`. */
  onRequestCommit: () => void;
  confirming: boolean;
  commitPreview: CommitPreview | null;
  committing?: boolean;
  commitError?: string | null;
  onConfirmCommit: () => void;
  onDismissCommit: () => void;
  /** Discards staged edits. */
  onCancel: () => void;
  onClose: () => void;
}

const SECTIONS: Array<{ id: DrawerField["section"]; title: string }> = [
  { id: "id", title: "ID" },
  { id: "description", title: "Description" },
  { id: "type", title: "Type Properties" },
];

function CopyHidButton({ hid }: { hid: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), 1500);
    return () => clearTimeout(timer);
  }, [state]);
  return (
    <>
      <IconButton
        icon={Copy}
        label="Copy HID"
        onClick={() => {
          navigator.clipboard.writeText(hid).then(
            () => setState("copied"),
            () => setState("failed"),
          );
        }}
      />
      <span className="ui-muted" role="status">
        {state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : ""}
      </span>
    </>
  );
}

function RelationshipRow({
  group,
  item,
  getNotation,
  readOnly,
  onRemove,
  onOpenNode,
  onFieldChange,
  onValidityChange,
}: {
  group: DrawerRelationshipGroup;
  item: DrawerRelationshipItem;
  getNotation: NotationResolver;
  readOnly: boolean;
  onRemove?: () => void;
  onOpenNode?: (node: CoreNode) => void;
  onFieldChange?: (key: string, value: DrawerValue) => void;
  onValidityChange: (key: string, valid: boolean) => void;
}) {
  const [blocked, setBlocked] = useState(false);
  const { node, relationship } = item;
  const outgoing = group.direction === "outgoing";
  const hid = node?.hid ?? (outgoing ? relationship.targetHID : relationship.sourceHID);
  const label = node?.label ?? (outgoing ? relationship.targetLabel : relationship.sourceLabel);
  return (
    <li className={cx("drawer-related", item.staged && `drawer-related-${item.staged}`)}>
      <div className="drawer-related-row">
        <button
          type="button"
          className="drawer-related-node"
          disabled={!node || !onOpenNode}
          onClick={() => (item.outOfSoI ? setBlocked(true) : node && onOpenNode?.(node))}
        >
          <span className="drawer-related-head">
            <span className="ui-mono">{hid}</span>
            <span className="ui-mono ui-muted">{getNotation(label).stereotype}</span>
            {item.staged === "added" && <Badge tone="accent">Staged</Badge>}
            {item.staged === "removed" && <Badge tone="error">Removed</Badge>}
          </span>
          {node && <span className="drawer-related-name">{node.name}</span>}
          {node?.shortDescription && <span className="drawer-related-text">{node.shortDescription}</span>}
        </button>
        {!readOnly && group.canRemove && onRemove && item.staged !== "removed" && (
          <IconButton icon={Unlink} label={`Remove relationship with ${hid}`} onClick={onRemove} />
        )}
      </div>
      {blocked && (
        <div className="ui-notice drawer-navigate" role="alert">
          <span>
            Navigate to: <span className="ui-mono">{hid}</span> to edit
          </span>
          <CopyHidButton hid={hid} />
        </div>
      )}
      {item.fields && item.fields.length > 0 && (
        <div className="drawer-related-fields">
          {item.fields.map((field) => (
            <PropertyField
              key={field.key}
              field={field}
              readOnly={readOnly || !onFieldChange || item.staged === "removed"}
              onChange={(key, value) => onFieldChange?.(key, value)}
              onValidityChange={onValidityChange}
            />
          ))}
        </div>
      )}
    </li>
  );
}

export function DataDrawer(props: DataDrawerProps) {
  const {
    node,
    getNotation,
    fields,
    relationships,
    outOfSoI = false,
    staged,
    dirty,
    loading,
    error,
    width = 380,
    onWidthChange,
    onFieldChange,
    onRelationshipFieldChange,
    onAddRelated,
    onAssociate,
    onRemoveRelationship,
    onOpenNode,
    onRequestCommit,
    confirming,
    commitPreview,
    committing,
    commitError,
    onConfirmCommit,
    onDismissCommit,
    onCancel,
    onClose,
  } = props;
  const readOnly = Boolean(props.readOnly) || outOfSoI;
  const [closedSections, setClosedSections] = useState<ReadonlySet<string>>(new Set());
  const [invalid, setInvalid] = useState<ReadonlySet<string>>(new Set());
  const [discarding, setDiscarding] = useState(false);
  // Bumped on Cancel so fields drop drafts that were never staged.
  const [revision, setRevision] = useState(0);
  const nodeId = node?.uuid;

  useEffect(() => {
    setInvalid(new Set());
    setDiscarding(false);
  }, [nodeId]);

  const reportValidity = useCallback((key: string, valid: boolean) => {
    setInvalid((current) => {
      if (current.has(key) !== valid) return current;
      const next = new Set(current);
      if (valid) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const typeGroups = useMemo(() => {
    const groups = new Map<string, DrawerField[]>();
    for (const field of fields) {
      if (field.section !== "type") continue;
      const name = field.group ?? "";
      groups.set(name, [...(groups.get(name) ?? []), field]);
    }
    return [...groups];
  }, [fields]);

  if (!node) return null;

  const sectionOpen = (id: string) => !closedSections.has(id);
  const setSection = (id: string, open: boolean) =>
    setClosedSections((current) => {
      const next = new Set(current);
      if (open) next.delete(id);
      else next.add(id);
      return next;
    });
  const renderField = (field: DrawerField) => (
    // Keyed by node so drafts never carry over to the next one.
    <PropertyField key={`${node.uuid}-${revision}-${field.key}`} field={field} readOnly={readOnly} onChange={onFieldChange} onValidityChange={reportValidity} />
  );
  const cancel = () => {
    setRevision((current) => current + 1);
    onCancel();
  };
  const hasErrors =
    invalid.size > 0 ||
    fields.some((field) => field.error) ||
    relationships.some((group) => group.items.some((item) => item.fields?.some((field) => field.error)));
  const hasDraft = dirty || invalid.size > 0;
  const relatedCount = relationships.reduce((sum, group) => sum + group.items.length, 0);

  return (
    <aside className="drawer" style={{ width }} aria-label={`${node.hid || "New node"} ${node.name}`}>
      {onWidthChange && <ResizeHandle label="Resize drawer" edge="left" size={width} min={320} max={720} onResize={onWidthChange} />}
      <header className="drawer-header">
        <div className="drawer-title">
          <span className="ui-mono drawer-stereotype">{getNotation(node.label).stereotype}</span>
          <IconButton icon={X} label="Close" onClick={() => (hasDraft ? setDiscarding(true) : onClose())} />
        </div>
        <h2>{node.name}</h2>
        <div className="drawer-meta">
          <span className="ui-mono ui-selectable">{staged ? "not yet committed" : node.hid}</span>
          {dirty && <Badge tone="accent">Staged</Badge>}
          {props.readOnly && !outOfSoI && <Badge outline>Read-only</Badge>}
        </div>
        {!readOnly && (
          <div className="drawer-commands">
            <Button variant="primary" size="sm" disabled={!dirty || hasErrors || loading} busy={committing} onClick={onRequestCommit}>
              Commit
            </Button>
            <Button size="sm" disabled={!hasDraft || committing} onClick={cancel}>
              Cancel
            </Button>
          </div>
        )}
      </header>

      {outOfSoI && (
        <div className="ui-notice drawer-navigate">
          <span>
            Navigate to: <span className="ui-mono">{node.hid}</span> to edit
          </span>
          <CopyHidButton hid={node.hid} />
        </div>
      )}
      {error && (
        <div className="ui-notice ui-tone-error" role="alert">
          {error}
        </div>
      )}

      <div className="drawer-body" aria-busy={loading || undefined}>
        {SECTIONS.map((section) => {
          const members = fields.filter((field) => field.section === section.id);
          if (members.length === 0) return null;
          return (
            <Disclosure key={section.id} title={section.title} open={sectionOpen(section.id)} onToggle={(open) => setSection(section.id, open)}>
              {section.id === "type"
                ? typeGroups.map(([name, group]) => (
                    <div key={name} className="drawer-group" role={name ? "group" : undefined} aria-label={name || undefined}>
                      {name && <h3>{name}</h3>}
                      {group.map(renderField)}
                    </div>
                  ))
                : members.map(renderField)}
            </Disclosure>
          );
        })}

        <Disclosure title="Relationships" count={relatedCount} open={sectionOpen("relationships")} onToggle={(open) => setSection("relationships", open)}>
          {relationships.length === 0 && <EmptyState title="No relationships" />}
          {relationships.map((group) => (
            <section key={group.id} className="drawer-relationships" aria-label={group.type}>
              <div className="drawer-relationships-head">
                {group.direction === "outgoing" ? (
                  <ArrowRight size={12} strokeWidth={1.5} aria-label="Outgoing" />
                ) : (
                  <ArrowLeft size={12} strokeWidth={1.5} aria-label="Incoming" />
                )}
                <span className="ui-mono">{group.type}</span>
                <span className="ui-count">{group.items.length}</span>
                <span className="ui-spacer" />
                {!readOnly && group.canAdd && onAddRelated && (
                  <Button size="sm" variant="ghost" icon={Plus} onClick={() => onAddRelated(group)}>
                    Add
                  </Button>
                )}
                {!readOnly && group.canAssociate && onAssociate && (
                  <Button size="sm" variant="ghost" icon={Link} onClick={() => onAssociate(group)}>
                    Associate
                  </Button>
                )}
              </div>
              {group.items.length > 0 && (
                <ul>
                  {group.items.map((item) => (
                    <RelationshipRow
                      key={`${revision}-${item.relationship.id}`}
                      group={group}
                      item={item}
                      getNotation={getNotation}
                      readOnly={readOnly}
                      onRemove={onRemoveRelationship && (() => onRemoveRelationship(group, item))}
                      onOpenNode={onOpenNode}
                      onFieldChange={
                        onRelationshipFieldChange && ((key, value) => onRelationshipFieldChange(item.relationship.id, key, value))
                      }
                      onValidityChange={(key, valid) => reportValidity(`${item.relationship.id}/${key}`, valid)}
                    />
                  ))}
                </ul>
              )}
            </section>
          ))}
        </Disclosure>
      </div>

      <CommitConfirmModal
        open={confirming}
        preview={commitPreview}
        busy={committing}
        error={commitError}
        getNotation={getNotation}
        onConfirm={onConfirmCommit}
        onCancel={onDismissCommit}
      />
      <ConfirmDialog
        open={discarding}
        title="Discard staged changes?"
        confirmLabel="Discard"
        danger
        onConfirm={() => {
          setDiscarding(false);
          cancel();
          onClose();
        }}
        onCancel={() => setDiscarding(false)}
      />
    </aside>
  );
}
