import { X } from "lucide-react";
import { useState } from "react";
import type { CoreNode } from "@/types/models";
import { Badge, Checkbox, EmptyState, IconButton, Select, Textarea } from "@/components/ui/Primitives";
import type { GraphIndex } from "../loss/support/graph";
import { referenceKey } from "../reference/referenceData";
import type { Attribute, Baseline } from "./controlsModel";
import type { Taxonomy } from "./taxonomy";

const LINKS = [
  ["relatedAssetHIDs", "Assets", "Asset"],
  ["relatedLossHIDs", "Losses", "Loss"],
  ["relatedControlHIDs", "SecurityControls", "SecurityControl"],
] as const;

export function SurvivabilityView({
  baseline,
  taxonomy,
  live,
  readOnly,
  onChange,
  onOpenNode,
}: {
  baseline: Baseline;
  taxonomy: Taxonomy;
  live: GraphIndex;
  readOnly: boolean;
  onChange: (baseline: Baseline) => void;
  onOpenNode?: (hid: string) => void;
}) {
  const { survivability } = baseline;
  const [active, setActive] = useState(survivability.selectedCSA[0]?.csaId ?? taxonomy.csa[0]?.externalId ?? "");
  const chosen = new Map(survivability.selectedCSA.map((item) => [item.csaId, item]));
  const update = (selectedCSA: Attribute[]) => onChange({ ...baseline, survivability: { ...survivability, selectedCSA } });
  const toggle = (csaId: string, csaName: string, on: boolean) => {
    setActive(csaId);
    update(
      on
        ? [
            ...survivability.selectedCSA,
            { csaId, csaName, applicability: "", implementation: "", relatedAssetHIDs: [], relatedLossHIDs: [], relatedControlHIDs: [] },
          ].sort((a, b) => a.csaId.localeCompare(b.csaId, "en", { numeric: true }))
        : survivability.selectedCSA.filter((item) => item.csaId !== csaId),
    );
  };
  const node = taxonomy.csa.find((item) => item.externalId === active);
  const entry = chosen.get(active);
  const edit = (patch: Partial<Attribute>) =>
    update(survivability.selectedCSA.map((item) => (item.csaId === active ? { ...item, ...patch } : item)));
  if (taxonomy.csa.length === 0) return <EmptyState title={taxonomy.isLoading ? "Loading" : "No CSA in imported Reference Data"} />;
  const label = (item: CoreNode) => ({ value: item.hid, label: `${item.hid} ${item.name}` });
  return (
    <div className="sa-columns">
      <div className="sa-side sa-wide" aria-label="Cyber Survivability Attributes">
        <div className="sa-group">
          <span>CSA</span>
          <span className="ui-spacer" />
          {chosen.size} of {taxonomy.csa.length}
        </div>
        {taxonomy.csa.map((item) => (
          <div key={item.externalId} className="sa-tree-row">
            <span style={{ display: "flex", alignItems: "center", paddingLeft: 12, borderBottom: "1px solid var(--hairline)" }}>
              <Checkbox
                label=""
                aria-label={`Select ${item.externalId}`}
                checked={chosen.has(item.externalId)}
                disabled={readOnly}
                onChange={(on) => toggle(item.externalId, item.name, on)}
              />
            </span>
            <button type="button" className="sa-item" aria-current={active === item.externalId} onClick={() => setActive(item.externalId)}>
              <span className="sa-item-text">
                <span>{item.name}</span>
                <span className="ui-mono">{item.externalId}</span>
              </span>
            </button>
          </div>
        ))}
      </div>
      <div className="sa-pane">
        {node && (
          <div className="sa-block">
            <div className="sa-title">
              <span className="ui-mono">{node.externalId}</span>
              <h2>{node.name}</h2>
            </div>
            <dl className="ui-properties">
              <dt>Approaches</dt>
              <dd>
                {taxonomy
                  .approachesOf(referenceKey(node))
                  .map((item) => `${item.externalId} ${item.name}`)
                  .join(", ") || "None"}
              </dd>
              <dt>NIST Controls</dt>
              <dd className="ui-mono">{taxonomy.mapped(referenceKey(node), "NIST_800_53_R5").join(", ") || "None"}</dd>
            </dl>
            {entry ? (
              <>
                <Textarea
                  label="Applicability"
                  value={entry.applicability ?? ""}
                  disabled={readOnly}
                  onChange={(event) => edit({ applicability: event.target.value })}
                />
                <Textarea
                  label="Implementation"
                  value={entry.implementation ?? ""}
                  disabled={readOnly}
                  onChange={(event) => edit({ implementation: event.target.value })}
                />
                <div className="sa-grid-3">
                  {LINKS.map(([key, title, type]) => {
                    const hids = entry[key] ?? [];
                    const available = live.list(type).filter((item) => !hids.includes(item.hid));
                    return (
                      <div key={key}>
                        <Select
                          label={title}
                          value=""
                          disabled={readOnly || available.length === 0}
                          onChange={(event) => event.target.value && edit({ [key]: [...hids, event.target.value] })}
                          options={[{ value: "", label: available.length > 0 ? "Add" : "None available" }, ...available.map(label)]}
                        />
                        <ul className="sa-list">
                          {hids.map((hid) => (
                            <li key={hid}>
                              {live.node(hid) ? (
                                <button type="button" className="ui-link" disabled={!onOpenNode} onClick={() => onOpenNode?.(hid)}>
                                  <span className="ui-mono">{hid}</span> {live.node(hid)!.name}
                                </button>
                              ) : (
                                <Badge tone="error">{hid} no longer exists</Badge>
                              )}
                              {!readOnly && (
                                <IconButton icon={X} label={`Remove ${hid}`} onClick={() => edit({ [key]: hids.filter((item) => item !== hid) })} />
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              <p className="ui-muted">Not selected for this baseline</p>
            )}
          </div>
        )}
        <div className="sa-block">
          <Textarea
            label="SurvivabilityRationale"
            value={survivability.rationale}
            disabled={readOnly}
            onChange={(event) => onChange({ ...baseline, survivability: { ...survivability, rationale: event.target.value } })}
          />
        </div>
      </div>
    </div>
  );
}
