import { Copy, Plus, X } from "lucide-react";
import { useDeferredValue, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { PropertyField } from "@/components/drawer/PropertyField";
import type { DrawerField, DrawerValue } from "@/components/drawer/drawerTypes";
import { Badge, Button, cx, IconButton, Input, Modal, Select } from "@/components/ui/Primitives";
import { NODE_SCHEMA, nodePropertyFields } from "@/domain/schema";
import { useWorkspaceStore } from "@/store/useWorkspaceStore";
import type { CoreNode, NodeLabel } from "@/types/models";
import {
  canRelate,
  chain,
  createNode,
  createRel,
  deleteRel,
  isOwnershipOfStaged,
  isStaged,
  linked,
  newTempId,
  updateNode,
  type ModelGraph,
} from "./draft";
import type { Staging, ToolHost } from "./session";
import "./toolkit.css";

export const nodeTitle = (node: CoreNode) => (isStaged(node.hid) ? `${node.name} (staged)` : `${node.hid} ${node.name}`);

export function copyText(text: string) {
  const { toast } = useWorkspaceStore.getState();
  navigator.clipboard.writeText(text).then(
    () => toast(`Copied ${text}`),
    () => toast("Copy failed", "error"),
  );
}

export function Section({ title, count, actions, children }: { title: string; count?: number; actions?: ReactNode; children?: ReactNode }) {
  return (
    <section className="nv-section" aria-label={title}>
      <header>
        <h3>{title}</h3>
        {count !== undefined && <span className="ui-count">{count}</span>}
        <span className="ui-spacer" />
        {actions}
      </header>
      {children}
    </section>
  );
}

/** Identity block. Nodes outside the SoI are shown, never edited (§6.3.5.8). */
export function NodeHeader({ node, soiHID, host }: { node: CoreNode; soiHID: string; host: ToolHost }) {
  const staged = isStaged(node.hid);
  const external = !staged && node.soiHID !== soiHID && node.hid !== soiHID;
  return (
    <header className="nv-node">
      <span className="ui-mono nv-stereotype">{NODE_SCHEMA[node.label].stereotype || NODE_SCHEMA[node.label].displayName}</span>
      <h2>{node.name}</h2>
      {staged ? (
        <Badge outline>not yet committed</Badge>
      ) : (
        <div className="nv-row">
          <span className="ui-mono ui-selectable">{node.hid}</span>
          <IconButton icon={Copy} label="Copy HID" onClick={() => copyText(node.hid)} />
          <span className="ui-spacer" />
          <Button size="sm" onClick={() => host.openNode(node.hid)}>
            Open
          </Button>
        </div>
      )}
      {external && (
        <div className="nv-row ui-muted">
          <span>Navigate to: {node.hid} to edit</span>
          <Button size="sm" variant="ghost" onClick={() => host.openTool("navigator", node.hid)}>
            Navigator
          </Button>
        </div>
      )}
    </header>
  );
}

const MULTILINE = new Set([
  "RStatement",
  "VStatement",
  "UCStatement",
  "Precondition",
  "Postcondition",
  "NormalFlow",
  "AlternateFlows",
  "ExceptionFlows",
  "Rationale",
  "Connection_Description",
  "PayloadDescription",
  "Procedure",
  "GuardCondition",
  "ResidualRiskNote",
]);

export function FieldList({
  fields,
  staging,
  onChange,
}: {
  fields: DrawerField[];
  staging: Staging;
  onChange: (key: string, value: DrawerValue) => void;
}) {
  return (
    <div className="nv-fields">
      {fields.map((field) => (
        <PropertyField
          key={field.key}
          field={field.kind === "text" && MULTILINE.has(field.key) ? { ...field, kind: "multiline" } : field}
          readOnly={!staging.canEdit}
          onChange={onChange}
          onValidityChange={staging.onValidity}
        />
      ))}
    </div>
  );
}

/** Schema-driven fields for one node; every edit is staged. */
export function PropertyEditor({
  node,
  graph,
  staging,
  soiHID,
  keys,
}: {
  node: CoreNode;
  graph: ModelGraph;
  staging: Staging;
  /** Omit to allow edits in any SoI, as the project-wide Connection Tool does. */
  soiHID?: string;
  keys: readonly string[];
}) {
  const base = graph.base.get(node.hid);
  const external = soiHID !== undefined && node.soiHID !== soiHID && !isStaged(node.hid);
  const fields = useMemo(() => {
    const byKey = new Map(
      nodePropertyFields(node, { readOnly: external }).map((field) => {
        const min = "min" in field && typeof field.min === "number" ? field.min : null;
        const low = min !== null && typeof field.value === "number" && field.value < min;
        const staged = Boolean(base) && (base?.properties[field.key] ?? "") !== (node.properties[field.key] ?? "");
        return [field.key, { ...field, staged, error: low ? `Minimum ${min}` : null } satisfies DrawerField];
      }),
    );
    return keys.flatMap((key) => byKey.get(key) ?? []);
  }, [node, base, external, keys]);
  return (
    <FieldList
      key={node.hid}
      fields={fields}
      staging={staging}
      onChange={(key, value) => staging.stage(updateNode(node.hid, { [key]: value }, base))}
    />
  );
}

export function NodeSelect({
  label,
  nodes,
  value,
  onChange,
  placeholder = "Select",
  disabled,
}: {
  label?: string;
  nodes: CoreNode[];
  value: string;
  onChange: (hid: string) => void;
  placeholder?: string;
  disabled?: boolean;
}) {
  return (
    <Select
      label={label}
      aria-label={label ?? placeholder}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
      options={[{ value: "", label: placeholder }, ...nodes.map((node) => ({ value: node.hid, label: nodeTitle(node) }))]}
    />
  );
}

/** One entry in a relationship or search list. */
export function NodeRow({
  node,
  selected,
  detail,
  onSelect,
  onRemove,
}: {
  node: CoreNode;
  selected?: boolean;
  detail?: ReactNode;
  onSelect?: () => void;
  onRemove?: () => void;
}) {
  return (
    <li className={cx("nv-item", selected && "nv-item-selected")}>
      <button type="button" onClick={onSelect} disabled={!onSelect} aria-current={selected || undefined}>
        <span className="ui-mono nv-hid">{isStaged(node.hid) ? "staged" : node.hid}</span>
        <span className="nv-name">{node.name}</span>
        {detail}
      </button>
      {onRemove && <IconButton icon={X} label={`Remove ${nodeTitle(node)}`} onClick={onRemove} />}
    </li>
  );
}

export interface RelationSectionProps {
  title: string;
  subject: CoreNode;
  type: string;
  /** Label at the far end. */
  label: NodeLabel;
  direction?: "out" | "in";
  graph: ModelGraph;
  staging: Staging;
  onSelect?: (hid: string) => void;
  /** Narrows the associable nodes beyond the relationship schema. */
  allow?: (candidate: CoreNode) => boolean;
  /** Offers inline creation. `owner` supplies the containment parent when this relationship is not one. */
  create?: { owner?: { hid: string; type: string } | null } | false;
  relProperties?: Record<string, unknown>;
  /** Runs instead of plain removal. */
  onRemove?: (node: CoreNode, relId: string) => void;
}

/** Linked nodes with Associate, New and Remove, all staged. */
export function RelationSection({
  title,
  subject,
  type,
  label,
  direction = "out",
  graph,
  staging,
  onSelect,
  allow,
  create = false,
  relProperties,
  onRemove,
}: RelationSectionProps) {
  const [name, setName] = useState<string | null>(null);
  const items = linked(graph, subject.hid, type, direction).filter(({ node }) => node.label === label);
  const present = new Set(items.map(({ node }) => node.hid));
  const candidates = staging.canEdit
    ? graph.nodes.filter(
        (node) =>
          node.label === label &&
          !present.has(node.hid) &&
          (direction === "out" ? canRelate(type, subject, node) : canRelate(type, node, subject)) &&
          (!allow || allow(node)),
      )
    : [];
  const rel = (hid: string) => ({
    type,
    sourceId: direction === "out" ? subject.hid : hid,
    targetId: direction === "out" ? hid : subject.hid,
    properties: relProperties,
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name?.trim() || !create) return;
    const tempId = newTempId();
    const properties = { Name: name.trim() };
    const staged = create.owner
      ? staging.stage(
          chain(
            createNode({ tempId, label, parentId: create.owner.hid, parentRelType: create.owner.type, properties }),
            createRel(rel(tempId)),
          ),
        )
      : staging.stage(createNode({ tempId, label, parentId: subject.hid, parentRelType: type, properties }));
    if (staged) setName(null);
  };
  const creatable = create && create.owner !== null && staging.canEdit;
  return (
    <Section
      title={title}
      count={items.length}
      actions={creatable && name === null && <IconButton icon={Plus} label={`New ${NODE_SCHEMA[label].displayName}`} onClick={() => setName("")} />}
    >
      {name !== null && (
        <form className="nv-row" onSubmit={submit}>
          <Input aria-label="Name" placeholder="Name" value={name} autoFocus onChange={(event) => setName(event.target.value)} />
          <Button size="sm" type="submit" disabled={!name.trim()}>
            Stage
          </Button>
          <IconButton icon={X} label="Cancel" onClick={() => setName(null)} />
        </form>
      )}
      <ul className="nv-list">
        {items.map(({ rel: link, node }) => (
          <NodeRow
            key={link.id}
            node={node}
            onSelect={onSelect && (() => onSelect(node.hid))}
            onRemove={
              staging.canEdit && !isOwnershipOfStaged(link)
                ? () => (onRemove ? onRemove(node, link.id) : staging.stage(deleteRel(link.id)))
                : undefined
            }
          />
        ))}
      </ul>
      {candidates.length > 0 && (
        <NodeSelect placeholder="Associate" nodes={candidates} value="" onChange={(hid) => hid && staging.stage(createRel(rel(hid)))} />
      )}
    </Section>
  );
}

/** Left pane: filter box over a node list. */
export function ListPane({ title, actions, filter, children }: { title: string; actions?: ReactNode; filter?: ReactNode; children: ReactNode }) {
  return (
    <aside className="nv-pane" aria-label={title}>
      <header className="nv-pane-head">
        <h2>{title}</h2>
        <span className="ui-spacer" />
        {actions}
      </header>
      {filter && <div className="nv-pane-filter">{filter}</div>}
      <div className="nv-pane-body">{children}</div>
    </aside>
  );
}

/** Case-insensitive match over the text each item exposes. */
export function useFilter<T>(items: T[], textOf: (item: T) => string) {
  const [query, setQuery] = useState("");
  const needle = useDeferredValue(query).trim().toLowerCase();
  const matches = needle ? items.filter((item) => textOf(item).toLowerCase().includes(needle)) : items;
  const input = (
    <Input type="search" aria-label="Filter" placeholder="Filter" value={query} onChange={(event) => setQuery(event.target.value)} />
  );
  return { matches, input };
}

export function StageDialog({
  title,
  open,
  disabled,
  onClose,
  onStage,
  children,
}: {
  title: string;
  open: boolean;
  disabled?: boolean;
  onClose: () => void;
  /** Return false to keep the dialog open. */
  onStage: () => boolean;
  children: ReactNode;
}) {
  const submit = () => {
    if (!disabled && onStage()) onClose();
  };
  return (
    <Modal
      open={open}
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={disabled} onClick={submit}>
            Stage
          </Button>
        </>
      }
    >
      <form
        className="nv-form"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {children}
      </form>
    </Modal>
  );
}

export interface LegendItem {
  label: string;
  color: string;
  /** Line sample instead of a box. */
  line?: "solid" | "dashed";
  width?: number;
}

export function Legend({ items }: { items: LegendItem[] }) {
  if (!items.length) return null;
  return (
    <ul className="nv-legend" aria-label="Legend">
      {items.map(({ label, color, line, width = 1.5 }) => (
        <li key={label}>
          <svg width={20} height={12} aria-hidden="true">
            {line ? (
              <path d="M0 6H20" style={{ stroke: color, strokeWidth: width, strokeDasharray: line === "dashed" ? "4 3" : undefined }} />
            ) : (
              <rect x={3} y={1} width={14} height={10} rx={3} style={{ fill: "var(--diagram-box)", stroke: color, strokeWidth: 1.5 }} />
            )}
          </svg>
          <span className="ui-mono">{label}</span>
        </li>
      ))}
    </ul>
  );
}

export const labelLegend = (nodes: CoreNode[]): LegendItem[] =>
  [...new Set(nodes.map((node) => node.label))].map((label) => ({
    label: NODE_SCHEMA[label].stereotype || NODE_SCHEMA[label].displayName,
    color: `var(--${NODE_SCHEMA[label].accentToken})`,
  }));

export function StatusList({ blockers, warnings = [] }: { blockers: string[]; warnings?: string[] }) {
  if (!blockers.length && !warnings.length) return null;
  return (
    <>
      {blockers.map((text) => (
        <Badge key={text} tone="error">
          {text}
        </Badge>
      ))}
      {warnings.map((text) => (
        <Badge key={text} tone="warning">
          {text}
        </Badge>
      ))}
    </>
  );
}
