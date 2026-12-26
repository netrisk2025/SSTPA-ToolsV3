import { Plus, Trash2, X } from "lucide-react";
import type { CoreNode, CoreRelationship } from "@/types/models";
import { Badge, Button, Checkbox, EmptyState, IconButton, Input, Select, Textarea } from "@/components/ui/Primitives";
import { NODE_SCHEMA } from "@/domain/schema";
import { ENTITY_LABELS, isDraftId, prop, readMetrics, type GraphIndex } from "../loss/support/graph";
import { MetricsEditor } from "../loss/support/MetricsEditor";
import { applicableMetrics, attackWarnings, childrenOf, LEVELS, levelOf, parentError, parentOf } from "./attackModel";

export interface AttackDetailProps {
  attack: CoreNode | null;
  view: GraphIndex;
  readOnly: boolean;
  onEdit: (hid: string, properties: Record<string, unknown>) => void;
  onLink: (hid: string, type: string, target: string) => void;
  onUnlink: (edge: CoreRelationship) => void;
  onParent: (hid: string, parent: string | null) => void;
  onDelete: (attack: CoreNode) => void;
  onCreateHazard?: () => void;
  onSelectAttack: (hid: string) => void;
  onOpenNode?: (hid: string) => void;
}

const idText = (hid: string) => (isDraftId(hid) ? "not yet committed" : hid);

export function AttackDetail(props: AttackDetailProps) {
  const { attack, view, readOnly, onEdit, onLink, onUnlink, onParent, onDelete, onCreateHazard, onSelectAttack, onOpenNode } = props;
  if (!attack) return <EmptyState title="Select an Attack" />;
  const edit = (key: string, value: unknown) => onEdit(attack.hid, { [key]: value });
  const exploits = view.out(attack.hid, "EXPLOITS");
  const targets = view.out(attack.hid, "TARGETS_LOSS");
  const blockers = view.in(attack.hid, "BLOCKS");
  const hazards = view.in(attack.hid, "USES_ATTACK");
  const parent = parentOf(view, attack.hid);
  const children = childrenOf(view, attack.hid);
  const parents = view.list("Attack").filter((node) => node.hid !== attack.hid && !parentError(attack, node));
  const nonTerminal = view.out(attack.hid, "AT_RELATES_TO").length > 0;
  const entities = view.list(...ENTITY_LABELS).filter((node) => !exploits.some((edge) => edge.targetHID === node.hid));
  const losses = view.list("Loss").filter((node) => !targets.some((edge) => edge.targetHID === node.hid));
  const warnings = attackWarnings(view, attack);
  const nodeLink = (hid: string) =>
    isDraftId(hid) ? (
      <span className="sa-row">
        <Badge outline>not yet committed</Badge>
        <span>{view.node(hid)?.name}</span>
      </span>
    ) : (
      <button type="button" className="ui-link" onClick={() => onOpenNode?.(hid)} disabled={!onOpenNode}>
        <span className="ui-mono">{hid}</span> {view.node(hid)?.name}
      </button>
    );
  const links = (edges: CoreRelationship[]) => (
    <ul className="sa-list">
      {edges.map((edge) => (
        <li key={edge.id}>
          {nodeLink(edge.targetHID)}
          <span className="ui-spacer" />
          {!readOnly && <IconButton icon={X} label={`Remove ${edge.type} ${edge.targetHID}`} onClick={() => onUnlink(edge)} />}
        </li>
      ))}
    </ul>
  );
  const add = (label: string, options: CoreNode[], onAdd: (hid: string) => void) => (
    <Select
      aria-label={label}
      value=""
      disabled={readOnly || options.length === 0}
      onChange={(event) => event.target.value && onAdd(event.target.value)}
      options={[{ value: "", label }, ...options.map((node) => ({ value: node.hid, label: `${idText(node.hid)} ${node.name}` }))]}
    />
  );

  return (
    <>
      <div className="sa-title">
        <span className="ui-mono">{NODE_SCHEMA.Attack.stereotype}</span>
        <h2>{attack.name || "Unnamed"}</h2>
        <Badge mono outline={isDraftId(attack.hid)}>
          {idText(attack.hid)}
        </Badge>
      </div>
      {warnings.length > 0 && (
        <div className="ui-notice ui-tone-warning">
          <ul className="sa-list">
            {warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </div>
      )}
      <section className="sa-section sa-form">
        <h3>Identity</h3>
        <Input
          label="Name"
          value={attack.name}
          disabled={readOnly}
          error={attack.name.trim() ? null : "Name required"}
          onChange={(event) => edit("Name", event.target.value)}
        />
        <Textarea
          label="ShortDescription"
          value={attack.shortDescription ?? ""}
          maxLength={500}
          disabled={readOnly}
          onChange={(event) => edit("ShortDescription", event.target.value || null)}
        />
        <Textarea
          label="LongDescription"
          value={attack.longDescription ?? ""}
          disabled={readOnly}
          onChange={(event) => edit("LongDescription", event.target.value || null)}
        />
      </section>
      <section className="sa-section sa-form">
        <h3>Classification</h3>
        <Select
          label="AttackLevel"
          value={levelOf(attack)}
          disabled={readOnly}
          onChange={(event) => edit("AttackLevel", event.target.value)}
          options={LEVELS.map((value) => ({ value, label: value }))}
          error={
            parent && parentError(attack, parent)
              ? parentError(attack, parent)
              : (children.map((child) => parentError(child, attack)).find(Boolean) ?? null)
          }
        />
        <Select
          label="AttackEventKind"
          value={prop(attack, "AttackEventKind") || "hostile"}
          disabled={readOnly}
          onChange={(event) => edit("AttackEventKind", event.target.value)}
          options={["hostile", "stochastic"].map((value) => ({ value, label: value }))}
        />
        <Checkbox
          label="IsRVCandidate"
          checked={attack.properties.IsRVCandidate === true}
          disabled={readOnly}
          onChange={(checked) => edit("IsRVCandidate", checked)}
        />
      </section>
      <section className="sa-section">
        <h3>Reference</h3>
        <dl className="ui-properties ui-selectable">
          {["ReferenceFramework", "ReferenceID", "ReferenceURL"].map((key) => (
            <div key={key} style={{ display: "contents" }}>
              <dt>{key}</dt>
              <dd>{prop(attack, key) || "Null"}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="sa-section">
        <h3>MetricsJSON</h3>
        {nonTerminal && <p className="ui-muted">Read-only: not terminal in an Attack Tree</p>}
        <MetricsEditor
          key={attack.hid}
          value={readMetrics(attack)}
          names={[...applicableMetrics(view, attack.hid)]}
          disabled={readOnly || nonTerminal}
          onChange={(metrics) => edit("MetricsJSON", metrics)}
        />
      </section>
      <section className="sa-section sa-form">
        <h3 className="ui-mono">EXPLOITS</h3>
        {links(exploits)}
        {add("Add entity", entities, (hid) => onLink(attack.hid, "EXPLOITS", hid))}
      </section>
      <section className="sa-section">
        <h3 className="ui-mono">BLOCKS</h3>
        {blockers.length === 0 ? (
          <p className="ui-muted">None</p>
        ) : (
          <ul className="sa-list">
            {blockers.map((edge) => (
              <li key={edge.id}>{nodeLink(edge.sourceHID)}</li>
            ))}
          </ul>
        )}
      </section>
      <section className="sa-section sa-form">
        <h3 className="ui-mono">SUBORDINATE_TO</h3>
        <Select
          label="Parent"
          value={parent?.hid ?? ""}
          disabled={readOnly || (parents.length === 0 && !parent)}
          onChange={(event) => onParent(attack.hid, event.target.value || null)}
          options={[
            { value: "", label: "None" },
            ...(parent && !parents.includes(parent) ? [parent] : []).concat(parents).map((node) => ({
              value: node.hid,
              label: `${idText(node.hid)} ${node.name}`,
            })),
          ]}
        />
        {children.length > 0 && (
          <ul className="sa-list" aria-label="Subordinate attacks">
            {children.map((child) => (
              <li key={child.hid}>
                <button type="button" className="ui-link" onClick={() => onSelectAttack(child.hid)}>
                  <span className="ui-mono">{idText(child.hid)}</span> {child.name}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="sa-section sa-form">
        <h3 className="ui-mono">USES_ATTACK</h3>
        {hazards.length === 0 ? (
          <p className="ui-muted">None</p>
        ) : (
          <ul className="sa-list">
            {hazards.map((edge) => (
              <li key={edge.id}>
                {nodeLink(edge.sourceHID)}
                <span className="ui-spacer" />
                {!readOnly && (
                  <IconButton
                    icon={X}
                    label={isDraftId(edge.sourceHID) ? `Discard staged Hazard ${view.node(edge.sourceHID)?.name ?? ""}` : `Remove USES_ATTACK ${edge.sourceHID}`}
                    onClick={() => onUnlink(edge)}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
        {!readOnly && (
          <div>
            <Button
              size="sm"
              variant="ghost"
              icon={Plus}
              disabled={!onCreateHazard}
              title={onCreateHazard ? undefined : "SoI has no Environment"}
              onClick={onCreateHazard}
            >
              Create Hazard
            </Button>
          </div>
        )}
      </section>
      <section className="sa-section sa-form">
        <h3 className="ui-mono">TARGETS_LOSS</h3>
        {targets.length === 0 ? <p className="ui-muted">Applies to every Loss</p> : links(targets)}
        {add("Add Loss", losses, (hid) => onLink(attack.hid, "TARGETS_LOSS", hid))}
      </section>
      {!readOnly && (
        <section className="sa-section">
          <Button size="sm" variant="danger" icon={Trash2} onClick={() => onDelete(attack)}>
            {isDraftId(attack.hid) ? "Discard" : "Delete"}
          </Button>
        </section>
      )}
    </>
  );
}
