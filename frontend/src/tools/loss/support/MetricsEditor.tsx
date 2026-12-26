import { Plus, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import { Button, IconButton, Input } from "@/components/ui/Primitives";

interface Row {
  name: string;
  value: string;
}
const parse = (value: string) => (value.trim() === "" ? NaN : Number(value));

/** Numeric key-value editor for `MetricsJSON`. Remount with a key when the node changes. */
export function MetricsEditor({
  value,
  names = [],
  disabled,
  onChange,
}: {
  value: Record<string, number>;
  /** Defined metric names offered for new rows. */
  names?: string[];
  disabled?: boolean;
  /** Receives serialized metrics, or null when empty. Not called while a row is invalid. */
  onChange: (metrics: string | null) => void;
}) {
  const list = useId();
  const [rows, setRows] = useState<Row[]>(() => Object.entries(value).map(([name, metric]) => ({ name, value: String(metric) })));
  const nameError = (row: Row, index: number) =>
    !row.name.trim() ? "Name required" : rows.some((other, at) => at < index && other.name.trim() === row.name.trim()) ? "Duplicate name" : null;
  const update = (next: Row[]) => {
    setRows(next);
    const keys = next.map((row) => row.name.trim());
    if (keys.some((key) => !key) || new Set(keys).size < keys.length || next.some((row) => !Number.isFinite(parse(row.value)))) return;
    onChange(next.length > 0 ? JSON.stringify(Object.fromEntries(next.map((row) => [row.name.trim(), parse(row.value)]))) : null);
  };
  const edit = (index: number, patch: Partial<Row>) => update(rows.map((row, at) => (at === index ? { ...row, ...patch } : row)));
  const unused = names.filter((name) => !rows.some((row) => row.name.trim() === name));
  return (
    <div className="sa-form">
      <datalist id={list}>
        {unused.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      {rows.length === 0 && <p className="ui-muted">None; LeafDefault applies</p>}
      {rows.map((row, index) => (
        <div key={index} className="sa-row" style={{ alignItems: "flex-start", flexWrap: "nowrap" }}>
          <Input
            aria-label={`Metric ${index + 1} name`}
            list={list}
            mono
            value={row.name}
            disabled={disabled}
            error={nameError(row, index)}
            onChange={(event) => edit(index, { name: event.target.value })}
          />
          <Input
            aria-label={`${row.name || `Metric ${index + 1}`} value`}
            inputMode="decimal"
            value={row.value}
            disabled={disabled}
            error={Number.isFinite(parse(row.value)) ? null : "Number required"}
            onChange={(event) => edit(index, { value: event.target.value })}
          />
          {!disabled && (
            <IconButton icon={Trash2} label={`Remove ${row.name || "metric"}`} onClick={() => update(rows.filter((_, at) => at !== index))} />
          )}
        </div>
      ))}
      {!disabled && (
        <div>
          <Button size="sm" variant="ghost" icon={Plus} onClick={() => setRows([...rows, { name: unused[0] ?? "", value: "" }])}>
            Add metric
          </Button>
        </div>
      )}
    </div>
  );
}
