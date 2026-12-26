import { Braces, Download, PanelRight } from "lucide-react";
import type { ReactNode } from "react";
import type { ToolLaunchContext, ToolManifest } from "@/types/models";
import { Badge, Button, ContextMenu, IconButton, SegmentedControl, useAnchoredMenu, type SegmentOption } from "../ui/Primitives";

export interface ToolAction {
  onRun: () => void;
  disabled?: boolean;
  busy?: boolean;
  /** Tooltip, e.g. why the action is disabled. */
  title?: string;
}

export interface ToolExportOption {
  id: string;
  label: string;
  disabled?: boolean;
  onRun: () => void;
}

/** Supplied slots render in this order; omitted ones do not appear. */
export interface ToolActions {
  stage?: ToolAction;
  validate?: ToolAction;
  revert?: ToolAction;
  commit?: ToolAction;
  exports?: ToolExportOption[];
}

export interface ToolShellProps<M extends string> {
  manifest: Pick<ToolManifest, "name" | "slug" | "modelTextLanguages">;
  context: Pick<ToolLaunchContext, "soiHID" | "soiName" | "focusNodeHID" | "readOnly">;
  modes?: Array<SegmentOption<M>>;
  mode?: M;
  onModeChange?: (mode: M) => void;
  actions?: ToolActions;
  stagedCount?: number;
  /** Tool-specific controls, left of the standard actions. */
  toolbar?: ReactNode;
  /** Compact strip under the header: status, findings, banners. */
  status?: ReactNode;
  error?: string | null;
  inspector?: ReactNode;
  inspectorOpen?: boolean;
  onInspectorOpenChange?: (open: boolean) => void;
  /** A `ModelTextPanel`; it draws its own collapsed tab. */
  modelText?: ReactNode;
  modelTextOpen?: boolean;
  onModelTextOpenChange?: (open: boolean) => void;
  footer?: ReactNode;
  children: ReactNode;
}

export function ToolShell<M extends string>({
  manifest,
  context,
  modes,
  mode,
  onModeChange,
  actions,
  stagedCount = 0,
  toolbar,
  status,
  error,
  inspector,
  inspectorOpen,
  onInspectorOpenChange,
  modelText,
  modelTextOpen,
  onModelTextOpenChange,
  footer,
  children,
}: ToolShellProps<M>) {
  const exportMenu = useAnchoredMenu(true);
  const action = (label: string, slot: ToolAction | undefined, variant: "secondary" | "primary" = "secondary") =>
    slot && (
      <Button size="sm" variant={variant} disabled={slot.disabled} busy={slot.busy} title={slot.title} onClick={slot.onRun}>
        {label}
      </Button>
    );

  return (
    <section className="tool-shell" aria-label={manifest.name}>
      <header className="tool-header">
        <div className="tool-identity">
          <h1>{manifest.name}</h1>
          <Badge mono title={context.soiName}>
            {context.soiHID}
          </Badge>
          {context.focusNodeHID && (
            <Badge mono outline title="Focus node">
              {context.focusNodeHID}
            </Badge>
          )}
          {context.readOnly && <Badge outline>Read-only</Badge>}
        </div>
        {modes && modes.length > 1 && mode && onModeChange && (
          <SegmentedControl label="Mode" options={modes} value={mode} onChange={onModeChange} size="sm" />
        )}
        <div className="tool-actions" role="toolbar" aria-label={`${manifest.name} actions`}>
          {toolbar}
          {stagedCount > 0 && <Badge tone="accent">{stagedCount} staged</Badge>}
          {action("Stage", actions?.stage)}
          {action("Validate", actions?.validate)}
          {action("Revert", actions?.revert)}
          {action("Commit", actions?.commit, "primary")}
          {actions?.exports && actions.exports.length > 0 && (
            <IconButton ref={exportMenu.trigger} icon={Download} label="Export" {...exportMenu.triggerProps} />
          )}
          {inspector && onInspectorOpenChange && (
            <IconButton
              icon={PanelRight}
              label="Inspector"
              pressed={Boolean(inspectorOpen)}
              onClick={() => onInspectorOpenChange(!inspectorOpen)}
            />
          )}
          {modelText && onModelTextOpenChange && (
            <IconButton
              icon={Braces}
              label={
                manifest.modelTextLanguages.length > 0
                  ? `${manifest.modelTextLanguages.map((language) => (language === "SYSML" ? "SysML" : "KerML")).join(" / ")} Text`
                  : "Model Text"
              }
              pressed={Boolean(modelTextOpen)}
              onClick={() => onModelTextOpenChange(!modelTextOpen)}
            />
          )}
        </div>
      </header>
      {error && (
        <div className="tool-error" role="alert">
          {error}
        </div>
      )}
      {status && <div className="tool-status">{status}</div>}
      <div className="tool-body">
        <div className="tool-main">{children}</div>
        {inspector && inspectorOpen && (
          <aside className="tool-inspector" aria-label="Inspector">
            {inspector}
          </aside>
        )}
        {modelText}
      </div>
      {footer && <footer className="tool-footer">{footer}</footer>}
      <ContextMenu
        label="Export"
        items={(actions?.exports ?? []).map((option) => ({
          id: option.id,
          label: option.label,
          disabled: option.disabled,
          onSelect: option.onRun,
        }))}
        {...exportMenu.menuProps}
      />
    </section>
  );
}
