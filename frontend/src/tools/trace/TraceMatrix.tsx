import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { CoreNode, TraceCell, TraceMatrixPayload } from "@/types/models";
import { cycleTraceCell, traceReadiness } from "@/domain/traceEngine";
import { Badge, Button, ContextMenu, cx, EmptyState } from "@/components/ui/Primitives";
import { HidLink } from "../assets/toolkit";
import { notationOf } from "../assets/toolkit/graph";
import { ENTITY_LABELS } from "./findings";
import "./trace.css";

export type RelType = TraceCell["relType"];
/** Uncommitted cell, keyed by `entity/state`. A null type clears the cell. */
export interface StagedCell {
  relType: RelType;
  traceNote: string | null;
}
export type StagedCells = Record<string, StagedCell>;

export const cellKey = (entity: string, state: string) => `${entity}/${state}`;

const cellRank = (cell: TraceCell) => (cell.status === "CURRENT" ? 1 : 0);

/** The one stored cell that represents each entity and State: CURRENT first, then the latest version. */
export function storedCells(cells: TraceCell[]): Map<string, TraceCell> {
  const best = new Map<string, TraceCell>();
  for (const cell of cells) {
    const key = cellKey(cell.entityHID, cell.stateHID);
    const old = best.get(key);
    if (!old || cellRank(cell) > cellRank(old) || (cellRank(cell) === cellRank(old) && (cell.traceVersion ?? 0) > (old.traceVersion ?? 0))) best.set(key, cell);
  }
  return best;
}

/** Type a cell currently asserts. SUPERSEDED and INVALIDATED cells assert nothing. */
export const assertedType = (cell: TraceCell | undefined): RelType => (cell?.status === "CURRENT" ? cell.relType : null);

const LETTER = { HOLDS: "H", TRANSPORTS: "T", USES: "U" } as const;
const KEYS: Record<string, RelType> = { h: "HOLDS", t: "TRANSPORTS", u: "USES", Delete: null, Backspace: null };
const READINESS = [
  ["ready", "Ready", "success"],
  ["partial", "Partial", "warning"],
  ["notTraced", "Not Traced", "neutral"],
] as const;
const PAGE = 300;

export interface TraceMatrixProps {
  matrix: TraceMatrixPayload;
  stored: Map<string, TraceCell>;
  staged: StagedCells;
  readOnly: boolean;
  compact: boolean;
  showReadiness: boolean;
  selected: string | null;
  focusEntity: string | null;
  focusState: string | null;
  onSelect: (key: string) => void;
  onSet: (key: string, type: RelType) => void;
  onOpenNode?: (hid: string) => void;
  onOpenState: (hid: string) => void;
}

type Menu = { x: number; y: number } & ({ cell: string } | { state: string });

export function TraceMatrix({
  matrix,
  stored,
  staged,
  readOnly,
  compact,
  showReadiness,
  selected,
  focusEntity,
  focusState,
  onSelect,
  onSet,
  onOpenNode,
  onOpenState,
}: TraceMatrixProps) {
  const { entities, states } = matrix;
  const table = useRef<HTMLTableElement>(null);
  const [limit, setLimit] = useState(PAGE);
  const [menu, setMenu] = useState<Menu | null>(null);

  const readiness = useMemo(() => {
    const cells = new Map<string, TraceCell[]>();
    for (const cell of matrix.cells) cells.set(cell.entityHID, [...(cells.get(cell.entityHID) ?? []), cell]);
    return new Map(
      entities.map((entity) => {
        const counts = traceReadiness({ entities: [entity], cells: cells.get(entity.hid) ?? [] });
        return [entity.hid, READINESS.find(([key]) => counts[key] > 0)!];
      }),
    );
  }, [matrix.cells, entities]);

  const typeAt = (key: string): RelType => (key in staged ? staged[key].relType : assertedType(stored.get(key)));
  const countBy = (keys: string[]) => keys.filter((key) => typeAt(key)).length;

  const visible = entities.slice(0, limit);
  if (states.length === 0 || entities.length === 0) return <EmptyState title={states.length === 0 ? "No states" : "No entities"} />;

  const focusCell = (row: number, column: number) =>
    table.current?.querySelector<HTMLElement>(`[data-row="${row}"][data-column="${column}"]`)?.focus();
  const onKeyDown = (event: KeyboardEvent, key: string, row: number, column: number) => {
    const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[event.key];
    const typed = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (step) focusCell(row + step[0], column + step[1]);
    else if ((event.key === "Enter" || event.key === " ") && !readOnly) onSet(key, cycleTraceCell(typeAt(key)));
    else if (typed in KEYS && !readOnly && !event.ctrlKey && !event.metaKey && !event.altKey) onSet(key, KEYS[typed]);
    else return;
    event.preventDefault();
  };

  const firstKey = cellKey(visible[0].hid, states[0].hid);
  const tabStop = selected && visible.some((entity) => selected.startsWith(`${entity.hid}/`)) ? selected : firstKey;
  const row = (entity: CoreNode, position: number) => {
    const [, label, tone] = readiness.get(entity.hid)!;
    return (
      <tr key={entity.hid} className={cx(entity.hid === focusEntity && "tk-matrix-focus")}>
        <th scope="row">
          <span className="tk-inline tk-nowrap">
            <HidLink hid={entity.hid} onOpen={onOpenNode} />
            {entity.name}
            <span className="trace-count">{countBy(states.map((state) => cellKey(entity.hid, state.hid))) || ""}</span>
          </span>
        </th>
        {states.map((state, column) => {
          const key = cellKey(entity.hid, state.hid);
          const cell = stored.get(key);
          const isStaged = key in staged;
          const type = isStaged ? staged[key].relType : (cell?.relType ?? null);
          const status = isStaged ? null : (cell?.status ?? null);
          const text = status === "INVALIDATED" ? "!" : status === "SUPERSEDED" ? "S" : type ? LETTER[type] : isStaged ? "–" : "";
          const description = [entity.name, state.name, type ?? "empty", isStaged ? "staged" : status?.toLowerCase()].filter(Boolean).join(", ");
          return (
            <td
              key={state.hid}
              className="trace-cell"
              data-type={type ?? undefined}
              data-status={status ?? undefined}
              data-staged={isStaged || undefined}
              data-editable={!readOnly || undefined}
              data-row={position}
              data-column={column}
              role="gridcell"
              aria-label={description}
              aria-selected={key === selected}
              title={description}
              tabIndex={key === tabStop ? 0 : -1}
              onFocus={() => onSelect(key)}
              onClick={() => !readOnly && onSet(key, cycleTraceCell(typeAt(key)))}
              onContextMenu={(event) => {
                event.preventDefault();
                onSelect(key);
                setMenu({ cell: key, x: event.clientX, y: event.clientY });
              }}
              onKeyDown={(event) => onKeyDown(event, key, position, column)}
            >
              {text}
            </td>
          );
        })}
        {showReadiness && (
          <td>
            <Badge tone={tone}>{label}</Badge>
          </td>
        )}
      </tr>
    );
  };

  let position = 0;
  return (
    <div className={cx("tk-matrix", compact && "trace-compact")}>
      <table ref={table} role="grid" aria-label="Trace matrix">
        <thead>
          <tr>
            <th scope="col">Entity</th>
            {states.map((state) => (
              <th
                key={state.hid}
                scope="col"
                className={cx(state.hid === focusState && "trace-focus-column")}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setMenu({ state: state.hid, x: event.clientX, y: event.clientY });
                }}
              >
                <span className="tk-matrix-head">
                  <HidLink hid={state.hid} onOpen={onOpenNode} />
                  <span>
                    {state.name}
                    <span className="trace-count">{countBy(entities.map((entity) => cellKey(entity.hid, state.hid))) || ""}</span>
                  </span>
                </span>
              </th>
            ))}
            {showReadiness && <th scope="col">Readiness</th>}
          </tr>
        </thead>
        {ENTITY_LABELS.map((label) => {
          const group = visible.filter((entity) => entity.label === label);
          if (group.length === 0) return null;
          return (
            <tbody key={label}>
              <tr className="trace-group">
                <th scope="rowgroup" colSpan={states.length + 1 + (showReadiness ? 1 : 0)}>
                  <span className="ui-mono">{notationOf(label).stereotype}</span> {notationOf(label).displayName}
                </th>
              </tr>
              {group.map((entity) => row(entity, position++))}
            </tbody>
          );
        })}
      </table>
      {entities.length > limit && (
        <div className="tk-more">
          <Button size="sm" variant="ghost" onClick={() => setLimit(limit + PAGE)}>
            Show {Math.min(PAGE, entities.length - limit)} more of {entities.length - limit}
          </Button>
        </div>
      )}
      <ContextMenu
        open={menu !== null}
        x={menu?.x ?? 0}
        y={menu?.y ?? 0}
        label="Cell"
        onClose={() => setMenu(null)}
        items={
          !menu
            ? []
            : "state" in menu
              ? [{ id: "context", label: "View in Context Tool", onSelect: () => onOpenState(menu.state) }]
              : [
                  ...(["HOLDS", "TRANSPORTS", "USES"] as const).map((type) => ({
                    id: type,
                    label: `${type} (${LETTER[type]})`,
                    disabled: readOnly,
                    onSelect: () => onSet(menu.cell, type),
                  })),
                  { id: "clear", label: "Clear", disabled: readOnly || !typeAt(menu.cell), onSelect: () => onSet(menu.cell, null) },
                ]
        }
      />
    </div>
  );
}
