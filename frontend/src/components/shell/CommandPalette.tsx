import { CornerDownLeft, Search } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { CoreNode, ToolID, ToolManifest } from "@/types/models";
import type { NotationResolver } from "../sysml/diagramTypes";
import { Modal } from "../ui/Primitives";
import { TOOL_ICONS } from "./toolIcons";

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  /** Controlled so the caller can debounce and run the backend search. */
  query: string;
  onQueryChange: (query: string) => void;
  tools: ToolManifest[];
  systems: CoreNode[];
  results: CoreNode[];
  searching?: boolean;
  searchError?: string | null;
  getNotation: NotationResolver;
  onOpenTool: (toolId: ToolID) => void;
  onSelectSoI: (hid: string) => void;
  onSelectNode: (node: CoreNode) => void;
}

interface Entry {
  key: string;
  group: string;
  title: string;
  detail?: string;
  stereotype?: string;
  slug?: ToolManifest["slug"];
  run: () => void;
}

export function CommandPalette({
  open,
  onClose,
  query,
  onQueryChange,
  tools,
  systems,
  results,
  searching,
  searchError,
  getNotation,
  onOpenTool,
  onSelectSoI,
  onSelectNode,
}: CommandPaletteProps) {
  const listId = useId();
  const list = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);

  const entries = useMemo<Entry[]>(() => {
    const needle = query.trim().toLowerCase();
    const matches = (...fields: string[]) => !needle || fields.some((field) => field.toLowerCase().includes(needle));
    const systemHids = new Set(systems.map((system) => system.hid));
    return [
      ...tools
        .filter((tool) => matches(tool.name, tool.shortName))
        .map((tool) => ({ key: tool.toolId, group: "Tools", title: tool.name, slug: tool.slug, run: () => onOpenTool(tool.toolId) })),
      ...systems
        .filter((system) => matches(system.hid, system.name))
        .map((system) => ({
          key: system.uuid,
          group: "Systems of Interest",
          title: system.name,
          detail: system.hid,
          run: () => onSelectSoI(system.hid),
        })),
      ...(needle
        ? results
            .filter((node) => !systemHids.has(node.hid))
            .map((node) => ({
              key: node.uuid,
              group: "Nodes",
              title: node.name,
              detail: node.hid,
              stereotype: getNotation(node.label).stereotype,
              run: () => onSelectNode(node),
            }))
        : []),
    ];
  }, [query, tools, systems, results, getNotation, onOpenTool, onSelectSoI, onSelectNode]);

  useEffect(() => setActive(0), [query, open]);
  const activeIndex = Math.min(active, entries.length - 1);

  useLayoutEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const run = (entry: Entry | undefined) => {
    if (!entry) return;
    onClose();
    entry.run();
  };

  const handleKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (entries.length === 0) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((activeIndex + step + entries.length) % entries.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      run(entries[activeIndex]);
    }
  };

  return (
    <Modal open={open} title="Search" size="md" onClose={onClose} flush>
      <div className="shell-palette">
        <div className="shell-palette-input">
          <Search size={16} strokeWidth={1.5} aria-hidden="true" />
          <input
            data-autofocus
            type="text"
            role="combobox"
            aria-label="Search tools, Systems and nodes"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={entries[activeIndex] ? `${listId}-${activeIndex}` : undefined}
            placeholder="Tool, HID or name"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            onKeyDown={handleKey}
          />
          {searching && <span className="shell-palette-state">Searching</span>}
        </div>
        <div className="shell-palette-list" id={listId} role="listbox" aria-label="Results" ref={list}>
          {entries.map((entry, index) => {
            const Icon = entry.slug && TOOL_ICONS[entry.slug];
            return (
              <div key={`${entry.group}-${entry.key}`} role="presentation">
                {(index === 0 || entries[index - 1].group !== entry.group) && (
                  <div className="ui-menu-heading" role="presentation">
                    {entry.group}
                  </div>
                )}
                <div
                  id={`${listId}-${index}`}
                  className="shell-palette-row"
                  role="option"
                  aria-selected={index === activeIndex}
                  onPointerMove={() => index !== activeIndex && setActive(index)}
                  onClick={() => run(entry)}
                >
                  {Icon && <Icon size={14} strokeWidth={1.5} aria-hidden="true" />}
                  {entry.detail && <span className="ui-mono shell-palette-hid">{entry.detail}</span>}
                  <span className="shell-palette-title">{entry.title}</span>
                  {entry.stereotype && <span className="ui-mono shell-palette-stereotype">{entry.stereotype}</span>}
                  <CornerDownLeft className="shell-palette-return" size={12} strokeWidth={1.5} aria-hidden="true" />
                </div>
              </div>
            );
          })}
          {entries.length === 0 && !searching && !searchError && <p className="shell-palette-none">No results</p>}
          {searchError && (
            <p className="shell-palette-none" role="alert">
              {searchError}
            </p>
          )}
        </div>
      </div>
    </Modal>
  );
}
