import { Plus, X } from "lucide-react";
import type { CoreNode } from "@/types/models";
import { Button, EmptyState, IconButton, Input, Select, Textarea } from "@/components/ui/Primitives";
import { compareHid, connectorStereotype, HidLink, Section, type GraphIndex } from "../assets/toolkit";
import {
  EVIDENCE_LABELS,
  canLink,
  gsnLabel,
  GSN_TYPES,
  gsnType,
  isStaged,
  linkProblem,
  pathToRoot,
  statementKey,
  statementOf,
  visibleIds,
  type Argument,
  type GsnType,
} from "./argumentDraft";

export interface ArgumentInspectorProps {
  argument: Argument;
  index: GraphIndex;
  /** Node HID or relationship id. */
  selected: string | null;
  readOnly: boolean;
  onSelect: (id: string) => void;
  onEdit: (hid: string, key: string, value: unknown) => void;
  onAdd: (parent: CoreNode, type: GsnType) => void;
  onLink: (source: CoreNode, target: CoreNode) => void;
  onUnlink: (id: string) => void;
  onDelete: (hid: string) => void;
  onOpenNode?: (hid: string) => void;
}

export function ArgumentInspector(props: ArgumentInspectorProps) {
  const { argument, selected, readOnly, onUnlink } = props;
  const node = argument.nodes.find((item) => item.hid === selected);
  const edge = argument.edges.find((item) => item.id === selected);
  if (node) return <NodeInspector {...props} node={node} />;
  if (edge) {
    const ids = visibleIds(argument.nodes);
    return (
      <Section title="Connector">
        <div className="tk-stack">
          <dl className="ui-properties">
            <dt>Type</dt>
            <dd className="ui-mono">{connectorStereotype(edge.type, edge.sourceLabel, edge.targetLabel)}</dd>
            <dt>Source</dt>
            <dd>{ids.get(edge.sourceHID)}</dd>
            <dt>Target</dt>
            <dd>{ids.get(edge.targetHID)}</dd>
          </dl>
          <div>
            <Button size="sm" disabled={readOnly} onClick={() => onUnlink(edge.id)}>
              Remove Connector
            </Button>
          </div>
        </div>
      </Section>
    );
  }
  return <EmptyState title="Select a node or connector" />;
}

function NodeInspector({ argument, index, node, readOnly, onSelect, onEdit, onAdd, onLink, onUnlink, onDelete, onOpenNode }: ArgumentInspectorProps & { node: CoreNode }) {
  const ids = visibleIds(argument.nodes);
  const key = statementKey(node.label);
  const path = pathToRoot(argument, node.hid);
  const outgoing = argument.edges.filter((edge) => edge.sourceHID === node.hid);
  const isRoot = node.hid === argument.rootGoal.hid;
  const linkable = argument.nodes.filter((target) => linkProblem(argument, node, target) === null);
  const addable = GSN_TYPES.filter((type) => canLink(node.label, gsnLabel(type)));
  // Evidence and Environments come from the whole SoI.
  const external = (labels: readonly CoreNode["label"][]) =>
    labels
      .flatMap((label) => index.list(label))
      .filter((target) => linkProblem(argument, node, target) === null)
      .sort((a, b) => compareHid(a.hid, b.hid));
  const evidence = node.label === "GsnSolution" ? external(EVIDENCE_LABELS) : [];
  const environments = node.label === "GsnContext" ? external(["Environment"]) : [];
  const names = new Map([...argument.nodes, ...argument.evidence].map((item) => [item.hid, item.name]));

  const linkSelect = (label: string, options: CoreNode[], text: (target: CoreNode) => string) => (
    <Select
      label={label}
      value=""
      disabled={readOnly || options.length === 0}
      options={[{ value: "", label: options.length > 0 ? "Select" : "None available" }, ...options.map((target) => ({ value: target.hid, label: text(target) }))]}
      onChange={(event) => {
        const target = options.find((item) => item.hid === event.target.value);
        if (target) onLink(node, target);
      }}
    />
  );
  return (
    <>
      <Section title={`${ids.get(node.hid)} ${gsnType(node.label)}`}>
        <div className="tk-stack">
          <Textarea
            label={key}
            rows={4}
            value={statementOf(node)}
            disabled={readOnly}
            error={statementOf(node).trim() ? null : "Required"}
            onChange={(event) => onEdit(node.hid, key, event.target.value)}
          />
          <Input label="Name" value={node.name} disabled={readOnly} error={node.name.trim() ? null : "Required"} onChange={(event) => onEdit(node.hid, "Name", event.target.value)} />
          {!isStaged(node.hid) && (
            <dl className="ui-properties">
              <dt>HID</dt>
              <dd>
                <HidLink hid={node.hid} onOpen={onOpenNode} />
              </dd>
              <dt>uuid</dt>
              <dd className="ui-mono">{node.uuid}</dd>
              <dt>Owner</dt>
              <dd>{node.owner}</dd>
            </dl>
          )}
        </div>
      </Section>
      <Section title="Path to Root">
        {path ? (
          <div className="gk-path">
            {path.map((hid) => (
              <button key={hid} type="button" title={names.get(hid)} onClick={() => onSelect(hid)}>
                {ids.get(hid)}
              </button>
            ))}
          </div>
        ) : (
          <EmptyState title="Unreachable from the root Goal" />
        )}
      </Section>
      {(addable.length > 0 || node.label === "GsnSolution" || node.label === "GsnContext") && (
        <Section title="Connectors" count={outgoing.length}>
          <div className="tk-stack">
            {outgoing.length > 0 && (
              <div>
                {outgoing.map((edge) => (
                  <div key={edge.id} className="gk-row">
                    {edge.targetLabel.startsWith("Gsn") ? (
                      <Button size="sm" variant="ghost" onClick={() => onSelect(edge.targetHID)}>
                        {ids.get(edge.targetHID) ?? edge.targetHID}
                      </Button>
                    ) : (
                      <HidLink hid={edge.targetHID} onOpen={onOpenNode} />
                    )}
                    <span>{names.get(edge.targetHID) ?? index.get(edge.targetHID)?.name}</span>
                    <IconButton icon={X} label={`Remove connector to ${edge.targetHID}`} disabled={readOnly} onClick={() => onUnlink(edge.id)} />
                  </div>
                ))}
              </div>
            )}
            {addable.length > 0 && (
              <>
                <div className="tk-inline">
                  {addable.map((type) => (
                    <Button key={type} size="sm" icon={Plus} disabled={readOnly} onClick={() => onAdd(node, type)}>
                      {type}
                    </Button>
                  ))}
                </div>
                {linkSelect("Link existing", linkable, (target) => `${ids.get(target.hid)} ${statementOf(target) || target.name}`)}
              </>
            )}
            {node.label === "GsnSolution" && linkSelect("Attach evidence", evidence, (target) => `${target.label} ${target.hid} ${target.name}`)}
            {node.label === "GsnContext" && linkSelect("Attach Environment", environments, (target) => `${target.hid} ${target.name}`)}
          </div>
        </Section>
      )}
      {!isRoot && (
        <Section title="Remove">
          <Button size="sm" variant="danger" disabled={readOnly} onClick={() => onDelete(node.hid)}>
            Delete {gsnType(node.label)}
          </Button>
        </Section>
      )}
    </>
  );
}
