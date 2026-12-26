import { useMutation } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useState } from "react";
import type { ControlsBaselineControl, ImpactLevel } from "@/types/models";
import { api } from "@/api/client";
import { Badge, Button, IconButton, Input, SegmentedControl, Select, Textarea } from "@/components/ui/Primitives";
import { errorText } from "../loss/support/toolSupport";
import { applyGenerated, generateRequest, SOURCES, type Baseline, type MergeResult } from "./controlsModel";
import type { Taxonomy } from "./taxonomy";

const LEVELS: ImpactLevel[] = ["NONE", "LOW", "MODERATE", "HIGH"];
const AXES = [
  ["confidentiality", "ConfidentialityImpact"],
  ["integrity", "IntegrityImpact"],
  ["availability", "AvailabilityImpact"],
] as const;

export function CategorizationView({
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
  const { categorization, overlays } = baseline;
  const [overlay, setOverlay] = useState("");
  const [result, setResult] = useState<Pick<MergeResult, "added" | "removed"> & { controls: ControlsBaselineControl[]; categorized: boolean } | null>(null);
  const generate = useMutation({
    mutationFn: () => api.controls.generate(generateRequest(baseline, soiHID)),
    onSuccess: ({ controls }) => {
      const merged = applyGenerated(baseline, controls);
      setResult({
        added: merged.added,
        removed: merged.removed,
        controls,
        categorized: AXES.some(([axis]) => categorization[axis] !== "NONE"),
      });
      onChange(merged.baseline);
    },
  });
  const addOverlay = (id: string) => {
    const value = id.trim();
    if (value && !overlays.ids.includes(value)) onChange({ ...baseline, overlays: { ...overlays, ids: [...overlays.ids, value] } });
    setOverlay("");
  };
  const count = (source: string) => result?.controls.filter((control) => control.sources.includes(source)).length ?? 0;
  const list = (ids: string[]) => (ids.length > 0 ? ids.join(", ") : "None");
  return (
    <div className="sa-pane">
      <section className="sa-block" aria-label="Categorization">
        <h2>Categorization</h2>
        <div className="sa-grid-3">
          {AXES.map(([axis, property]) => (
            <div key={axis} className="ui-field" style={{ alignItems: "flex-start" }}>
              <span className="ui-label">{property}</span>
              <SegmentedControl
                label={property}
                size="sm"
                disabled={readOnly}
                options={LEVELS.map((level) => ({ value: level, label: level }))}
                value={categorization[axis]}
                onChange={(level) => onChange({ ...baseline, categorization: { ...categorization, [axis]: level } })}
              />
            </div>
          ))}
        </div>
        <Textarea
          label="CategorizationRationale"
          value={categorization.rationale}
          disabled={readOnly}
          onChange={(event) => onChange({ ...baseline, categorization: { ...categorization, rationale: event.target.value } })}
        />
      </section>
      <section className="sa-block" aria-label="Overlays">
        <h2>Overlays</h2>
        <div className="sa-row">
          {taxonomy.overlays.length > 0 ? (
            <Select
              aria-label="Overlay"
              value=""
              disabled={readOnly}
              onChange={(event) => addOverlay(event.target.value)}
              options={[
                { value: "", label: "Add overlay" },
                ...taxonomy.overlays
                  .filter((node) => !overlays.ids.includes(node.externalId))
                  .map((node) => ({ value: node.externalId, label: `${node.externalId} ${node.name}` })),
              ]}
            />
          ) : (
            <>
              <Input
                label="Overlay ExternalID"
                hint="No overlay items in imported Reference Data"
                value={overlay}
                disabled={readOnly}
                onChange={(event) => setOverlay(event.target.value)}
                onKeyDown={(event) => event.key === "Enter" && addOverlay(overlay)}
              />
              <Button size="sm" disabled={readOnly || !overlay.trim()} onClick={() => addOverlay(overlay)}>
                Add
              </Button>
            </>
          )}
        </div>
        {overlays.ids.length > 0 && (
          <ul className="sa-list">
            {overlays.ids.map((id) => (
              <li key={id}>
                <span className="ui-mono">{id}</span>
                {!readOnly && (
                  <IconButton
                    icon={X}
                    label={`Remove ${id}`}
                    onClick={() => onChange({ ...baseline, overlays: { ...overlays, ids: overlays.ids.filter((item) => item !== id) } })}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
        <Textarea
          label="OverlayRationale"
          value={overlays.rationale}
          disabled={readOnly}
          onChange={(event) => onChange({ ...baseline, overlays: { ...overlays, rationale: event.target.value } })}
        />
      </section>
      <section className="sa-block" aria-label="Baseline generation">
        <h2>Baseline</h2>
        <dl className="ui-properties">
          <dt>Overlays</dt>
          <dd>{overlays.ids.length}</dd>
          <dt>CSA</dt>
          <dd>{baseline.survivability.selectedCSA.length}</dd>
          <dt>Approaches</dt>
          <dd>{baseline.resilience.selectedApproaches.length}</dd>
          <dt>Controls in baseline</dt>
          <dd>{baseline.controls.length}</dd>
        </dl>
        <div>
          <Button variant="primary" disabled={readOnly} busy={generate.isPending} onClick={() => generate.mutate()}>
            Generate CNSSI 1253 / Union Baseline
          </Button>
        </div>
        {generate.error && (
          <p className="ui-notice ui-tone-error" role="alert">
            {errorText(generate.error)}
          </p>
        )}
        {result && (
          <>
            <div className="sa-pills" role="status">
              {SOURCES.map((source) => (
                <Badge key={source}>
                  {source} {count(source)}
                </Badge>
              ))}
            </div>
            {result.categorized && count("CNSSI1253") === 0 && (
              <p className="ui-notice ui-tone-warning">
                No CNSSI 1253 control was allocated for these impacts. The imported CNSSI 1253 Reference Data has no allocation the service can read.
              </p>
            )}
            <dl className="ui-properties">
              <dt>Added</dt>
              <dd className="ui-mono">{list(result.added)}</dd>
              <dt>Removed</dt>
              <dd className="ui-mono">{list(result.removed)}</dd>
            </dl>
          </>
        )}
      </section>
    </div>
  );
}
