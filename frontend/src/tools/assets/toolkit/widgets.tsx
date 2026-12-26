import { ChevronDown, ChevronUp } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from "react";
import type { AttackTreeStatus, CoreNode, NodeLabel } from "@/types/models";
import { nodePropertyFields } from "@/domain/schema";
import { createLayoutRunner, type LayoutDirection } from "@/domain/elkLayout";
import {
  measureDiagramNode,
  SysMLDiagramCanvas,
  type DiagramEdge,
  type DiagramNode,
  type DiagramTarget,
  type Point,
  type SysMLNodeSpec,
} from "@/components/sysml";
import { Badge, Button, Checkbox, cx, EmptyState, Input, Modal, Select, Textarea, type StatusTone } from "@/components/ui/Primitives";
import { draftNode, editDelta, type PropertyDelta } from "./delta";
import { errorText } from "./graph";
import "./toolkit.css";

/* ------------------------------------------------------------------ table */

export interface Column<T> {
  id: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** Makes the column sortable. */
  sort?: (row: T) => string | number;
  numeric?: boolean;
}

export interface DataTableProps<T> {
  label: string;
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  selectedKey?: string | null;
  onSelect?: (row: T) => void;
  onOpen?: (row: T) => void;
  /** Content of the expanded row, if any. */
  detail?: (row: T) => ReactNode;
  rowClass?: (row: T) => string | undefined;
  /** Controlled sort, when the Backend orders the rows. */
  sort?: SortState;
  onSortChange?: (sort: SortState) => void;
  empty: string;
}
export interface SortState {
  column: string;
  descending: boolean;
}

const PAGE = 200;

/** Focuses the neighbouring row on ArrowUp and ArrowDown. */
function moveRowFocus(event: KeyboardEvent<HTMLTableRowElement>) {
  const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
  if (!step) return;
  const rows = [...(event.currentTarget.parentElement?.querySelectorAll<HTMLElement>(":scope > tr[tabindex]") ?? [])];
  const next = rows[rows.indexOf(event.currentTarget) + step];
  if (!next) return;
  event.preventDefault();
  next.focus();
}

export function DataTable<T>({
  label,
  columns,
  rows,
  rowKey,
  selectedKey,
  onSelect,
  onOpen,
  detail,
  rowClass,
  sort: controlledSort,
  onSortChange,
  empty,
}: DataTableProps<T>) {
  const [ownSort, setOwnSort] = useState<SortState | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const sort = controlledSort ?? ownSort;
  const sorted = useMemo(() => {
    const key = !controlledSort && ownSort ? columns.find((column) => column.id === ownSort.column)?.sort : undefined;
    if (!key || !ownSort) return rows;
    const direction = ownSort.descending ? -1 : 1;
    return rows
      .map((row) => ({ row, value: key(row) }))
      .sort((a, b) =>
        typeof a.value === "number" && typeof b.value === "number"
          ? (a.value - b.value) * direction
          : String(a.value).localeCompare(String(b.value), undefined, { numeric: true }) * direction,
      )
      .map(({ row }) => row);
  }, [rows, columns, controlledSort, ownSort]);

  if (rows.length === 0) return <EmptyState title={empty} />;
  const toggleSort = (id: string) => {
    const next = { column: id, descending: sort?.column === id && !sort.descending };
    if (onSortChange) onSortChange(next);
    else setOwnSort(next);
  };
  return (
    <div className="ui-table-wrap">
      <table className="ui-table" aria-label={label}>
        <thead>
          <tr>
            {columns.map((column) => {
              const active = sort?.column === column.id;
              const Icon = sort?.descending ? ChevronDown : ChevronUp;
              return (
                <th
                  key={column.id}
                  scope="col"
                  className={column.numeric ? "ui-numeric" : undefined}
                  aria-sort={active ? (sort?.descending ? "descending" : "ascending") : undefined}
                >
                  {column.sort ? (
                    <button type="button" className="tk-sort" onClick={() => toggleSort(column.id)}>
                      {column.header}
                      {active && <Icon size={12} strokeWidth={1.5} aria-hidden="true" />}
                    </button>
                  ) : (
                    column.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.slice(0, limit).map((row) => {
            const key = rowKey(row);
            const expanded = detail?.(row);
            return (
              <RowGroup key={key} expanded={expanded} span={columns.length}>
                <tr
                  className={cx(onSelect && "tk-row", rowClass?.(row))}
                  aria-selected={onSelect ? key === selectedKey : undefined}
                  tabIndex={onSelect ? 0 : undefined}
                  onClick={() => onSelect?.(row)}
                  onDoubleClick={() => onOpen?.(row)}
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget) return;
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onSelect?.(row);
                    } else moveRowFocus(event);
                  }}
                >
                  {columns.map((column) => (
                    <td key={column.id} className={column.numeric ? "ui-numeric" : undefined}>
                      {column.cell(row)}
                    </td>
                  ))}
                </tr>
              </RowGroup>
            );
          })}
        </tbody>
      </table>
      {sorted.length > limit && (
        <div className="tk-more">
          <Button size="sm" variant="ghost" onClick={() => setLimit(limit + PAGE)}>
            Show {Math.min(PAGE, sorted.length - limit)} more of {sorted.length - limit}
          </Button>
        </div>
      )}
    </div>
  );
}

function RowGroup({ children, expanded, span }: { children: ReactNode; expanded: ReactNode; span: number }) {
  return (
    <>
      {children}
      {expanded && (
        <tr className="tk-expanded">
          <td colSpan={span}>{expanded}</td>
        </tr>
      )}
    </>
  );
}

/* ------------------------------------------------------------ small parts */

export function HidLink({ hid, onOpen }: { hid: string; onOpen?: (hid: string) => void }) {
  if (!onOpen) return <span className="ui-mono">{hid}</span>;
  return (
    <button
      type="button"
      className="tk-hid ui-mono"
      title={`Open ${hid}`}
      onClick={(event) => {
        event.stopPropagation();
        onOpen(hid);
      }}
    >
      {hid}
    </button>
  );
}

export function Section({ title, count, actions, children }: { title: string; count?: number; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="tk-section" aria-label={title}>
      <header className="tk-section-head">
        <h2>{title}</h2>
        {count !== undefined && <span className="ui-count">{count}</span>}
        <span className="ui-spacer" />
        {actions}
      </header>
      {children}
    </section>
  );
}

export function SearchField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <div className="tk-search">
      <Input type="search" aria-label={label} placeholder={label} value={value} onChange={(event) => onChange(event.target.value)} />
    </div>
  );
}

/** Checkbox for table cells: the label is announced but not drawn. */
export function CellCheckbox({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="ui-checkbox" onClick={(event) => event.stopPropagation()}>
      <input type="checkbox" aria-label={label} title={label} checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}

/** Case-insensitive match over the given text parts. */
export function matches(query: string, ...parts: Array<string | null | undefined>): boolean {
  const needle = query.trim().toLowerCase();
  return !needle || parts.some((part) => part?.toLowerCase().includes(needle));
}

const TREE_TONE: Record<AttackTreeStatus, StatusTone> = {
  NOT_BUILT: "neutral",
  AUTO_GENERATED: "info",
  ANALYST_REFINED: "success",
  BASELINED: "warning",
  EXPORTED: "accent",
  INVALIDATED: "error",
};

export function AttackTreeBadge({ loss }: { loss: CoreNode }) {
  const status = String(loss.properties.AttackTreeStatus ?? "NOT_BUILT") as AttackTreeStatus;
  return (
    <Badge mono tone={TREE_TONE[status] ?? "neutral"}>
      {status}
    </Badge>
  );
}

export function Loading({ error }: { error?: unknown }) {
  return error ? (
    <div className="tool-error" role="alert">
      {errorText(error)}
    </div>
  ) : (
    <EmptyState title="Loading" />
  );
}

/* ---------------------------------------------------------- property form */

export interface IntegerInputProps {
  label: string;
  value: unknown;
  min?: number;
  disabled?: boolean;
  /** For table cells: the label is announced but not drawn. */
  compact?: boolean;
  onChange: (value: number | null) => void;
}

export function IntegerInput({ label, value, min, disabled, compact, onChange }: IntegerInputProps) {
  const external = value === null || value === undefined ? "" : String(value);
  const [text, setText] = useState(external);
  const emitted = useRef(external);
  useEffect(() => {
    if (external === emitted.current) return;
    emitted.current = external;
    setText(external);
  }, [external]);
  const parsed = text.trim() === "" ? null : Number(text);
  const valid = parsed === null || (Number.isInteger(parsed) && (min === undefined || parsed >= min));
  return (
    <Input
      {...(compact ? { "aria-label": label, className: "tk-cell-input" } : { label })}
      inputMode="numeric"
      value={text}
      placeholder="Null"
      disabled={disabled}
      error={valid ? null : min === 0 ? "Not a non-negative integer" : "Not an integer"}
      // Text that cannot be staged falls back to the staged value.
      onBlur={() => !valid && setText(external)}
      onChange={(event) => {
        const next = event.target.value;
        setText(next);
        const result = next.trim() === "" ? null : Number(next);
        if (result !== null && (!Number.isInteger(result) || (min !== undefined && result < min))) return;
        emitted.current = result === null ? "" : String(result);
        onChange(result);
      }}
    />
  );
}

export interface PropertyFormProps {
  node: CoreNode;
  delta: PropertyDelta;
  readOnly?: boolean;
  /** Property groups to show, in schema order. */
  groups: string[];
  exclude?: string[];
  onChange: (key: string, value: unknown) => void;
}

const LONG_TEXT = /Description|Statement|Guidance|Info$|^Context$|Rationale|Note$/;

/** Schema-driven property editor. Which fields are editable is decided by the domain schema. */
export function PropertyForm({ node, delta, readOnly, groups, exclude = [], onChange }: PropertyFormProps) {
  const fields = nodePropertyFields(node, { readOnly }, delta).filter((field) => groups.includes(field.group) && !exclude.includes(field.key));
  return (
    <>
      {groups.map((group) => {
        const members = fields.filter((field) => field.group === group);
        if (members.length === 0) return null;
        return (
          <fieldset key={group} className="tk-fieldset">
            <legend>{group}</legend>
            <div
              className={cx(
                "tk-form",
                members.every((field) => field.kind === "boolean") && "tk-form-flags",
                // Flag, level and description of each criticality share a row.
                group === "Criticality" && "tk-form-criticality",
              )}
            >
              {members.map((field) => {
                const disabled = !field.editable;
                if (field.kind === "boolean")
                  return (
                    <Checkbox
                      key={field.key}
                      label={field.label}
                      checked={field.value === true}
                      disabled={disabled}
                      onChange={(checked) => onChange(field.key, checked)}
                    />
                  );
                if (field.kind === "integer")
                  return (
                    <IntegerInput
                      key={`${node.hid}/${field.key}`}
                      label={field.label}
                      value={field.value}
                      min={field.min}
                      disabled={disabled}
                      onChange={(value) => onChange(field.key, value)}
                    />
                  );
                if (field.kind === "enum")
                  return (
                    <Select
                      key={field.key}
                      label={field.label}
                      value={String(field.value ?? "")}
                      disabled={disabled}
                      options={[{ value: "", label: "Null" }, ...(field.options ?? []).map((value) => ({ value, label: value }))]}
                      onChange={(event) => onChange(field.key, event.target.value || null)}
                    />
                  );
                const shared = {
                  label: field.label,
                  value: String(field.value ?? ""),
                  placeholder: "Null",
                  disabled,
                };
                return LONG_TEXT.test(field.key) ? (
                  <Textarea key={field.key} rows={group === "Criticality" ? 1 : 2} {...shared} onChange={(event) => onChange(field.key, event.target.value || null)} />
                ) : (
                  <Input
                    key={field.key}
                    {...shared}
                    error={field.key === "Name" && !shared.value.trim() ? "Required" : null}
                    // Name is mandatory, so it stays an empty string rather than Null.
                    onChange={(event) => onChange(field.key, event.target.value || (field.key === "Name" ? "" : null))}
                  />
                );
              })}
            </div>
          </fieldset>
        );
      })}
    </>
  );
}

export interface CreateNodeDialogProps {
  label: NodeLabel;
  title: string;
  groups?: string[];
  exclude?: string[];
  initial?: PropertyDelta;
  submitLabel?: string;
  /** Fields that depend on the graph, shown under Name. */
  children?: (values: PropertyDelta, change: (values: PropertyDelta) => void) => ReactNode;
  /** Further conditions on the values beyond a name. */
  ready?: (values: PropertyDelta) => boolean;
  onClose: () => void;
  onSubmit: (values: PropertyDelta) => void;
}

/** Collects the properties of a new node. HID and uuid are assigned by the Backend. */
export function CreateNodeDialog({
  label,
  title,
  groups = [],
  exclude,
  initial = {},
  submitLabel = "Continue",
  children,
  ready = () => true,
  onClose,
  onSubmit,
}: CreateNodeDialogProps) {
  const [node] = useState(() => draftNode(label));
  const [values, setValues] = useState<PropertyDelta>(initial);
  const change = (next: PropertyDelta) =>
    setValues((current) => Object.entries(next).reduce((sum, [key, value]) => editDelta(node, sum, key, value), current));
  const name = String(values.Name ?? "");
  const valid = Boolean(name.trim()) && ready(values);
  return (
    <Modal
      open
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!valid} onClick={() => onSubmit(values)}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <form
        className="tk-stack"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid) onSubmit(values);
        }}
      >
        <Input label="Name" value={name} data-autofocus onChange={(event) => change({ Name: event.target.value })} />
        {children?.(values, change)}
        <PropertyForm node={node} delta={values} groups={groups} exclude={exclude} onChange={(key, value) => change({ [key]: value })} />
      </form>
    </Modal>
  );
}

/* ---------------------------------------------------------------- diagram */

export interface SceneNode {
  id: string;
  spec: SysMLNodeSpec;
}

export interface ModelDiagramProps {
  label: string;
  nodes: SceneNode[];
  edges: DiagramEdge[];
  direction?: LayoutDirection;
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  onOpen?: (id: string) => void;
  empty?: string;
  svgRef?: Ref<SVGSVGElement>;
}

interface Placement {
  scene: string;
  positions: Record<string, Point>;
  routes: Map<string, Point[]>;
}

/** SysML v2 / KerML 1.0 canvas arranged by the bundled ELK engine. */
export function ModelDiagram({ label, nodes, edges, direction = "DOWN", selectedId, onSelect, onOpen, empty = "Nothing to show", svgRef }: ModelDiagramProps) {
  const [placement, setPlacement] = useState<Placement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const runner = useRef<ReturnType<typeof createLayoutRunner> | null>(null);
  const known = useMemo(() => new Set(nodes.map((node) => node.id)), [nodes]);
  const visibleEdges = useMemo(() => edges.filter((edge) => known.has(edge.sourceId) && known.has(edge.targetId)), [edges, known]);

  useEffect(() => {
    const own = createLayoutRunner();
    runner.current = own;
    return () => {
      own.dispose();
      runner.current = null;
    };
  }, []);

  useEffect(() => {
    if (nodes.length === 0) return;
    let live = true;
    const boxes = nodes.map(({ id, spec }) => {
      const { width, height } = measureDiagramNode({ kind: "sysml", spec });
      return { id, width, height };
    });
    // Self-loops carry no layout information; the canvas routes them itself.
    const links = visibleEdges.filter((edge) => edge.sourceId !== edge.targetId);
    runner.current?.run(boxes, links, direction).then(
      (result) => {
        if (!live || !result) return;
        setError(null);
        setPlacement({
          scene: [...boxes.map((box) => box.id), ...links.map((edge) => edge.id)].join("|"),
          positions: result.positions,
          routes: new Map(
            (result.edges ?? []).flatMap((edge) => {
              const section = edge.sections?.[0];
              return section ? [[edge.id, [section.startPoint, ...(section.bendPoints ?? []), section.endPoint]] as const] : [];
            }),
          ),
        });
      },
      (reason) => live && setError(errorText(reason)),
    );
    return () => {
      live = false;
    };
  }, [nodes, visibleEdges, direction]);

  const scene = useMemo(() => {
    const placed: DiagramNode[] = nodes.flatMap(({ id, spec }) => {
      const at = placement?.positions[id];
      return at ? [{ id, kind: "sysml" as const, spec, x: at.x, y: at.y }] : [];
    });
    return { nodes: placed, edges: visibleEdges.map((edge) => ({ ...edge, points: placement?.routes.get(edge.id) })) };
  }, [nodes, visibleEdges, placement]);

  const select = (target: DiagramTarget) => onSelect?.(target.type === "node" ? target.id : null);
  return (
    <>
      {error && (
        <div className="tool-error" role="alert">
          {error}
        </div>
      )}
      <SysMLDiagramCanvas
        label={label}
        nodes={scene.nodes}
        edges={scene.edges}
        sceneKey={placement?.scene}
        selectedId={selectedId}
        onSelect={select}
        onNodeOpen={onOpen}
        svgRef={svgRef}
        empty={<EmptyState title={nodes.length > 0 ? "Arranging" : empty} />}
      />
    </>
  );
}
