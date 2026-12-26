import { AppWindow, Columns2, X } from "lucide-react";
import { useRef, type KeyboardEvent } from "react";
import type { ToolSlug } from "@/types/models";
import { cx, IconButton } from "../ui/Primitives";
import { TOOL_ICONS } from "./toolIcons";

export interface WorkspaceTab {
  id: string;
  title: string;
  slug: ToolSlug;
  soiHID?: string;
  dirty?: boolean;
  /** Defaults to true. */
  closable?: boolean;
}

export interface TabBarProps {
  tabs: WorkspaceTab[];
  activeId: string | null;
  /** Tab shown in the second pane. */
  secondaryId?: string | null;
  /** `id` linking each tab to its panel. */
  panelId?: string;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  splitActive: boolean;
  onSplitChange: (split: boolean) => void;
  onPopOut?: (id: string) => void;
}

export function TabBar({ tabs, activeId, secondaryId, panelId, onSelect, onClose, splitActive, onSplitChange, onPopOut }: TabBarProps) {
  const list = useRef<HTMLDivElement>(null);

  const handleKey = (event: KeyboardEvent, index: number) => {
    if (event.key === "Delete" && tabs[index].closable !== false) {
      event.preventDefault();
      onClose(tabs[index].id);
      return;
    }
    const next =
      event.key === "ArrowRight"
        ? (index + 1) % tabs.length
        : event.key === "ArrowLeft"
          ? (index - 1 + tabs.length) % tabs.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? tabs.length - 1
              : -1;
    if (next < 0) return;
    event.preventDefault();
    onSelect(tabs[next].id);
    list.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  };

  return (
    <div className="shell-tabbar">
      <div className="shell-tabs" role="tablist" aria-label="Open tools" ref={list}>
        {tabs.map((tab, index) => {
          const Icon = TOOL_ICONS[tab.slug];
          const active = tab.id === activeId;
          const closable = tab.closable !== false;
          return (
            <div
              key={tab.id}
              className={cx("shell-tab", active && "shell-tab-active", tab.id === secondaryId && "shell-tab-secondary")}
              // Middle-click closes, as in every document tab strip.
              onAuxClick={(event) => {
                if (event.button === 1 && closable) onClose(tab.id);
              }}
            >
              <button
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls={active ? panelId : undefined}
                tabIndex={active || (!activeId && index === 0) ? 0 : -1}
                title={tab.soiHID ? `${tab.title} — ${tab.soiHID}` : tab.title}
                onClick={() => onSelect(tab.id)}
                onKeyDown={(event) => handleKey(event, index)}
              >
                <Icon size={14} strokeWidth={1.5} aria-hidden="true" />
                <span className="shell-tab-title">{tab.title}</span>
                {tab.dirty && <span className="shell-tab-dirty" role="img" aria-label="Staged changes" />}
              </button>
              {closable && (
                <button type="button" className="shell-tab-close" aria-label={`Close ${tab.title}`} tabIndex={-1} onClick={() => onClose(tab.id)}>
                  <X size={12} strokeWidth={1.5} aria-hidden="true" />
                </button>
              )}
            </div>
          );
        })}
      </div>
      <div className="shell-tabbar-end">
        <IconButton
          icon={Columns2}
          label="Split View"
          pressed={splitActive}
          disabled={!splitActive && tabs.length < 2}
          onClick={() => onSplitChange(!splitActive)}
        />
        {onPopOut && (
          <IconButton icon={AppWindow} label="Pop Out" disabled={!activeId} onClick={() => activeId && onPopOut(activeId)} />
        )}
      </div>
    </div>
  );
}
