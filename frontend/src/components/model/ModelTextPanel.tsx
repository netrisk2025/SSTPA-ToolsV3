import { Copy, Download, PanelRightClose } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type { ModelDiagnostic, ModelLanguage, ModelValidateResponse } from "@/types/models";
import { Badge, Button, EmptyState, IconButton, Modal, ResizeHandle, SegmentedControl } from "../ui/Primitives";
import { CodeSurface } from "./CodeSurface";

export const LANGUAGE_LABEL: Record<ModelLanguage, string> = { SYSML: "SysML 2.0", KERML: "KerML 1.0" };
export const LANGUAGE_EXTENSION: Record<ModelLanguage, ".sysml" | ".kerml"> = { SYSML: ".sysml", KERML: ".kerml" };

export type ModelTextScope = "SOI" | "NODESET";
export type ModelTextMode = "read" | "edit";

function LanguageControl({
  languages,
  language,
  onChange,
  disabled,
}: {
  languages: ModelLanguage[];
  language: ModelLanguage;
  onChange: (language: ModelLanguage) => void;
  disabled?: boolean;
}) {
  if (languages.length < 2) return <span className="ui-mono">{LANGUAGE_LABEL[language]}</span>;
  return (
    <SegmentedControl
      label="Language"
      size="sm"
      options={languages.map((value) => ({ value, label: LANGUAGE_LABEL[value] }))}
      value={language}
      onChange={onChange}
      disabled={disabled}
    />
  );
}

function CopyButton({ text }: { text: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), 1500);
    return () => clearTimeout(timer);
  }, [state]);
  return (
    <>
      <span className="ui-muted" role="status">
        {state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : ""}
      </span>
      <IconButton
        icon={Copy}
        label="Copy"
        disabled={!text}
        onClick={() => {
          navigator.clipboard.writeText(text).then(
            () => setState("copied"),
            () => setState("failed"),
          );
        }}
      />
    </>
  );
}

function Diagnostics({ diagnostics, onReveal }: { diagnostics: ModelDiagnostic[]; onReveal: (diagnostic: ModelDiagnostic) => void }) {
  return (
    <ul className="model-diagnostics" aria-label="Diagnostics">
      {diagnostics.map((diagnostic, index) => (
        <li key={index}>
          <button type="button" className={`model-diagnostic model-diagnostic-${diagnostic.severity.toLowerCase()}`} onClick={() => onReveal(diagnostic)}>
            <span className="model-diagnostic-severity">{diagnostic.severity}</span>
            <span className="ui-mono">
              {diagnostic.line}:{diagnostic.col} [{diagnostic.ruleId}]
            </span>
            <span className="model-diagnostic-message">{diagnostic.message}</span>
            {diagnostic.excerpt && <code>{diagnostic.excerpt}</code>}
          </button>
        </li>
      ))}
    </ul>
  );
}

export interface ModelTextPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  width: number;
  onWidthChange: (width: number) => void;

  languages: ModelLanguage[];
  language: ModelLanguage;
  onLanguageChange: (language: ModelLanguage) => void;
  scope: ModelTextScope;
  onScopeChange: (scope: ModelTextScope) => void;
  /** Whether Selection scope has anything to show. */
  hasSelection: boolean;

  /** Backend G2M output. */
  text: string;
  loading?: boolean;
  error?: string | null;

  mode: ModelTextMode;
  onModeChange: (mode: ModelTextMode) => void;
  /** Tool authority plus the `model.translate.write` capability. */
  editable: boolean;
  /** Canvas has staged changes; text editing is locked until they clear. */
  canvasStaging: boolean;
  draft: string;
  onDraftChange: (text: string) => void;

  validation: ModelValidateResponse | null;
  /** The draft `validation` was computed from; a later edit makes it stale. */
  validatedText: string | null;
  validating?: boolean;
  onValidate: () => void;
  onCommit: () => void;
  committing?: boolean;
  onExport: (language: ModelLanguage, text: string) => void;

  selectedLines?: { start: number; end: number } | null;
  onCaretLineChange?: (line: number) => void;
}

export function ModelTextPanel(props: ModelTextPanelProps) {
  const {
    open,
    onOpenChange,
    width,
    onWidthChange,
    languages,
    language,
    onLanguageChange,
    scope,
    onScopeChange,
    hasSelection,
    text,
    loading,
    error,
    mode,
    onModeChange,
    editable,
    canvasStaging,
    draft,
    onDraftChange,
    validation,
    validatedText,
    validating,
    onValidate,
    onCommit,
    committing,
    onExport,
    selectedLines,
    onCaretLineChange,
  } = props;
  const [reveal, setReveal] = useState<{ line: number; col: number; token: number } | null>(null);

  if (languages.length === 0) return null;
  const editing = mode === "edit";
  const dirty = editing && draft !== text;
  const shown = editing ? draft : text;

  if (!open) {
    return (
      <button type="button" className="model-tab" aria-expanded="false" onClick={() => onOpenChange(true)}>
        {languages.map((value) => LANGUAGE_LABEL[value]).join(" / ")}
        {dirty && <span className="shell-tab-dirty" role="img" aria-label="Uncommitted text" />}
      </button>
    );
  }

  const diagnostics = editing ? (validation?.diagnostics ?? []) : [];
  const accepted = editing && Boolean(validation?.valid) && validatedText === draft;
  const summary = accepted ? validation?.diffSummary : null;
  const editBlocked = !editable ? "Read-only" : canvasStaging ? "Canvas changes staged" : undefined;

  return (
    <aside className="model-panel" style={{ width }} aria-label="Model text">
      <ResizeHandle label="Resize model text" edge="left" size={width} min={320} max={960} onResize={onWidthChange} />
      <header className="model-header">
        {/* A draft belongs to one language and scope. */}
        <LanguageControl languages={languages} language={language} onChange={onLanguageChange} disabled={dirty} />
        <SegmentedControl
          label="Scope"
          size="sm"
          options={[
            { value: "SOI", label: "SoI" },
            { value: "NODESET", label: "Selection", disabled: !hasSelection },
          ]}
          value={scope}
          onChange={onScopeChange}
          disabled={dirty}
        />
        <span className="ui-spacer" />
        <IconButton icon={PanelRightClose} label="Collapse model text" onClick={() => onOpenChange(false)} />
      </header>
      <div className="model-toolbar">
        <SegmentedControl
          label="Text mode"
          size="sm"
          options={[
            { value: "read", label: "Read", disabled: dirty, title: dirty ? "Uncommitted text" : undefined },
            { value: "edit", label: "Edit", disabled: Boolean(editBlocked), title: editBlocked },
          ]}
          value={mode}
          onChange={onModeChange}
        />
        {canvasStaging && editable && !editing && <Badge tone="warning">Canvas staged · text locked</Badge>}
        {editing && <Badge tone="accent">Text editing · canvas locked</Badge>}
        <span className="ui-spacer" />
        <CopyButton text={shown} />
        <IconButton
          icon={Download}
          label={`Export ${LANGUAGE_EXTENSION[language]}`}
          disabled={!shown}
          onClick={() => onExport(language, shown)}
        />
      </div>
      {error && (
        <div className="tool-error" role="alert">
          {error}
        </div>
      )}
      <div className="model-code" aria-busy={loading || undefined}>
        {!shown && !editing ? (
          <EmptyState title={loading ? "Loading" : "No model text"} />
        ) : (
          <CodeSurface
            text={shown}
            language={language}
            label={`${LANGUAGE_LABEL[language]} text`}
            readOnly={!editing || Boolean(committing)}
            onChange={onDraftChange}
            diagnostics={diagnostics}
            selectedLines={editing ? null : selectedLines}
            onCaretLineChange={onCaretLineChange}
            reveal={reveal}
          />
        )}
      </div>
      {diagnostics.length > 0 && (
        <Diagnostics
          diagnostics={diagnostics}
          onReveal={({ line, col }) => setReveal((current) => ({ line, col, token: (current?.token ?? 0) + 1 }))}
        />
      )}
      {editing && (
        <footer className="model-footer">
          <span className="ui-muted" role="status">
            {validating
              ? "Validating"
              : summary
                ? `+${summary.creates} ~${summary.updates} −${summary.deletes} nodes · +${summary.relCreates} −${summary.relDeletes} relationships`
                : diagnostics.length > 0
                  ? `${diagnostics.length} ${diagnostics.length === 1 ? "finding" : "findings"}`
                  : ""}
          </span>
          <span className="ui-spacer" />
          <Button
            size="sm"
            disabled={committing}
            onClick={() => {
              onDraftChange(text);
              onModeChange("read");
            }}
          >
            Discard
          </Button>
          <Button size="sm" busy={validating} disabled={!dirty || committing} onClick={onValidate}>
            Validate
          </Button>
          <Button size="sm" variant="primary" busy={committing} disabled={!dirty || validating || !accepted} onClick={onCommit}>
            Commit
          </Button>
        </footer>
      )}
    </aside>
  );
}

export interface ModelTextDialogProps {
  open: boolean;
  onClose: () => void;
  languages: ModelLanguage[];
  language: ModelLanguage;
  onLanguageChange: (language: ModelLanguage) => void;
  text: string;
  /** Scope the backend text actually covers. */
  soiHID: string;
  loading?: boolean;
  error?: string | null;
  /** Equivalent graph of the current argument. */
  graph?: ReactNode;
  onExport: (language: ModelLanguage, text: string) => void;
}

/** Goal Keeper's on-demand SysML/KerML equivalent (§6.5.11.27). Always read-only. */
export function ModelTextDialog({ open, onClose, languages, language, onLanguageChange, text, soiHID, loading, error, graph, onExport }: ModelTextDialogProps) {
  const [view, setView] = useState<"graph" | "text">(graph ? "graph" : "text");
  const showGraph = Boolean(graph) && view === "graph";
  return (
    <Modal open={open} title="SysML/KerML Equivalent" size="xl" onClose={onClose} flush>
      <div className="model-dialog">
        <div className="model-toolbar">
          {graph && (
            <SegmentedControl
              label="View"
              size="sm"
              options={[
                { value: "graph", label: "Graph" },
                { value: "text", label: "Text" },
              ]}
              value={view}
              onChange={setView}
            />
          )}
          {showGraph ? (
            <Badge outline>Projection of current argument</Badge>
          ) : (
            <>
              <LanguageControl languages={languages} language={language} onChange={onLanguageChange} />
              <Badge outline>Read-only</Badge>
              <Badge mono title="Text scope">
                SoI {soiHID}
              </Badge>
            </>
          )}
          <span className="ui-spacer" />
          {!showGraph && (
            <>
              <CopyButton text={text} />
              <IconButton icon={Download} label={`Export ${LANGUAGE_EXTENSION[language]}`} disabled={!text} onClick={() => onExport(language, text)} />
            </>
          )}
        </div>
        {error && !showGraph && (
          <div className="tool-error" role="alert">
            {error}
          </div>
        )}
        <div className="model-code" aria-busy={loading || undefined}>
          {showGraph ? (
            graph
          ) : text ? (
            <CodeSurface text={text} language={language} label={`${LANGUAGE_LABEL[language]} text`} readOnly />
          ) : (
            <EmptyState title={loading ? "Loading" : "No model text"} />
          )}
        </div>
      </div>
    </Modal>
  );
}
