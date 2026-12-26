import { useEffect, useMemo, useState } from "react";
import type { LossPathsPayload, MetricDefinition } from "@/types/models";
import { useLossPaths } from "@/api/queries";
import { Badge, Button, EmptyState, Select, type StatusTone } from "@/components/ui/Primitives";
import { downloadText } from "@/domain/sysmlFormat";
import { useWorkspaceStore } from "@/store/useWorkspaceStore";
import type { TreeEdge, TreeModel } from "./lossDraft";
import { allPaths, describePath, draftPaths, MATERIALIZED, PAGE_SIZE, pathsCsv, type PathFilter, type PathStatus, type PathView } from "./lossPaths";
import { isDraftId } from "./support/graph";
import { errorText } from "./support/toolSupport";
import { formatMetric } from "./TreeInspector";

const STATUS: Record<PathStatus, { tone: StatusTone; title: string }> = {
  RV: { tone: "error", title: "Unaddressed residual vulnerability" },
  "RV✓": { tone: "warning", title: "Allowed residual vulnerability" },
  BLOCKED: { tone: "success", title: "Terminates at a Countermeasure" },
  DERIVED: { tone: "info", title: "Terminates at a derived asset" },
  "NO ATTACK": { tone: "neutral", title: "No Attack exploits the terminal entity" },
};
const hidText = (hid: string) => (isDraftId(hid) ? "not yet committed" : hid);
const grouped = (exact: string) => BigInt(exact).toLocaleString("en");

export function PathAnalysisView({
  model,
  definitions,
  staged,
  readOnly,
  selected,
  onSelect,
  onAllow,
}: {
  model: TreeModel;
  definitions: MetricDefinition[];
  /** True while edits are staged that change paths or metrics. */
  staged: boolean;
  readOnly: boolean;
  /** Highlighted route. */
  selected: string[] | null;
  onSelect: (hids: string[] | null) => void;
  onAllow: (edge: TreeEdge) => void;
}) {
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<PathFilter>("");
  const [sort, setSort] = useState<{ by: string; order: "asc" | "desc" }>({ by: definitions[0]?.metricName ?? "", order: "asc" });
  const [expanded, setExpanded] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const toast = useWorkspaceStore((state) => state.toast);
  const lossHID = model.loss.hid;
  const sortBy = definitions.some((item) => item.metricName === sort.by) ? sort.by : "";
  const query = { page, pageSize: PAGE_SIZE, sortBy, order: sort.order, filter };
  const live = useLossPaths(staged ? null : lossHID, query);
  const local = useMemo((): { data?: LossPathsPayload; error?: string } => {
    if (!staged) return {};
    try {
      return { data: draftPaths(model, { page, pageSize: PAGE_SIZE, sortBy, order: sort.order, filter }) };
    } catch (failure) {
      return { error: errorText(failure) };
    }
  }, [staged, model, page, sortBy, sort.order, filter]);
  const data = staged ? local.data : live.data;
  const error = staged ? local.error : live.error ? errorText(live.error) : undefined;
  const rows = useMemo(() => (data?.paths ?? []).map((row) => describePath(row, model, definitions)), [data, model, definitions]);

  // Allowing the last unaddressed route on a filtered page can empty it.
  useEffect(() => {
    if (data && data.paths.length === 0 && page > 1) setPage(page - 1);
  }, [data, page]);

  if (error)
    return (
      <div className="tool-error" role="alert">
        {error}
      </div>
    );
  if (!data) return <EmptyState title="Loading" />;

  const prefix = Math.min(Number(data.totalExact), MATERIALIZED);
  // Filtered counts are known only when every route was enumerated.
  const reachable = filter === "" ? prefix : filter === "unaddressed" && !data.truncated ? Number(data.rvCountExact) : null;
  const hasNext = rows.length === PAGE_SIZE && page * PAGE_SIZE < (reachable ?? MATERIALIZED);
  const key = (path: PathView) => path.hids.join(" ");
  const highlighted = selected?.join(" ") ?? null;
  const exportAll = async () => {
    setExporting(true);
    try {
      const raw = staged
        ? draftPaths(model, { ...query, page: 1, pageSize: MATERIALIZED }).paths
        : await allPaths(lossHID, { sortBy, order: sort.order, filter });
      const paths = raw.map((row) => describePath(row, model, definitions));
      downloadText(pathsCsv(paths, definitions), `${lossHID}-attack-paths.csv`, "text/csv;charset=utf-8");
    } catch (failure) {
      toast(errorText(failure), "error");
    } finally {
      setExporting(false);
    }
  };
  return (
    <div className="sa-pane" style={{ overflow: "hidden" }}>
      <div className="sa-bar" aria-label="Path summary">
        <span>
          <strong className="ui-numeric">{grouped(data.totalExact)}</strong> paths
        </span>
        <span>
          <strong className="ui-numeric">{grouped(data.rvCountExact)}</strong> unaddressed RV
        </span>
        {staged && <Badge tone="accent">Staged tree</Badge>}
        {data.truncated && (
          <Badge tone="warning" title="Not a sample. Sorting and filtering apply to this prefix.">
            Truncated: first {MATERIALIZED.toLocaleString("en")} routes, deterministic order
          </Badge>
        )}
      </div>
      <div className="sa-bar">
        <Select
          aria-label="Status filter"
          value={filter}
          onChange={(event) => {
            setFilter(event.target.value as PathFilter);
            setPage(1);
          }}
          options={[
            { value: "", label: "All paths" },
            { value: "rv", label: "RV" },
            { value: "unaddressed", label: "Unaddressed RV" },
          ]}
        />
        <span className="ui-spacer" />
        <Button
          size="sm"
          disabled={!selected}
          onClick={() =>
            downloadText(
              pathsCsv(rows.filter((row) => key(row) === highlighted), definitions),
              `${lossHID}-attack-path.csv`,
              "text/csv;charset=utf-8",
            )
          }
        >
          Export Selected
        </Button>
        <Button size="sm" busy={exporting} disabled={rows.length === 0} onClick={() => void exportAll()}>
          Export CSV
        </Button>
      </div>
      {rows.length === 0 ? (
        <EmptyState title="No paths" />
      ) : (
        <div className="ui-table-wrap" style={{ flex: 1, minHeight: 0 }}>
          <table className="ui-table">
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Status</th>
                <th scope="col">Path</th>
                {definitions.map(({ metricName }) => (
                  <th key={metricName} scope="col" aria-sort={sortBy === metricName ? (sort.order === "asc" ? "ascending" : "descending") : "none"}>
                    <button
                      type="button"
                      className="ui-link"
                      onClick={() => {
                        setSort({ by: metricName, order: sortBy === metricName && sort.order === "asc" ? "desc" : "asc" });
                        setPage(1);
                      }}
                    >
                      {metricName} {sortBy === metricName ? (sort.order === "asc" ? "↑" : "↓") : ""}
                    </button>
                  </th>
                ))}
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {rows.map((path) => {
                const id = key(path);
                const open = expanded === id;
                return (
                  <tr key={id} aria-selected={id === highlighted} onClick={() => onSelect(id === highlighted ? null : path.hids)}>
                    <td className="ui-numeric">{path.index}</td>
                    <td>
                      <Badge tone={STATUS[path.status].tone} title={STATUS[path.status].title}>
                        {path.status}
                      </Badge>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="ui-link"
                        aria-expanded={open}
                        onClick={(event) => {
                          event.stopPropagation();
                          setExpanded(open ? null : id);
                        }}
                      >
                        <span className="ui-mono">{hidText(path.hids.at(-1)!)}</span> {path.names.at(-1)}
                      </button>{" "}
                      <span className="ui-muted">{path.hids.length} nodes</span>
                      {open && (
                        <ol className="sa-list">
                          {path.hids.map((hid, at) => (
                            <li key={hid}>
                              <span className="ui-mono">{hidText(hid)}</span> {path.names[at]}
                            </li>
                          ))}
                          {path.reason && (
                            <li>
                              <span className="ui-muted">AllowedRVReason</span> {path.reason}
                            </li>
                          )}
                        </ol>
                      )}
                    </td>
                    {definitions.map(({ metricName }) => (
                      <td key={metricName} className="ui-numeric">
                        {metricName in path.passFail ? (
                          <Badge tone={path.passFail[metricName] ? "success" : "error"} title={path.passFail[metricName] ? "Pass" : "Fail"}>
                            {formatMetric(path.metrics[metricName])}
                          </Badge>
                        ) : (
                          formatMetric(path.metrics[metricName])
                        )}
                      </td>
                    ))}
                    <td>
                      {path.status === "RV" && path.last && !readOnly && (
                        <Button
                          size="sm"
                          onClick={(event) => {
                            event.stopPropagation();
                            onAllow(path.last!);
                          }}
                        >
                          Mark as Allowed RV
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="sa-bar" style={{ borderTop: "1px solid var(--hairline)" }}>
        <span className="ui-numeric">
          {rows.length > 0 ? `${(page - 1) * PAGE_SIZE + 1}–${(page - 1) * PAGE_SIZE + rows.length}` : "0"}
          {reachable !== null && ` of ${reachable.toLocaleString("en")}`}
        </span>
        <span className="ui-spacer" />
        <Button size="sm" disabled={page === 1} onClick={() => setPage(page - 1)}>
          Previous
        </Button>
        <Button size="sm" disabled={!hasNext} onClick={() => setPage(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}
