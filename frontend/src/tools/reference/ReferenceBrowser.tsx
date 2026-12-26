import { ChevronRight } from "lucide-react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import type { ReferenceNode } from "@/types/models";
import { useReferenceFrameworks, useReferenceNode, useReferenceNodes } from "@/api/queries";
import { Badge, Button, EmptyState, Input, Modal, Select } from "@/components/ui/Primitives";
import { errorText } from "../loss/support/toolSupport";
import { childKeys, compareReference, FRAMEWORK_LIMIT, FRAMEWORKS, referenceKey, useFramework } from "./referenceData";
import { ReferenceInspector } from "./ReferenceInspector";

type Framework = ReturnType<typeof useFramework>;

function ReferenceRow({
  node,
  current,
  disabled,
  onSelect,
}: {
  node: ReferenceNode;
  current: boolean;
  disabled: boolean;
  onSelect: (node: ReferenceNode) => void;
}) {
  return (
    <button
      type="button"
      className="sa-item"
      aria-current={current}
      style={disabled ? { opacity: 0.5 } : undefined}
      title={disabled ? "Not an allowed type for this target" : undefined}
      onClick={() => onSelect(node)}
    >
      <span className="sa-item-text">
        <span>{node.name}</span>
        <span className="ui-mono">
          {node.externalId} {node.externalType}
        </span>
      </span>
      {node.isRevoked && <Badge tone="error">Revoked</Badge>}
      {node.isDeprecated && <Badge tone="warning">Deprecated</Badge>}
    </button>
  );
}

interface BranchProps {
  node: ReferenceNode;
  framework: Framework;
  selectedKey: string | null;
  allowed: (node: ReferenceNode) => boolean;
  onSelect: (node: ReferenceNode) => void;
  /** Ancestors, so cyclic reference edges end the branch. */
  trail: string[];
}

function Branch({ node, framework, selectedKey, allowed, onSelect, trail }: BranchProps) {
  const [open, setOpen] = useState(false);
  const detail = useReferenceNode(open ? node.externalId : null, node.frameworkName);
  const key = referenceKey(node);
  const children = useMemo(() => {
    if (!detail.data) return null;
    const keys = new Set(childKeys(node, detail.data));
    return [...keys]
      .filter((child) => child !== key && !trail.includes(child))
      .flatMap((child) => framework.byKey.get(child) ?? [])
      .sort(compareReference);
  }, [detail.data, framework.byKey, node, key, trail]);
  const path = useMemo(() => [...trail, key], [trail, key]);
  return (
    <li>
      <div className="sa-tree-row">
        <button
          type="button"
          className="sa-toggle"
          aria-expanded={open}
          aria-label={`${open ? "Collapse" : "Expand"} ${node.externalId}`}
          disabled={children?.length === 0}
          onClick={() => setOpen(!open)}
        >
          <ChevronRight size={12} strokeWidth={1.5} aria-hidden="true" />
        </button>
        <ReferenceRow node={node} current={key === selectedKey} disabled={!allowed(node)} onSelect={onSelect} />
      </div>
      {open && detail.isLoading && <p className="ui-muted sa-item">Loading</p>}
      {open && detail.error && <p className="ui-field-error sa-item">{errorText(detail.error)}</p>}
      {open && children && children.length > 0 && (
        <ul className="sa-tree">
          {children.map((child) => (
            <Branch
              key={referenceKey(child)}
              node={child}
              framework={framework}
              selectedKey={selectedKey}
              allowed={allowed}
              onSelect={onSelect}
              trail={path}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

function ResultList({
  items,
  selectedKey,
  allowed,
  onSelect,
}: Pick<BranchProps, "selectedKey" | "allowed" | "onSelect"> & { items: ReferenceNode[] }) {
  const scroller = useRef<HTMLDivElement>(null);
  const rows = useVirtualizer({
    count: items.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => 45,
    overscan: 12,
  });
  return (
    <div ref={scroller} className="sa-pane" aria-label="Results">
      <div style={{ position: "relative", flex: "none", height: rows.getTotalSize() }}>
        {rows.getVirtualItems().map((row) => {
          const node = items[row.index];
          return (
            <div
              key={referenceKey(node)}
              ref={rows.measureElement}
              data-index={row.index}
              style={{ position: "absolute", top: 0, left: 0, right: 0, transform: `translateY(${row.start}px)` }}
            >
              <ReferenceRow
                node={node}
                current={referenceKey(node) === selectedKey}
                disabled={!allowed(node)}
                onSelect={onSelect}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

export interface ReferenceBrowserProps {
  framework: string;
  onFrameworkChange: (framework: string) => void;
  selected: ReferenceNode | null;
  onSelect: (node: ReferenceNode | null) => void;
  /** Item types valid for the assignment target. Omit for no restriction. */
  allowedTypes?: string[];
}

/** Framework selector, type filter, search, and hierarchy or results. */
export function ReferenceBrowser({ framework, onFrameworkChange, selected, onSelect, allowedTypes }: ReferenceBrowserProps) {
  const [type, setType] = useState("");
  const [text, setText] = useState("");
  const q = useDeferredValue(text.trim());
  const frameworks = useReferenceFrameworks();
  const loaded = useFramework(framework);
  const searching = q !== "" || type !== "";
  const search = useReferenceNodes(
    searching ? { framework, type: type || undefined, q: q || undefined, limit: FRAMEWORK_LIMIT } : { framework, limit: FRAMEWORK_LIMIT },
  );
  const results = useMemo(() => {
    const exact = q.toLowerCase();
    const items = searching ? (search.data?.items ?? []) : [];
    return items.slice().sort((a, b) => {
      const rank = Number(b.externalId.toLowerCase() === exact) - Number(a.externalId.toLowerCase() === exact);
      return rank || compareReference(a, b);
    });
  }, [search.data, searching, q]);
  useEffect(() => setType(""), [framework]);

  const summary = frameworks.data?.find((item) => item.name === framework);
  const available = new Set(frameworks.data?.map((item) => item.name));
  const names = [...new Set([...FRAMEWORKS, ...available])];
  const selectedKey = selected ? referenceKey(selected) : null;
  const allowed = (node: ReferenceNode) => !allowedTypes || allowedTypes.includes(node.externalType);
  const failure = frameworks.error ?? loaded.error ?? (searching ? search.error : null);

  return (
    <div className="sa-pane" style={{ overflow: "hidden" }}>
      <div className="sa-bar">
        <Select
          aria-label="Framework"
          value={framework}
          onChange={(event) => onFrameworkChange(event.target.value)}
          options={names.map((name) => {
            const count = frameworks.data?.find((item) => item.name === name)?.nodeCount;
            return { value: name, label: count === undefined ? name : `${name} (${count})`, disabled: frameworks.data && !available.has(name) };
          })}
        />
        {loaded.version && <Badge outline>Version {loaded.version}</Badge>}
        <div className="sa-grow">
          <Input
            aria-label="Search by ExternalID, name or description"
            placeholder="ExternalID, name or description"
            type="search"
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              const exact = loaded.items.find((node) => node.externalId.toLowerCase() === text.trim().toLowerCase());
              if (exact) onSelect(exact);
            }}
          />
        </div>
      </div>
      {summary && (
        <p className="sa-bar ui-muted ui-selectable" role="note" aria-label="License attribution">
          {summary.license}
        </p>
      )}
      <div className="sa-bar">
        <div className="sa-pills" role="group" aria-label="Item type">
          <button type="button" className="sa-pill" aria-pressed={type === ""} onClick={() => setType("")}>
            All types
          </button>
          {loaded.types.map(([name, count]) => (
            <button key={name} type="button" className="sa-pill" aria-pressed={type === name} onClick={() => setType(type === name ? "" : name)}>
              {name} {count}
            </button>
          ))}
        </div>
      </div>
      {failure ? (
        <div className="tool-error" role="alert">
          {errorText(failure)}
        </div>
      ) : searching ? (
        results.length > 0 ? (
          <>
            <div className="sa-group">
              {results.length} of {search.data?.total}
            </div>
            <ResultList items={results} selectedKey={selectedKey} allowed={allowed} onSelect={onSelect} />
          </>
        ) : (
          <EmptyState title={search.isFetching ? "Searching" : "No matching items"} />
        )
      ) : loaded.isLoading ? (
        <EmptyState title="Loading" />
      ) : loaded.roots.length === 0 ? (
        <EmptyState title="Framework not loaded" />
      ) : (
        <div className="sa-pane">
          <ul className="sa-tree" aria-label={`${framework} hierarchy`}>
            {loaded.roots.map((node) => (
              <Branch
                key={referenceKey(node)}
                node={node}
                framework={loaded}
                selectedKey={selectedKey}
                allowed={allowed}
                onSelect={onSelect}
                trail={NO_TRAIL}
              />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
const NO_TRAIL: string[] = [];

/** Reference selector for clone-and-own in other tools. */
export function ReferencePickerModal({
  open,
  title,
  allowedTypes,
  initialFramework = "ATT&CK",
  confirmLabel,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  allowedTypes: string[];
  initialFramework?: string;
  confirmLabel: string;
  busy?: boolean;
  error?: string | null;
  onConfirm: (node: ReferenceNode) => void;
  onClose: () => void;
}) {
  const [framework, setFramework] = useState(initialFramework);
  const [selected, setSelected] = useState<ReferenceNode | null>(null);
  const [lookup, setLookup] = useState<{ framework: string; externalId: string } | null>(null);
  const target = useReferenceNode(lookup?.externalId, lookup?.framework);
  useEffect(() => {
    if (!lookup || !target.data) return;
    setFramework(lookup.framework);
    setSelected(target.data.node);
    setLookup(null);
  }, [lookup, target.data]);
  const valid = selected !== null && allowedTypes.includes(selected.externalType);
  return (
    <Modal
      open={open}
      title={title}
      size="xl"
      flush
      onClose={onClose}
      dismissible={!busy}
      footer={
        <>
          {error && (
            <span className="ui-field-error" role="alert">
              {error}
            </span>
          )}
          <span className="ui-spacer" />
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={!valid}
            title={selected && !valid ? `${selected.externalType} is not an allowed type` : undefined}
            onClick={() => selected && onConfirm(selected)}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="sa-columns" style={{ height: "min(620px, 70vh)" }}>
        <ReferenceBrowser
          framework={framework}
          onFrameworkChange={(next) => {
            setFramework(next);
            setSelected(null);
          }}
          selected={selected}
          onSelect={setSelected}
          allowedTypes={allowedTypes}
        />
        <aside className="sa-side sa-side-end sa-wide" aria-label="Reference item">
          <div className="sa-block">
            <ReferenceInspector node={selected} onNavigate={(name, externalId) => setLookup({ framework: name, externalId })} />
          </div>
        </aside>
      </div>
    </Modal>
  );
}
