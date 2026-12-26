import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import type { ControlsBaselineControl } from "@/types/models";
import { api } from "@/api/client";
import { Badge, Button, Checkbox, EmptyState } from "@/components/ui/Primitives";
import { errorText } from "../loss/support/toolSupport";
import { addCandidates, provenance, type Baseline } from "./controlsModel";
import type { Taxonomy } from "./taxonomy";

export function ExpansionView({
  baseline,
  soiHID,
  taxonomy,
  readOnly,
  onChange,
}: {
  baseline: Baseline;
  soiHID: string;
  taxonomy: Taxonomy;
  readOnly: boolean;
  onChange: (baseline: Baseline) => void;
}) {
  const csa = baseline.survivability.selectedCSA.map((item) => item.csaId);
  const approaches = baseline.resilience.selectedApproaches.map((item) => item.approachId);
  const inputs = [...csa, ...approaches].join(" ");
  const [result, setResult] = useState<{ inputs: string; controls: ControlsBaselineControl[] } | null>(null);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const expand = useMutation({
    mutationFn: () => api.controls.expand({ soiHID, selectedCSA: csa, selectedApproaches: approaches }),
    onSuccess: ({ controls }) => {
      setResult({ inputs, controls });
      setExcluded(new Set());
    },
  });
  const existing = new Map(baseline.controls.map((control) => [control.controlId, control]));
  /** Present with every source this expansion attributes to it. */
  const complete = (control: ControlsBaselineControl) => {
    const known = existing.get(control.controlId);
    return Boolean(known) && provenance(control).every((item) => provenance(known!).includes(item));
  };
  const candidates = result?.controls ?? [];
  const pending = candidates.filter((control) => !complete(control) && !excluded.has(control.controlId));
  const names = (ids: string[], framework: string) =>
    ids.map((id) => `${id} ${taxonomy.find(`${framework}:${id}`)?.name ?? ""}`.trim()).join(", ") || "None";
  return (
    <div className="sa-pane" style={{ overflow: "hidden" }}>
      <div className="sa-block" style={{ flex: "none" }}>
        <dl className="ui-properties">
          <dt>CSA</dt>
          <dd>{names(csa, "CSA")}</dd>
          <dt>Approaches</dt>
          <dd>{names(approaches, "CREF")}</dd>
        </dl>
        <div className="sa-row">
          <Button variant="primary" size="sm" disabled={!inputs} busy={expand.isPending} onClick={() => expand.mutate()}>
            Expand to NIST Controls
          </Button>
          <Button size="sm" disabled={readOnly || pending.length === 0} onClick={() => onChange(addCandidates(baseline, pending))}>
            Add {pending.length} to Baseline
          </Button>
          {result && result.inputs !== inputs && <Badge tone="warning">Selections changed since expansion</Badge>}
        </div>
        {expand.error && (
          <p className="ui-notice ui-tone-error" role="alert">
            {errorText(expand.error)}
          </p>
        )}
      </div>
      {candidates.length === 0 ? (
        <EmptyState title={result ? "No mapped NIST controls" : inputs ? "Not expanded" : "Select CSA or CREF Approaches first"} />
      ) : (
        <div className="ui-table-wrap" style={{ flex: 1, minHeight: 0 }}>
          <table className="ui-table">
            <thead>
              <tr>
                <th aria-label="Include" />
                {["Control ID", "Control Name", "Sources", "Provenance", "Baseline"].map((name) => (
                  <th key={name} scope="col">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {candidates.map((control) => {
                const done = complete(control);
                const id = control.controlId;
                return (
                  <tr key={id}>
                    <td>
                      <Checkbox
                        label=""
                        aria-label={`Include ${id}`}
                        checked={done || !excluded.has(id)}
                        disabled={done || readOnly}
                        onChange={(on) => {
                          const next = new Set(excluded);
                          if (on) next.delete(id);
                          else next.add(id);
                          setExcluded(next);
                        }}
                      />
                    </td>
                    <td className="ui-mono">{id}</td>
                    <td>{control.controlName}</td>
                    <td>
                      <span className="sa-pills">
                        {control.sources.map((source) => (
                          <Badge key={source}>{source}</Badge>
                        ))}
                      </span>
                    </td>
                    <td className="ui-mono">{provenance(control).join(", ")}</td>
                    <td>{done ? "In baseline" : existing.has(id) ? "Adds provenance" : "New"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
