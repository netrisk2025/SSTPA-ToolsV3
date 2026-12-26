import { useMemo, useState } from "react";
import type { CoreNode, ModelLanguage } from "@/types/models";
import { useCapabilities, useModelText } from "@/api/queries";
import { ModelTextDialog } from "@/components/model/ModelTextPanel";
import { Button, Input, Modal, Select, Textarea } from "@/components/ui/Primitives";
import { attributeRows, connectorEdge, errorText, exportModelText, ModelDiagram, nodeSpec, notationOf, type SceneNode } from "../assets/toolkit";
import { gsnLabel, GSN_TYPES, statementKey, statementOf, type Argument, type GsnType, type TypeColors } from "./argumentDraft";
import "./goalkeeper.css";

const CHANNELS = [
  { key: "box", label: "Fill", token: () => "--diagram-box" },
  { key: "border", label: "Boundary", token: (type: GsnType) => `--gsn-${type.toLowerCase()}` },
  { key: "font", label: "Font", token: () => "--diagram-font" },
  { key: "line", label: "Connector", token: () => "--diagram-edge" },
] as const;

export interface TypeColorsDialogProps {
  colors: Record<string, TypeColors>;
  onApply: (colors: Record<string, TypeColors>) => void;
  onClose: () => void;
}

/** Four channels per GSN node type (§6.5.11.27). Connector color follows the source node. */
export function TypeColorsDialog({ colors, onApply, onClose }: TypeColorsDialogProps) {
  const [draft, setDraft] = useState(colors);
  const defaultOf = (token: string) => {
    const value = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
    return /^#[0-9a-f]{6}$/i.test(value) ? value : "#808080";
  };
  const reset = (label: string) => {
    const { [label]: _reset, ...rest } = draft;
    setDraft(rest);
  };
  return (
    <Modal
      open
      size="lg"
      title="Node Type Colors"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" disabled={Object.keys(draft).length === 0} onClick={() => setDraft({})}>
            Reset default colors
          </Button>
          <span className="ui-spacer" />
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => onApply(draft)}>
            Apply
          </Button>
        </>
      }
    >
      <div className="gk-colors">
        <span className="ui-label">Node type</span>
        {CHANNELS.map(({ key, label }) => (
          <span key={key} className="ui-label">
            {label}
          </span>
        ))}
        <span />
        {GSN_TYPES.map((type) => {
          const node = gsnLabel(type);
          return (
            <div key={type} style={{ display: "contents" }}>
              <span>{type}</span>
              {CHANNELS.map(({ key, label, token }) => (
                <input
                  key={key}
                  type="color"
                  aria-label={`${type} ${label}`}
                  data-default={!draft[node]?.[key]}
                  value={draft[node]?.[key] ?? defaultOf(token(type))}
                  onChange={(event) => setDraft({ ...draft, [node]: { ...draft[node], [key]: event.target.value } })}
                />
              ))}
              <Button size="sm" variant="ghost" disabled={!draft[node]} aria-label={`Reset ${type}`} onClick={() => reset(node)}>
                Reset
              </Button>
            </div>
          );
        })}
      </div>
    </Modal>
  );
}

export interface EquivalentDialogProps {
  soiHID: string;
  argument: Argument;
  typeColors: Record<string, TypeColors>;
  onClose: () => void;
}

/** The argument as a KerML 1.0 graph, and the Backend's SoI text. Both read-only. */
export function EquivalentDialog({ soiHID, argument, typeColors, onClose }: EquivalentDialogProps) {
  const [language, setLanguage] = useState<ModelLanguage>("KERML");
  const features = useCapabilities().data?.features;
  const available = features?.["model.translate.read"] ?? false;
  const text = useModelText(language, { scope: "SOI", soi: soiHID }, available);
  const scene = useMemo(
    () => ({
      nodes: [...argument.nodes, ...argument.evidence].map<SceneNode>((node) => ({
        id: node.hid,
        spec: nodeSpec(node, {
          hid: node.hid.startsWith("$") ? null : node.hid,
          staged: node.hid.startsWith("$"),
          colors: typeColors[node.label],
          attributes: attributeRows(node.properties, node.label.startsWith("Gsn") ? [statementKey(node.label).replace("Statement", "ID")] : []),
          doc: node.label.startsWith("Gsn") ? statementOf(node) || null : null,
        }),
      })),
      edges: argument.edges.map((edge) => connectorEdge(edge)),
    }),
    [argument, typeColors],
  );
  return (
    <ModelTextDialog
      open
      onClose={onClose}
      languages={["KERML", "SYSML"]}
      language={language}
      onLanguageChange={setLanguage}
      text={text.data ?? ""}
      soiHID={soiHID}
      loading={text.isLoading}
      error={features && !available ? "The Backend does not provide model translation." : text.error ? errorText(text.error) : null}
      graph={<ModelDiagram label="SysML/KerML equivalent" nodes={scene.nodes} edges={scene.edges} />}
      onExport={(lang, value) => exportModelText(soiHID, lang, value)}
    />
  );
}

export interface StatementDialogProps {
  title: string;
  statementLabel: string;
  /** Shown as a selector when the node needs an owning Asset. */
  assets?: CoreNode[];
  asset?: string | null;
  submitLabel: string;
  onClose: () => void;
  onSubmit: (values: { name: string; statement: string; asset: string }) => void;
}

/** New GSN element. The Name defaults to the statement, as the stored arguments do. */
export function StatementDialog({ title, statementLabel, assets, asset, submitLabel, onClose, onSubmit }: StatementDialogProps) {
  const [statement, setStatement] = useState("");
  const [name, setName] = useState("");
  const [owner, setOwner] = useState(asset ?? assets?.[0]?.hid ?? "");
  const ready = Boolean(statement.trim()) && (!assets || Boolean(owner));
  const submit = () => ready && onSubmit({ statement: statement.trim(), name: name.trim() || statement.trim(), asset: owner });
  return (
    <Modal
      open
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!ready} onClick={submit}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <form
        className="tk-stack"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {assets && (
          <Select label="Asset" value={owner} options={assets.map((node) => ({ value: node.hid, label: `${node.hid} ${node.name}` }))} onChange={(event) => setOwner(event.target.value)} />
        )}
        <Textarea label={statementLabel} rows={3} value={statement} data-autofocus onChange={(event) => setStatement(event.target.value)} />
        <Input label="Name" value={name} placeholder={statement.trim() || notationOf("GsnGoal").displayName} onChange={(event) => setName(event.target.value)} />
      </form>
    </Modal>
  );
}
