import { ArrowUp, PanelLeft } from "lucide-react";
import type { CoreNode, ToolID, ToolManifest, UserRole } from "@/types/models";
import { cx, IconButton } from "../ui/Primitives";
import { TOOL_ICONS } from "./toolIcons";

const GROUPS: Array<ToolManifest["group"]> = ["Explore & Spec", "Security Analysis", "Assurance & Output", "Stewardship"];

export interface SidebarProps {
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  soi: CoreNode | null;
  /** Shown when no SoI is selected. */
  project: CoreNode | null;
  parent: CoreNode | null;
  childSystems: CoreNode[];
  onSelectSoI: (hid: string) => void;
  tools: ToolManifest[];
  role: UserRole;
  activeToolId: ToolID | null;
  onOpenTool: (toolId: ToolID) => void;
  /** Reason a tool cannot open, e.g. a missing backend capability. */
  unavailable?: Partial<Record<ToolID, string>>;
  /** Counts beside a tool, e.g. unread messages. */
  counts?: Partial<Record<ToolID, number>>;
}

export function Sidebar({
  collapsed,
  onCollapsedChange,
  soi,
  project,
  parent,
  childSystems,
  onSelectSoI,
  tools,
  role,
  activeToolId,
  onOpenTool,
  unavailable,
  counts,
}: SidebarProps) {
  const mayAdminister = role === "ADMIN" || role === "ROOT_ADMIN";
  const visible = tools.filter((tool) => tool.toolId !== "sstpa.main" && (!tool.adminOnly || mayAdminister));
  const current = soi ?? project;

  const toolButton = (toolId: ToolID, name: string, slug: ToolManifest["slug"]) => {
    const Icon = TOOL_ICONS[slug];
    const reason = unavailable?.[toolId];
    const count = counts?.[toolId] ?? 0;
    return (
      <button
        key={toolId}
        type="button"
        className="shell-tool"
        aria-current={activeToolId === toolId ? "page" : undefined}
        aria-label={count > 0 ? `${name}, ${count}` : name}
        title={reason ?? (collapsed ? name : undefined)}
        disabled={Boolean(reason)}
        onClick={() => onOpenTool(toolId)}
      >
        <Icon size={16} strokeWidth={1.5} aria-hidden="true" />
        {!collapsed && <span className="shell-tool-name">{name}</span>}
        {count > 0 && <span className={collapsed ? "ui-indicator" : "ui-count"}>{count > 99 ? "99+" : count}</span>}
      </button>
    );
  };

  return (
    <aside className={cx("shell-sidebar", collapsed && "shell-sidebar-collapsed")} aria-label="Workspace">
      <div className="shell-sidebar-head">
        {!collapsed && <span className="shell-group-label">System of Interest</span>}
        <IconButton
          icon={PanelLeft}
          label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!collapsed}
          onClick={() => onCollapsedChange(!collapsed)}
        />
      </div>

      {!collapsed && (
        <section className="shell-soi" aria-label="System of Interest">
          {current ? (
            <div className="shell-soi-current">
              <div className="shell-soi-text">
                <span className="ui-mono">{current.hid}</span>
                <strong>{current.name}</strong>
                {current.shortDescription && <span className="shell-soi-description">{current.shortDescription}</span>}
              </div>
              <IconButton
                icon={ArrowUp}
                label={parent ? `Parent: ${parent.hid} ${parent.name}` : "No parent System"}
                disabled={!parent}
                onClick={() => parent && onSelectSoI(parent.hid)}
              />
            </div>
          ) : (
            <p className="shell-soi-none">None selected</p>
          )}
          {childSystems.length > 0 && (
            <ul className="shell-soi-children" aria-label="Child Systems">
              {childSystems.map((child) => (
                <li key={child.uuid}>
                  <button type="button" onClick={() => onSelectSoI(child.hid)} title={child.shortDescription ?? undefined}>
                    <span className="ui-mono">{child.hid}</span>
                    <span>{child.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <nav className="shell-tools" aria-label="Tools">
        {toolButton("sstpa.main", "Main Architecture", "workspace")}
        {GROUPS.map((group) => {
          const members = visible.filter((tool) => tool.group === group);
          if (members.length === 0) return null;
          return (
            <div key={group} className="shell-tool-group" role="group" aria-label={group}>
              {collapsed ? <hr /> : <span className="shell-group-label">{group}</span>}
              {members.map((tool) => toolButton(tool.toolId, tool.name, tool.slug))}
            </div>
          );
        })}
      </nav>
    </aside>
  );
}
