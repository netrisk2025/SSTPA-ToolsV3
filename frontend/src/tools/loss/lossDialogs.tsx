import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import type { AttackLevel, CoreNode, LossTypeColorChannel, MetricDefinition, NodeLabel } from "@/types/models";
import {
  Button,
  Checkbox,
  IconButton,
  Input,
  Modal,
  SegmentedControl,
  Select,
  Textarea,
} from "@/components/ui/Primitives";
import { NODE_SCHEMA } from "@/domain/schema";
import {
  canAttach,
  DECISION_REASON,
  inLossScope,
  type AnalysisProfile,
  type EdgeDecision,
  type LossView,
  type NewChild,
  type TreeModel,
} from "./lossDraft";
import { ENTITY_LABELS, newDraftId, prop, type GraphIndex } from "./support/graph";

/* -------------------------------------------------------------- reasons */

export const ALLOWED_RV_MINIMUM = 20;
export function ReasonDialog({
  decision,
  subject,
  onConfirm,
  onClose,
}: {
  decision: EdgeDecision;
  subject: string;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const length = [...reason.trim()].length;
  const minimum = decision === "AllowedRV" ? ALLOWED_RV_MINIMUM : 1;
  return (
    <Modal
      open
      title={decision === "AllowedRV" ? "Mark as Allowed RV" : decision === "TailoredOut" ? "Tailor Out" : "Set CompleteBlock"}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={length < minimum} onClick={() => onConfirm(reason.trim())}>
            Stage
          </Button>
        </>
      }
    >
      <div className="sa-form">
        <p className="ui-mono">{subject}</p>
        <Textarea
          label={DECISION_REASON[decision]}
          required
          value={reason}
          hint={minimum > 1 ? `${length} of ${minimum} characters minimum` : undefined}
          onChange={(event) => setReason(event.target.value)}
        />
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------ add child */

export type ChildLabel = "Attack" | "Countermeasure" | "DerivedAsset";

export function AddChildDialog({
  parent,
  label,
  model,
  live,
  onAdd,
  onClose,
}: {
  parent: CoreNode;
  label: ChildLabel;
  model: TreeModel;
  live: GraphIndex;
  onAdd: (child: NewChild) => void;
  onClose: () => void;
}) {
  // Canonical link between child and parent, read child to parent.
  const relation =
    label === "DerivedAsset"
      ? "DERIVED_FROM"
      : label === "Countermeasure"
        ? "BLOCKS"
        : parent.label === "Countermeasure"
          ? "DEFEATS"
          : parent.label === "Attack"
            ? "SUBORDINATE_TO"
            : "EXPLOITS";
  const parentLevel = (prop(parent, "AttackLevel") || "TACTIC") as AttackLevel;
  const levels: AttackLevel[] =
    relation !== "SUBORDINATE_TO"
      ? ["STRATEGY", "TACTIC", "PROCEDURE"]
      : parentLevel === "STRATEGY"
        ? ["TACTIC"]
        : parentLevel === "TACTIC"
          ? ["PROCEDURE"]
          : [];
  const linkable = (node?: CoreNode) =>
    relation !== "SUBORDINATE_TO" || (levels.length > 0 && (!node || levels.includes((prop(node, "AttackLevel") || "TACTIC") as AttackLevel)));
  const existing =
    label === "DerivedAsset"
      ? []
      : live
          .list(label)
          .filter((node) => canAttach(model, parent.hid, node.hid) && (label !== "Attack" || inLossScope(live, node.hid, model.loss.hid)));
  const related = (hid: string) => live.out(hid, relation).some((edge) => edge.targetHID === parent.hid);
  existing.sort((a, b) => Number(related(b.hid)) - Number(related(a.hid)));

  const [source, setSource] = useState<"existing" | "new">(existing.length > 0 ? "existing" : "new");
  const [chosen, setChosen] = useState(existing[0]?.hid ?? "");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [level, setLevel] = useState<AttackLevel>(levels[0] === "STRATEGY" ? "TACTIC" : (levels[0] ?? "PROCEDURE"));
  const entities = live.list(...ENTITY_LABELS);
  const inherited = live.out(parent.hid, "EXPLOITS")[0]?.targetHID;
  const needsEntity = label === "Attack" && relation !== "EXPLOITS";
  const [entity, setEntity] = useState(inherited ?? "");
  const [core, setCore] = useState(true);
  const node = live.node(chosen);
  const canLink = source === "new" ? linkable() : node !== undefined && !related(node.hid) && linkable(node);
  // An Attack in the tree must exploit an entity, so its first EXPLOITS link is not optional.
  const forced =
    source === "new"
      ? canLink
      : relation === "EXPLOITS" && node !== undefined && live.out(node.hid, "EXPLOITS").length === 0;
  const security = live.list("Security")[0];
  const missing =
    label === "Countermeasure" && source === "new" && !security
      ? "The SoI has no Security node to own a Countermeasure"
      : source === "existing" && needsEntity && node && live.out(node.hid, "EXPLOITS").length === 0
        ? `${node.hid} has no EXPLOITS relationship`
        : null;
  const ready =
    !missing && (source === "existing" ? Boolean(node) : Boolean(name.trim() && (description.trim() || label === "DerivedAsset") && (!needsEntity || entity)));

  const add = () => {
    const link = canLink && (forced || core) ? [{ sourceId: "$self", type: relation, targetId: parent.hid }] : [];
    if (source === "existing") return onAdd({ target: { hid: node!.hid, label }, relationships: link });
    onAdd({
      target: {
        tempId: newDraftId(),
        label: label as NodeLabel,
        properties: {
          Name: name.trim(),
          ShortDescription: description.trim() || null,
          ...(label === "Attack" ? { AttackLevel: level } : {}),
        },
      },
      relationships: [
        ...link,
        ...(needsEntity ? [{ sourceId: "$self", type: "EXPLOITS", targetId: entity }] : []),
        ...(label === "Countermeasure" ? [{ sourceId: security.hid, type: "HAS_COUNTERMEASURE", targetId: "$self" }] : []),
      ],
    });
  };
  const option = (item: CoreNode) => ({ value: item.hid, label: `${item.hid} ${item.name}` });
  return (
    <Modal
      open
      title={`Add ${NODE_SCHEMA[label].displayName}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!ready} onClick={add}>
            Stage
          </Button>
        </>
      }
    >
      <div className="sa-form">
        <dl className="ui-properties">
          <dt>Parent</dt>
          <dd>
            <span className="ui-mono">{NODE_SCHEMA[parent.label].stereotype}</span> {parent.name}
          </dd>
        </dl>
        {label !== "DerivedAsset" && (
          <SegmentedControl
            label="Source"
            size="sm"
            options={[
              { value: "existing", label: "Existing", disabled: existing.length === 0 },
              { value: "new", label: "New" },
            ]}
            value={source}
            onChange={setSource}
          />
        )}
        {source === "existing" ? (
          <Select
            label={NODE_SCHEMA[label].displayName}
            value={chosen}
            onChange={(event) => setChosen(event.target.value)}
            options={existing.map((item) => ({
              value: item.hid,
              label: `${item.hid} ${item.name}${related(item.hid) ? ` (${relation} ${parent.hid})` : ""}`,
            }))}
          />
        ) : (
          <>
            <Input label="Name" required value={name} onChange={(event) => setName(event.target.value)} />
            <Textarea
              label="ShortDescription"
              required={label !== "DerivedAsset"}
              maxLength={500}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
            {label === "Attack" && (
              <Select
                label="AttackLevel"
                value={level}
                disabled={levels.length < 2}
                onChange={(event) => setLevel(event.target.value as AttackLevel)}
                options={(levels.length > 0 ? levels : [level]).map((value) => ({ value, label: value }))}
              />
            )}
            {needsEntity && (
              <Select
                label="EXPLOITS"
                required
                value={entity}
                onChange={(event) => setEntity(event.target.value)}
                options={[{ value: "", label: "Select entity" }, ...entities.map(option)]}
              />
            )}
          </>
        )}
        {canLink && (
          <Checkbox
            label={`Also add ${relation} to Core Data`}
            checked={forced || core}
            disabled={forced}
            onChange={setCore}
          />
        )}
        {missing && <p className="ui-notice ui-tone-error">{missing}</p>}
      </div>
    </Modal>
  );
}

/* ---------------------------------------------------------- type colors */

const CHANNELS: Array<{ key: keyof LossTypeColorChannel; token: string }> = [
  { key: "font", token: "--diagram-font" },
  { key: "box", token: "--diagram-box" },
  { key: "line", token: "--diagram-edge" },
  { key: "border", token: "--diagram-border" },
];
const COLOR_TYPES: NodeLabel[] = [
  "Loss",
  "Environment",
  "State",
  "Interface",
  "SystemFunction",
  "Component",
  "Attack",
  "Countermeasure",
  "Asset",
  "DerivedAsset",
];
const HEX = /^#[0-9a-f]{6}$/i;

export function TypeColorsDialog({
  colors,
  onApply,
  onClose,
}: {
  colors: LossView["typeColors"];
  onApply: (colors: LossView["typeColors"]) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Record<string, Partial<LossTypeColorChannel>>>(colors);
  const [defaults] = useState(() => {
    const style = getComputedStyle(document.documentElement);
    return Object.fromEntries(CHANNELS.map(({ key, token }) => [key, style.getPropertyValue(token).trim()]));
  });
  const reset = (label: string) => {
    const { [label]: _, ...rest } = draft;
    setDraft(rest);
  };
  return (
    <Modal
      open
      size="lg"
      title="Type Colors"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" disabled={Object.keys(draft).length === 0} onClick={() => setDraft({})}>
            Reset default colors
          </Button>
          <span className="ui-spacer" />
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            onClick={() => {
              onApply(draft as LossView["typeColors"]);
              onClose();
            }}
          >
            Apply
          </Button>
        </>
      }
    >
      <div className="sa-colors">
        <span className="ui-label">Node type</span>
        {CHANNELS.map(({ key }) => (
          <span key={key} className="ui-label">
            {key}
          </span>
        ))}
        <span />
        {COLOR_TYPES.map((label) => (
          <div key={label} style={{ display: "contents" }}>
            <span>
              {NODE_SCHEMA[label].displayName} <span className="ui-muted ui-mono">{NODE_SCHEMA[label].stereotype}</span>
            </span>
            {CHANNELS.map(({ key }) => {
              const value = draft[label]?.[key];
              return (
                <input
                  key={key}
                  type="color"
                  aria-label={`${NODE_SCHEMA[label].displayName} ${key}`}
                  data-default={value === undefined}
                  value={value ?? (HEX.test(defaults[key]) ? defaults[key] : "#808080")}
                  onChange={(event) => setDraft({ ...draft, [label]: { ...draft[label], [key]: event.target.value } })}
                />
              );
            })}
            <Button size="sm" variant="ghost" disabled={!draft[label]} onClick={() => reset(label)}>
              Reset
            </Button>
          </div>
        ))}
      </div>
    </Modal>
  );
}

/* -------------------------------------------------------------- display */

const NODE_PROPS = [
  "ShortDescription",
  "AttackLevel",
  "AttackEventKind",
  "IsRVCandidate",
  "StateSequence",
  "SafetyLevel",
  "MissionLevel",
  "FlightLevel",
  "SecurityLevel",
  "Owner",
];
export function DisplayDialog({
  view,
  metrics,
  onApply,
  onClose,
}: {
  view: LossView;
  metrics: string[];
  onApply: (view: Pick<LossView, "visibleNodeProps" | "visibleMetricProps">) => void;
  onClose: () => void;
}) {
  const [nodeProps, setNodeProps] = useState(view.visibleNodeProps);
  const [metricProps, setMetricProps] = useState(view.visibleMetricProps);
  const list = (names: string[], chosen: string[], set: (value: string[]) => void) =>
    names.map((name) => (
      <Checkbox
        key={name}
        label={name}
        checked={chosen.includes(name)}
        onChange={(checked) => set(checked ? names.filter((item) => item === name || chosen.includes(item)) : chosen.filter((item) => item !== name))}
      />
    ));
  return (
    <Modal
      open
      size="sm"
      title="Card Compartments"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            onClick={() => {
              onApply({ visibleNodeProps: nodeProps, visibleMetricProps: metricProps });
              onClose();
            }}
          >
            Apply
          </Button>
        </>
      }
    >
      <section className="sa-section sa-form">
        <h3>Node properties</h3>
        {list(NODE_PROPS, nodeProps, setNodeProps)}
      </section>
      <section className="sa-section sa-form">
        <h3>Attack metrics</h3>
        {metrics.length > 0 ? list(metrics, metricProps, setMetricProps) : <p className="ui-muted">No metrics defined</p>}
      </section>
    </Modal>
  );
}

/* -------------------------------------------------- metric definitions */

const FORMULAS = ["SUM", "PRODUCT", "MIN", "MAX"] as const;
const options = (values: readonly string[]) => values.map((value) => ({ value, label: value }));
type MetricRow = Omit<MetricDefinition, "leafDefault" | "acceptanceThreshold"> & { leafDefault: string; acceptanceThreshold: string };
const toRow = (definition: MetricDefinition): MetricRow => ({
  ...definition,
  leafDefault: String(definition.leafDefault),
  acceptanceThreshold: definition.acceptanceThreshold == null ? "" : String(definition.acceptanceThreshold),
});
const numeric = (value: string) => (value.trim() === "" ? NaN : Number(value));

/** Standard configurations from SRS §6.5.10.8. */
const STANDARD: MetricDefinition[] = [
  {
    metricName: "AttackCost",
    metricDirection: "MINIMIZE",
    leafDefault: 0,
    andFormula: "SUM",
    orFormula: "MIN",
    sandFormula: "SUM",
    acceptanceThreshold: null,
    thresholdDirection: "ABOVE",
  },
  {
    metricName: "AttackProbability",
    metricDirection: "MINIMIZE",
    leafDefault: 1,
    andFormula: "PRODUCT",
    orFormula: "MAX",
    sandFormula: "PRODUCT",
    acceptanceThreshold: null,
    thresholdDirection: "BELOW",
  },
];
const BLANK: MetricDefinition = { ...STANDARD[0], metricName: "", thresholdDirection: null };

export function MetricDefinitionsDialog({
  definitions,
  profile,
  readOnly,
  onApply,
  onClose,
}: {
  definitions: MetricDefinition[];
  profile: AnalysisProfile;
  readOnly: boolean;
  onApply: (definitions: MetricDefinition[], profile: AnalysisProfile) => void;
  onClose: () => void;
}) {
  const [rows, setRows] = useState(() => definitions.map(toRow));
  const [mode, setMode] = useState(profile.mode);
  const [budget, setBudget] = useState(String(profile.scenarioBudget));
  const [notes, setNotes] = useState(profile.notes ?? "");
  const names = rows.map((row) => row.metricName.trim());
  const errors = rows.map((row, at) => ({
    metricName: !names[at] ? "Required" : names.indexOf(names[at]) < at ? "Duplicate" : null,
    leafDefault: Number.isFinite(numeric(row.leafDefault)) ? null : "Number",
    acceptanceThreshold: row.acceptanceThreshold.trim() === "" || Number.isFinite(numeric(row.acceptanceThreshold)) ? null : "Number",
    thresholdDirection: row.acceptanceThreshold.trim() !== "" && !row.thresholdDirection ? "Required" : null,
  }));
  const limit = numeric(budget);
  const budgetError = Number.isInteger(limit) && limit >= 1 && limit <= 10000 ? null : "1 to 10,000";
  const valid = !budgetError && errors.every((row) => Object.values(row).every((value) => value === null));
  const edit = (at: number, patch: Partial<MetricRow>) => setRows(rows.map((row, index) => (index === at ? { ...row, ...patch } : row)));
  const apply = () => {
    onApply(
      rows.map((row) => ({
        ...row,
        metricName: row.metricName.trim(),
        leafDefault: numeric(row.leafDefault),
        acceptanceThreshold: row.acceptanceThreshold.trim() === "" ? null : numeric(row.acceptanceThreshold),
        description: row.description || undefined,
      })),
      { ...profile, mode, scenarioBudget: limit, notes: notes || undefined },
    );
    onClose();
  };
  return (
    <Modal
      open
      size="xl"
      title="Metric Definitions and Analysis Profile"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{readOnly ? "Close" : "Cancel"}</Button>
          {!readOnly && (
            <Button variant="primary" disabled={!valid} onClick={apply}>
              Stage
            </Button>
          )}
        </>
      }
    >
      <fieldset disabled={readOnly} style={{ border: 0, padding: 0 }}>
        <section className="sa-section">
          <h3>MetricDefinitionsJSON</h3>
          <div className="ui-table-wrap sa-fit-selects">
            <table className="ui-table">
              <thead>
                <tr>
                  {["Name", "Direction", "LeafDefault", "AND", "OR", "SAND", "Threshold", "Acceptable", "Description"].map((name) => (
                    <th key={name} scope="col">
                      {name}
                    </th>
                  ))}
                  <th aria-label="Remove" />
                </tr>
              </thead>
              <tbody>
                {rows.map((row, at) => (
                  <tr key={at}>
                    <td>
                      <Input
                        className="sa-input-tight"
                        aria-label={`Metric ${at + 1} name`}
                        value={row.metricName}
                        error={errors[at].metricName}
                        onChange={(event) => edit(at, { metricName: event.target.value })}
                      />
                    </td>
                    <td>
                      <Select
                        aria-label={`${row.metricName} direction`}
                        value={row.metricDirection}
                        options={options(["MINIMIZE", "MAXIMIZE"])}
                        onChange={(event) => edit(at, { metricDirection: event.target.value as MetricRow["metricDirection"] })}
                      />
                    </td>
                    <td>
                      <Input
                        className="sa-input-tight"
                        aria-label={`${row.metricName} LeafDefault`}
                        inputMode="decimal"
                        value={row.leafDefault}
                        error={errors[at].leafDefault}
                        onChange={(event) => edit(at, { leafDefault: event.target.value })}
                      />
                    </td>
                    {(["andFormula", "orFormula", "sandFormula"] as const).map((key) => (
                      <td key={key}>
                        <Select
                          aria-label={`${row.metricName} ${key.replace("Formula", "").toUpperCase()} formula`}
                          value={row[key]}
                          options={options(FORMULAS)}
                          onChange={(event) => edit(at, { [key]: event.target.value })}
                        />
                      </td>
                    ))}
                    <td>
                      <Input
                        className="sa-input-tight"
                        aria-label={`${row.metricName} AcceptanceThreshold`}
                        inputMode="decimal"
                        value={row.acceptanceThreshold}
                        error={errors[at].acceptanceThreshold}
                        onChange={(event) => edit(at, { acceptanceThreshold: event.target.value })}
                      />
                    </td>
                    <td>
                      <Select
                        aria-label={`${row.metricName} ThresholdDirection`}
                        value={row.thresholdDirection ?? ""}
                        error={errors[at].thresholdDirection}
                        options={[{ value: "", label: "Null" }, ...options(["ABOVE", "BELOW"])]}
                        onChange={(event) => edit(at, { thresholdDirection: (event.target.value || null) as MetricRow["thresholdDirection"] })}
                      />
                    </td>
                    <td>
                      <Input
                        aria-label={`${row.metricName} description`}
                        value={row.description ?? ""}
                        onChange={(event) => edit(at, { description: event.target.value })}
                      />
                    </td>
                    <td>
                      <IconButton
                        icon={Trash2}
                        label={`Remove ${row.metricName || "metric"}`}
                        onClick={() => setRows(rows.filter((_, index) => index !== at))}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="sa-row" style={{ marginTop: 8 }}>
            <Button size="sm" variant="ghost" icon={Plus} onClick={() => setRows([...rows, toRow(BLANK)])}>
              Add metric
            </Button>
            {STANDARD.filter((standard) => !names.includes(standard.metricName)).map((standard) => (
              <Button key={standard.metricName} size="sm" variant="ghost" icon={Plus} onClick={() => setRows([...rows, toRow(standard)])}>
                {standard.metricName}
              </Button>
            ))}
          </div>
        </section>
        <section className="sa-section sa-form">
          <h3>AnalysisProfileJSON</h3>
          <div className="sa-grid-3">
            <Select
              label="Mode"
              value={mode}
              options={options(["SCALAR", "SCENARIO"])}
              onChange={(event) => setMode(event.target.value as AnalysisProfile["mode"])}
            />
            <Input
              label="Scenario budget"
              inputMode="numeric"
              value={budget}
              error={budgetError}
              onChange={(event) => setBudget(event.target.value)}
            />
            <Input label="Notes" value={notes} onChange={(event) => setNotes(event.target.value)} />
          </div>
        </section>
      </fieldset>
    </Modal>
  );
}
