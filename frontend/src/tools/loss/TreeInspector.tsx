import { ChevronDown, ChevronUp } from "lucide-react";
import type { LogicOperator, MetricDefinition } from "@/types/models";
import { Badge, Button, EmptyState, IconButton, SegmentedControl, Select } from "@/components/ui/Primitives";
import { NODE_SCHEMA, relationshipRule, relationshipStereotype } from "@/domain/schema";
import { isDraftId, prop, readMetrics } from "./support/graph";
import { MetricsEditor } from "./support/MetricsEditor";
import { residualStatus, type Selection } from "./TreeCanvas";
import {
  acceptsMetrics,
  DECISION_REASON,
  isProjected,
  isTailored,
  isTerminal,
  sequenceLength,
  type EdgeDecision,
  type LossDraft,
  type TreeEdge,
  type TreeModel,
} from "./lossDraft";

export interface TreeActions {
  select: (selection: Selection) => void;
  gate: (sourceHID: string, gate: LogicOperator) => void;
  move: (edge: TreeEdge, delta: -1 | 1) => void;
  ask: (edge: TreeEdge, decision: EdgeDecision) => void;
  clear: (edge: TreeEdge, decision: EdgeDecision) => void;
  remove: (edge: TreeEdge) => void;
  properties: (hid: string, properties: Record<string, unknown>) => void;
}

export function TreeInspector({
  model,
  draft,
  selection,
  metrics,
  definitions,
  readOnly,
  actions,
  onOpenNode,
}: {
  model: TreeModel;
  draft: LossDraft;
  selection: Selection;
  metrics: Map<string, Record<string, number>> | null;
  definitions: MetricDefinition[];
  readOnly: boolean;
  actions: TreeActions;
  onOpenNode?: (hid: string) => void;
}) {
  const edge = selection?.type === "edge" ? model.edges.find((item) => item.id === selection.id) : undefined;
  const node = selection?.type === "node" ? model.node(selection.id) : undefined;
  const link = (hid: string) => (
    <button type="button" className="ui-link" onClick={() => actions.select({ type: "node", id: hid })}>
      <span className="ui-mono">{isDraftId(hid) ? "not yet committed" : hid}</span> {model.node(hid)?.name}
    </button>
  );

  if (edge) {
    const { LogicOperator: operator, SANDSequence: sequence } = edge.properties as { LogicOperator: LogicOperator; SANDSequence?: number | null };
    const context = edge.targetLabel === "Environment";
    const projected = isProjected(edge);
    const tailored = isTailored(edge);
    const rule = relationshipRule(edge.type, edge.sourceLabel, edge.targetLabel);
    const derivedSibling = model.out(edge.sourceHID).some(isProjected);
    const decision = (key: EdgeDecision, set: string, unset: string) => (
      <div className="sa-row">
        {edge.properties[key] === true ? (
          <>
            <span style={{ flex: 1 }}>
              <Badge>{key}</Badge> {prop(edge, DECISION_REASON[key])}
            </span>
            {!readOnly && (
              <Button size="sm" onClick={() => actions.clear(edge, key)}>
                {unset}
              </Button>
            )}
          </>
        ) : (
          <Button size="sm" disabled={readOnly} onClick={() => actions.ask(edge, key)}>
            {set}
          </Button>
        )}
      </div>
    );
    return (
      <>
        <div className="sa-title">
          <span className="ui-mono">{edge.type}</span>
          <h2 className="ui-mono">{rule ? relationshipStereotype(rule, operator) : edge.type}</h2>
        </div>
        <section className="sa-section">
          <dl className="ui-properties">
            <dt>Source</dt>
            <dd>{link(edge.sourceHID)}</dd>
            <dt>Target</dt>
            <dd>{link(edge.targetHID)}</dd>
            <dt>LogicOperator</dt>
            <dd className="ui-mono">{operator}</dd>
            <dt>SANDSequence</dt>
            <dd>{sequence ?? "Null"}</dd>
          </dl>
        </section>
        {!context && !projected && (
          <>
            {!tailored && (
              <section className="sa-section sa-form">
                <h3>Sibling gate</h3>
                <SegmentedControl
                  label="Sibling gate"
                  size="sm"
                  disabled={readOnly}
                  options={(["AND", "OR", "SAND"] as const)
                    .filter((gate) => gate !== "AND" || edge.sourceLabel !== "Loss")
                    .map((gate) => ({ value: gate, label: gate, disabled: gate === "SAND" && derivedSibling }))}
                  value={operator}
                  onChange={(gate) => actions.gate(edge.sourceHID, gate)}
                />
                {operator === "SAND" && (
                  <div className="sa-row">
                    <span>
                      Order {Number(sequence) + 1} of {sequenceLength(draft, edge)}
                    </span>
                    <IconButton icon={ChevronUp} label="Earlier" disabled={readOnly || !sequence} onClick={() => actions.move(edge, -1)} />
                    <IconButton
                      icon={ChevronDown}
                      label="Later"
                      disabled={readOnly || Number(sequence) + 1 >= sequenceLength(draft, edge)}
                      onClick={() => actions.move(edge, 1)}
                    />
                  </div>
                )}
              </section>
            )}
            <section className="sa-section sa-form">
              <h3>Decisions</h3>
              {decision("TailoredOut", "Tailor Out", "Restore")}
              {edge.targetLabel === "Countermeasure" && decision("CompleteBlock", "Set CompleteBlock", "Remove CompleteBlock")}
              {edge.targetLabel === "Attack" &&
                (isTerminal(model.edges, edge.targetHID) || edge.properties.AllowedRV === true) &&
                decision("AllowedRV", "Mark as Allowed RV", "Withdraw")}
            </section>
          </>
        )}
        {context && <p className="ui-muted">Context precondition. Excluded from paths and metrics.</p>}
        {!readOnly && !context && (!projected || isDraftId(edge.targetHID)) && (
          <section className="sa-section">
            <Button size="sm" variant="danger" onClick={() => actions.remove(edge)}>
              Remove from tree
            </Button>
          </section>
        )}
      </>
    );
  }
  if (!node) return <EmptyState title="Select a node or connector" />;

  const staged = isDraftId(node.hid);
  const inputs = readMetrics(node);
  const leaf = acceptsMetrics(model, node);
  const values = metrics?.get(node.hid) ?? {};
  const residual = residualStatus(model, node);
  return (
    <>
      <div className="sa-title">
        <span className="ui-mono">{NODE_SCHEMA[node.label].stereotype}</span>
        <h2>{node.name || "Unnamed"}</h2>
        <span className="sa-pills">
          {staged && <Badge outline>not yet committed</Badge>}
          {residual && (
            <Badge tone={residual === "RV" ? "error" : "warning"} title={residual === "RV" ? "Unaddressed residual vulnerability" : "Allowed residual vulnerability"}>
              {residual}
            </Badge>
          )}
        </span>
      </div>
      <section className="sa-section">
        <h3>Node Properties</h3>
        <dl className="ui-properties ui-selectable">
          <dt>Node ID</dt>
          <dd className="ui-mono">{staged ? "not yet committed" : node.hid}</dd>
          <dt>Authoritative UUID</dt>
          <dd className="ui-mono">{node.uuid || "Null"}</dd>
          <dt>HID</dt>
          <dd className="ui-mono">{staged ? "not yet committed" : node.hid}</dd>
          <dt>Provenance</dt>
          <dd>
            {staged
              ? "Staged in this session"
              : [node.creator && `Created by ${node.creator}`, node.created?.slice(0, 10), node.owner && `Owner ${node.owner}`].filter(Boolean).join(", ") ||
                "Null"}
          </dd>
          <dt>ShortDescription</dt>
          <dd>{node.shortDescription || "Null"}</dd>
          {["AttackLevel", "StateSequence", "ReferenceFramework", "ReferenceID"].map(
            (key) =>
              prop(node, key) !== "" && (
                <div key={key} style={{ display: "contents" }}>
                  <dt>{key}</dt>
                  <dd>{prop(node, key)}</dd>
                </div>
              ),
          )}
        </dl>
        {onOpenNode && !staged && (
          <Button size="sm" variant="ghost" onClick={() => onOpenNode(node.hid)}>
            Open in Data Drawer
          </Button>
        )}
      </section>
      <section className="sa-section sa-form">
        <h3>{leaf ? "Leaf Attack Metrics" : "Attack Metrics"}</h3>
        {node.label === "Attack" && (
          <Select
            label="AttackEventKind"
            value={prop(node, "AttackEventKind") || "hostile"}
            disabled={readOnly || !leaf}
            options={["hostile", "stochastic"].map((value) => ({ value, label: value }))}
            onChange={(event) => actions.properties(node.hid, { AttackEventKind: event.target.value })}
          />
        )}
        {leaf ? (
          <MetricsEditor
            key={node.hid}
            value={inputs}
            names={definitions.map((definition) => definition.metricName)}
            disabled={readOnly}
            onChange={(value) => actions.properties(node.hid, { MetricsJSON: value })}
          />
        ) : (
          Object.keys(inputs).length > 0 && (
            <>
              <p className="ui-notice ui-tone-warning">Legacy inputs on a non-leaf node. Retained for review, ignored in calculations.</p>
              <dl className="ui-properties">
                {Object.entries(inputs).map(([name, value]) => (
                  <div key={name} style={{ display: "contents" }}>
                    <dt>{name}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </>
          )
        )}
        {definitions.length > 0 && Object.keys(values).length > 0 && (
          <dl className="ui-properties" aria-label="Computed metrics">
            {definitions.map(({ metricName }) => (
              <div key={metricName} style={{ display: "contents" }}>
                <dt>{metricName} computed</dt>
                <dd>{formatMetric(values[metricName])}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>
      {(["in", "out"] as const).map((direction) => {
        const edges = model[direction](node.hid);
        return (
          edges.length > 0 && (
            <section key={direction} className="sa-section">
              <h3>{direction === "in" ? "Parents" : "Children"}</h3>
              <ul className="sa-list">
                {edges.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="sa-pill"
                      aria-label={`Connector ${item.sourceHID} to ${item.targetHID}`}
                      onClick={() => actions.select({ type: "edge", id: item.id })}
                    >
                      {String(item.properties.LogicOperator)}
                    </button>
                    {link(direction === "in" ? item.sourceHID : item.targetHID)}
                    {isTailored(item) && <Badge>Tailored</Badge>}
                  </li>
                ))}
              </ul>
            </section>
          )
        );
      })}
    </>
  );
}

export const formatMetric = (value: number | undefined) =>
  value === undefined ? "" : value.toLocaleString("en", { maximumSignificantDigits: 8 });
