import { useState } from "react";
import type { ReferenceNode } from "@/types/models";
import { Badge, Button, EmptyState, Select, Textarea } from "@/components/ui/Primitives";
import { referenceKey, splitReferenceKey } from "../reference/referenceData";
import type { Approach, Baseline } from "./controlsModel";
import { TIER_LABEL, TIERS, type Taxonomy, type Tier } from "./taxonomy";

/** CREF columns: each selection narrows the next tier. */
export function ResilienceView({
  baseline,
  taxonomy,
  readOnly,
  onChange,
}: {
  baseline: Baseline;
  taxonomy: Taxonomy;
  readOnly: boolean;
  onChange: (baseline: Baseline) => void;
}) {
  const [path, setPath] = useState<Partial<Record<Tier, string>>>({});
  const { resilience } = baseline;
  const chosen = new Map(resilience.selectedApproaches.map((item) => [item.approachId, item]));
  const update = (selectedApproaches: Approach[]) => onChange({ ...baseline, resilience: { ...resilience, selectedApproaches } });

  // Items of each tier reachable from the nearest selected ancestor.
  const columns = TIERS.filter((tier) => taxonomy.tiers[tier].length > 0).map((tier, at, tiers) => {
    let items = taxonomy.tiers[tier];
    for (const ancestor of tiers.slice(0, at).reverse()) {
      const from = path[ancestor];
      if (!from) continue;
      const reached = new Set([from]);
      for (const key of reached) for (const child of taxonomy.children(key)) reached.add(child);
      items = items.filter((node) => reached.has(referenceKey(node)));
      break;
    }
    return { tier, items };
  });
  const select = (tier: Tier, key: string) => {
    const kept = Object.fromEntries(TIERS.slice(0, TIERS.indexOf(tier)).map((name) => [name, path[name]]));
    setPath({ ...kept, [tier]: path[tier] === key && tier !== "approach" ? undefined : key });
  };

  const active = path.approach ? taxonomy.find(path.approach) : undefined;
  const entry = active && chosen.get(active.externalId);
  const id = (key?: string) => (key ? splitReferenceKey(key).externalId : "");
  const techniques = active ? taxonomy.parents(referenceKey(active)) : [];
  const principlesOf = (technique?: string) => (technique ? taxonomy.parents(technique) : []);
  const add = (node: ReferenceNode) => {
    const technique = path.technique && techniques.includes(path.technique) ? path.technique : techniques[0];
    const principles = principlesOf(technique);
    const principle = [path.structural, path.strategic].find((key) => key && principles.includes(key)) ?? principles[0];
    update([
      ...resilience.selectedApproaches,
      {
        approachId: node.externalId,
        approachName: node.name,
        principleId: id(principle),
        techniqueId: id(technique),
        strategy: "",
        implementation: "",
        rationale: "",
      },
    ]);
  };
  const edit = (patch: Partial<Approach>) =>
    update(resilience.selectedApproaches.map((item) => (item.approachId === active!.externalId ? { ...item, ...patch } : item)));
  const option = (key: string) => ({ value: id(key), label: `${id(key)} ${taxonomy.find(key)?.name ?? ""}` });
  const codes = (values: string[]) => (values.length > 0 ? values.join(", ") : "None");

  if (taxonomy.tiers.approach.length === 0)
    return <EmptyState title={taxonomy.isLoading ? "Loading" : "No CREF Approaches in imported Reference Data"} />;
  return (
    <div className="sa-columns" style={{ overflowX: "auto" }}>
      {columns.map(({ tier, items }) => (
        <div key={tier} className="sa-side" style={{ width: 232 }} role="listbox" aria-label={TIER_LABEL[tier]}>
          <div className="sa-group">
            <span>{TIER_LABEL[tier]}</span>
            <span className="ui-spacer" />
            {items.length}
          </div>
          {items.map((node) => {
            const key = referenceKey(node);
            return (
              <button key={key} type="button" role="option" className="sa-item" aria-selected={path[tier] === key} onClick={() => select(tier, key)}>
                <span className="sa-item-text">
                  <span>{node.name}</span>
                  <span className="ui-mono">{node.externalId}</span>
                </span>
                {tier === "approach" && chosen.has(node.externalId) && <Badge tone="accent">Selected</Badge>}
              </button>
            );
          })}
        </div>
      ))}
      <div className="sa-pane" style={{ minWidth: 300 }}>
        {active ? (
          <div className="sa-block">
            <div className="sa-title">
              <span className="ui-mono">
                {active.externalType} {active.externalId}
              </span>
              <h2>{active.name}</h2>
            </div>
            <dl className="ui-properties">
              <dt>CSA</dt>
              <dd className="ui-mono">{codes(taxonomy.mapped(path.approach!, "CSA"))}</dd>
              <dt>NIST Controls</dt>
              <dd className="ui-mono">{codes(taxonomy.mapped(path.approach!, "NIST_800_53_R5"))}</dd>
            </dl>
            {entry ? (
              <>
                <Select
                  label="Technique"
                  value={entry.techniqueId}
                  disabled={readOnly}
                  onChange={(event) =>
                    edit({ techniqueId: event.target.value, principleId: id(principlesOf(`CREF:${event.target.value}`)[0]) })
                  }
                  options={[...(entry.techniqueId ? [] : [{ value: "", label: "Null" }]), ...techniques.map(option)]}
                />
                <Select
                  label="Principle"
                  value={entry.principleId}
                  disabled={readOnly}
                  onChange={(event) => edit({ principleId: event.target.value })}
                  options={[...(entry.principleId ? [] : [{ value: "", label: "Null" }]), ...principlesOf(`CREF:${entry.techniqueId}`).map(option)]}
                />
                {(
                  [
                    ["strategy", "Strategy"],
                    ["implementation", "Implementation approach"],
                    ["rationale", "Rationale"],
                  ] as const
                ).map(([key, label]) => (
                  <Textarea
                    key={key}
                    label={label}
                    value={entry[key] ?? ""}
                    disabled={readOnly}
                    onChange={(event) => edit({ [key]: event.target.value })}
                  />
                ))}
                <div>
                  <Button
                    size="sm"
                    disabled={readOnly}
                    onClick={() => update(resilience.selectedApproaches.filter((item) => item.approachId !== active.externalId))}
                  >
                    Deselect Approach
                  </Button>
                </div>
              </>
            ) : (
              <div>
                <Button variant="primary" size="sm" disabled={readOnly} onClick={() => add(active)}>
                  Select Approach
                </Button>
              </div>
            )}
          </div>
        ) : (
          <EmptyState title="Select an Approach" />
        )}
        <div className="sa-block">
          <Textarea
            label="ResilienceRationale"
            value={resilience.rationale}
            disabled={readOnly}
            onChange={(event) => onChange({ ...baseline, resilience: { ...resilience, rationale: event.target.value } })}
          />
        </div>
      </div>
    </div>
  );
}
