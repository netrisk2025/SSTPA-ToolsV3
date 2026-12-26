import type { LossTreePayload, MetricDefinition } from "@/types/models";
import { Badge, Button, Disclosure, SegmentedControl } from "@/components/ui/Primitives";
import type { TreeFinding } from "./lossDraft";
import { meets } from "./lossPaths";
import { formatMetric } from "./TreeInspector";

const TONE = { ERROR: "error", WARNING: "warning", INFO: "info" } as const;

export function FindingsPanel({
  findings,
  open,
  onToggle,
  onSelect,
}: {
  findings: TreeFinding[];
  open: boolean;
  onToggle: (open: boolean) => void;
  onSelect: (hid: string) => void;
}) {
  const counts = (["ERROR", "WARNING", "INFO"] as const)
    .map((severity) => ({ severity, count: findings.filter((item) => item.severity === severity).length }))
    .filter((item) => item.count > 0);
  return (
    <div className="sa-findings">
      <Disclosure
        title="Validation Findings"
        count={findings.length}
        open={open}
        onToggle={onToggle}
        actions={counts.map(({ severity, count }) => (
          <Badge key={severity} tone={TONE[severity]}>
            {count} {severity}
          </Badge>
        ))}
      >
        {findings.length === 0 ? (
          <p className="ui-muted">None</p>
        ) : (
          <ul>
            {findings.map((finding, at) => (
              <li key={at}>
                <Badge tone={TONE[finding.severity]}>{finding.severity}</Badge>
                {finding.hid && (
                  <button type="button" className="ui-link ui-mono" onClick={() => onSelect(finding.hid)}>
                    {finding.hid.startsWith("$") ? "not yet committed" : finding.hid}
                  </button>
                )}
                <span>{finding.message}</span>
              </li>
            ))}
          </ul>
        )}
      </Disclosure>
    </div>
  );
}

export function CapacityBanner({ capacity }: { capacity: LossTreePayload["capacity"] | null }) {
  if (!capacity?.warnTriggered) return null;
  return (
    <div className={`ui-notice sa-banner ui-tone-${capacity.limitExceeded ? "error" : "warning"}`} role="alert">
      {capacity.message} {capacity.nodeCount.toLocaleString("en")} nodes, depth {capacity.depth}, width {capacity.width}.
    </div>
  );
}

export function MetricSummaryBar({
  definitions,
  root,
  mode,
  note,
  shown,
  onMode,
  onToggle,
  onDefine,
}: {
  definitions: MetricDefinition[];
  root: Record<string, number>;
  mode: "SCALAR" | "SCENARIO";
  /** Assumptions and enumeration limits of the current evaluation. */
  note: string;
  shown: string[];
  onMode: (mode: "SCALAR" | "SCENARIO") => void;
  onToggle: (metric: string) => void;
  onDefine: () => void;
}) {
  return (
    <>
      <div className="sa-metrics" role="group" aria-label="Root metrics">
        {definitions.length === 0 && (
          <Button size="sm" variant="ghost" onClick={onDefine}>
            Define Metrics
          </Button>
        )}
        {definitions.map((definition) => {
          const { metricName: name, acceptanceThreshold: threshold, thresholdDirection: direction } = definition;
          const value = root[name] as number | undefined;
          const pass = meets(definition, value);
          return (
            <button
              key={name}
              type="button"
              className="sa-metric"
              aria-pressed={shown.includes(name)}
              title="Show on cards"
              onClick={() => onToggle(name)}
            >
              <span>{name}</span>
              <span className="sa-metric-value">
                <strong>{value === undefined ? "Null" : formatMetric(value)}</strong>
                {threshold != null && direction && (
                  <span className="ui-muted">
                    {direction === "ABOVE" ? "≥" : "≤"} {formatMetric(threshold)}
                  </span>
                )}
                {pass !== undefined && <Badge tone={pass ? "success" : "error"}>{pass ? "Pass" : "Fail"}</Badge>}
              </span>
              {pass !== undefined && threshold! > 0 && (
                <progress aria-label={`${name} relative to threshold`} max={1} value={Math.min(1, Math.max(0, value! / threshold!))} />
              )}
            </button>
          );
        })}
      </div>
      {definitions.length > 0 && (
        <span title={note}>
          <SegmentedControl
            label="Metric analysis"
            size="sm"
            options={[
              { value: "SCALAR", label: "Scalar" },
              { value: "SCENARIO", label: "Scenario" },
            ]}
            value={mode}
            onChange={onMode}
          />
        </span>
      )}
      {note && <span className="ui-muted" style={{ maxWidth: 320 }}>{note}</span>}
    </>
  );
}
