import { useEffect, useId, useRef, useState } from "react";
import { cx } from "../ui/Primitives";
import type { DrawerField, DrawerValue } from "./drawerTypes";

export interface PropertyFieldProps {
  field: DrawerField;
  readOnly?: boolean;
  onChange: (key: string, value: DrawerValue) => void;
  /** Reports text that cannot be staged, such as letters in an integer. */
  onValidityChange?: (key: string, valid: boolean) => void;
}

const isEmpty = (value: unknown) => value === null || value === undefined || value === "";

function displayValue(field: DrawerField): string {
  const { value, kind } = field;
  if (isEmpty(value)) return "Null";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (kind === "datetime") {
    const date = new Date(String(value));
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
  }
  if (kind === "json") {
    try {
      return JSON.stringify(typeof value === "string" ? JSON.parse(value) : value, null, 2);
    } catch {
      return String(value);
    }
  }
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

const toText = (value: unknown) => (isEmpty(value) ? "" : typeof value === "object" ? JSON.stringify(value, null, 2) : String(value));

function parse(kind: DrawerField["kind"], text: string): { value: DrawerValue } | { error: string } {
  if (text.trim() === "") return { value: null };
  if (kind === "integer" || kind === "number") {
    const parsed = Number(text);
    if (!Number.isFinite(parsed)) return { error: "Not a number" };
    if (kind === "integer" && !Number.isInteger(parsed)) return { error: "Not an integer" };
    return { value: parsed };
  }
  if (kind === "json") {
    try {
      JSON.parse(text);
    } catch {
      return { error: "Invalid JSON" };
    }
  }
  return { value: text };
}

/** Text-like editor that keeps an unparseable draft instead of staging it. */
function DraftInput({ field, id, noteId, onChange, onValidityChange }: PropertyFieldProps & { id: string; noteId?: string }) {
  const external = toText(field.value);
  const [draft, setDraft] = useState(external);
  const [error, setError] = useState<string | null>(null);
  const emitted = useRef(external);

  // Adopt outside changes (revert, new node) without disturbing typing.
  useEffect(() => {
    if (external === emitted.current) return;
    emitted.current = external;
    setDraft(external);
    setError(null);
    onValidityChange?.(field.key, true);
  }, [external, field.key, onValidityChange]);

  // A discarded draft must not keep blocking Commit.
  const release = useRef(() => {});
  useEffect(() => {
    release.current = () => onValidityChange?.(field.key, true);
  });
  useEffect(() => () => release.current(), []);

  const update = (text: string) => {
    setDraft(text);
    const result = parse(field.kind, text);
    if ("error" in result) {
      setError(result.error);
      onValidityChange?.(field.key, false);
      return;
    }
    setError(null);
    onValidityChange?.(field.key, true);
    emitted.current = toText(result.value);
    onChange(field.key, result.value);
  };

  const shared = {
    id,
    value: draft,
    placeholder: "Null",
    "aria-invalid": error || field.error ? true : undefined,
    "aria-describedby": error ? `${id}-draft` : noteId,
  };
  return (
    <>
      {field.kind === "multiline" || field.kind === "json" ? (
        <textarea
          {...shared}
          rows={field.kind === "json" ? 6 : 3}
          spellCheck={field.kind !== "json"}
          className={cx("ui-input", "ui-textarea", field.kind === "json" && "ui-mono")}
          onChange={(event) => update(event.target.value)}
        />
      ) : (
        <input
          {...shared}
          type="text"
          inputMode={field.kind === "integer" ? "numeric" : field.kind === "number" ? "decimal" : undefined}
          className="ui-input"
          onChange={(event) => update(event.target.value)}
        />
      )}
      {error && (
        <span className="ui-field-error" id={`${id}-draft`} role="alert">
          {error}
        </span>
      )}
    </>
  );
}

export function PropertyField({ field, readOnly, onChange, onValidityChange }: PropertyFieldProps) {
  const id = useId();
  const editable = field.editable && !readOnly;
  const noteId = field.error ? `${id}-note` : undefined;
  const isCode = field.kind === "json" || field.key === "HID" || field.key === "uuid";

  let control;
  if (!editable) {
    const Tag = field.kind === "json" && !isEmpty(field.value) ? "pre" : "div";
    control = (
      <Tag id={id} className={cx("drawer-value", "ui-selectable", isEmpty(field.value) && "drawer-null", isCode && !isEmpty(field.value) && "ui-mono")}>
        {displayValue(field)}
      </Tag>
    );
  } else if (field.kind === "boolean") {
    control = (
      <input
        id={id}
        type="checkbox"
        className="ui-check"
        checked={field.value === true}
        aria-describedby={noteId}
        onChange={(event) => onChange(field.key, event.target.checked)}
      />
    );
  } else if (field.kind === "enum") {
    const current = isEmpty(field.value) ? "" : String(field.value);
    const options = field.options ?? [];
    control = (
      <select
        id={id}
        className="ui-input ui-select"
        value={current}
        aria-describedby={noteId}
        onChange={(event) => onChange(field.key, event.target.value || null)}
      >
        <option value="">Null</option>
        {/* A stored value outside the option list must stay visible. */}
        {current && !options.includes(current) && <option value={current}>{current}</option>}
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    );
  } else {
    control = <DraftInput field={field} id={id} noteId={noteId} onChange={onChange} onValidityChange={onValidityChange} />;
  }

  const LabelTag = editable ? "label" : "span";
  return (
    <div className={cx("drawer-field", field.kind === "boolean" && "drawer-field-inline", field.staged && "drawer-field-staged")}>
      <LabelTag className="ui-label" {...(editable ? { htmlFor: id } : {})}>
        {field.label}
      </LabelTag>
      <div className="drawer-control">
        {control}
        {field.error && (
          <span className="ui-field-error" id={noteId} role="alert">
            {field.error}
          </span>
        )}
      </div>
    </div>
  );
}
