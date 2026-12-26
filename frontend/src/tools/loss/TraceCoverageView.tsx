import { Badge, Button, Checkbox, EmptyState } from "@/components/ui/Primitives";
import { NODE_SCHEMA } from "@/domain/schema";
import { useState } from "react";
import { isCurrentTrace, prop } from "./support/graph";
import { cellKey, type TraceCoverage } from "./lossTrace";

const LEVEL = {
  none: { tone: "error", label: "No Trace Data" },
  partial: { tone: "warning", label: "Partial Coverage" },
  full: { tone: "success", label: "Full Coverage" },
} as const;

export function TraceCoverageView({
  coverage,
  busy,
  onProceed,
  onLaunchTrace,
  onOpenNode,
}: {
  coverage: TraceCoverage;
  busy: boolean;
  onProceed: () => void;
  onLaunchTrace?: () => void;
  onOpenNode?: (hid: string) => void;
}) {
  const [tracedOnly, setTracedOnly] = useState(false);
  const { states, cells, covered, traced, level } = coverage;
  const entities = tracedOnly ? coverage.entities.filter((node) => traced.has(node.hid)) : coverage.entities;
  const header = (hid: string, name: string) => (
    <button type="button" className="ui-link" disabled={!onOpenNode} onClick={() => onOpenNode?.(hid)}>
      <span className="ui-mono">{hid}</span> {name}
    </button>
  );
  return (
    <div className="sa-pane" style={{ overflow: "hidden" }}>
      <div className="sa-bar">
        <Badge tone={LEVEL[level].tone}>{LEVEL[level].label}</Badge>
        <span>
          {covered.size} of {states.length} States covered
        </span>
        <span>{traced.size} traced entities</span>
        <Checkbox label="Traced only" checked={tracedOnly} onChange={setTracedOnly} />
        <span className="ui-spacer" />
        {onLaunchTrace && (
          <Button size="sm" onClick={onLaunchTrace}>
            Launch Trace Tool
          </Button>
        )}
        <Button
          size="sm"
          variant="primary"
          disabled={level === "none"}
          title={level === "none" ? "Requires at least one State with a CURRENT trace" : undefined}
          busy={busy}
          onClick={onProceed}
        >
          Proceed to Tree Construction
        </Button>
      </div>
      {states.length === 0 ? (
        <EmptyState title={coverage.environment ? `No State is VALID_IN ${coverage.environment.hid}` : "Loss has no Environment"} />
      ) : (
        <div className="ui-table-wrap" style={{ flex: 1, minHeight: 0 }}>
          <table className="ui-table sa-matrix">
            <thead>
              <tr>
                <th scope="col">Entity</th>
                {states.map((state) => (
                  <th key={state.hid} scope="col">
                    {typeof state.properties.StateSequence === "number" && <span className="ui-count">{state.properties.StateSequence}</span>}{" "}
                    {header(state.hid, state.name)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {entities.map((entity) => (
                <tr key={entity.hid}>
                  <th scope="row">
                    <span className="ui-muted ui-mono">{NODE_SCHEMA[entity.label].stereotype}</span> {header(entity.hid, entity.name)}
                  </th>
                  {states.map((state) => {
                    const links = cells.get(cellKey(entity.hid, state.hid)) ?? [];
                    return (
                      <td key={state.hid}>
                        <span className="sa-pills">
                          {links.map((edge) => (
                            <Badge key={edge.id} mono tone={isCurrentTrace(edge) ? "success" : "neutral"} outline={!isCurrentTrace(edge)}>
                              {isCurrentTrace(edge) ? edge.type : `${edge.type} ${prop(edge, "TraceStatus")}`}
                            </Badge>
                          ))}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
