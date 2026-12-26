import { useMutation } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ControlsBaselineControl } from "@/types/models";
import { api } from "@/api/client";
import { useCommitMutation } from "@/api/queries";
import { Badge, Button, Checkbox, EmptyState, Input, Modal, Select, Textarea, type StatusTone } from "@/components/ui/Primitives";
import { NODE_SCHEMA } from "@/domain/schema";
import { useWorkspaceStore } from "@/store/useWorkspaceStore";
import { newDraftId, prop, type GraphIndex } from "../loss/support/graph";
import { errorText } from "../loss/support/toolSupport";
import { addCandidates, isActive, provenance, setControl, SOURCES, type Baseline, type ControlRow } from "./controlsModel";
import type { Taxonomy } from "./taxonomy";

type Status = ControlsBaselineControl["status"];
const STATUSES: Status[] = ["Implemented", "Incomplete", "Tailored", "Error"];
const TONE: Record<Status, StatusTone> = { Implemented: "success", Incomplete: "warning", Tailored: "neutral", Error: "error" };
const PAGE = 150;

export function TailoringView({
  baseline,
  rows,
  live,
  taxonomy,
  soi,
  selected,
  readOnly,
  onSelect,
  onChange,
  onOpenNode,
}: {
  baseline: Baseline;
  rows: ControlRow[];
  live: GraphIndex;
  taxonomy: Taxonomy;
  soi: { hid: string; name: string };
  selected: string | null;
  readOnly: boolean;
  onSelect: (controlId: string) => void;
  onChange: (baseline: Baseline) => void;
  onOpenNode?: (hid: string) => void;
}) {
  const [text, setText] = useState("");
  const [status, setStatus] = useState("");
  const [source, setSource] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [mapping, setMapping] = useState<ControlRow | null>(null);
  const [requirement, setRequirement] = useState<ControlRow | null>(null);
  const table = useRef<HTMLDivElement>(null);
  const add = useMutation({
    mutationFn: (controlId: string) => api.controls.expand({ soiHID: soi.hid, userAdded: [controlId] }),
    onSuccess: ({ controls }, controlId) => {
      onChange(addCandidates(baseline, controls));
      onSelect(controlId);
    },
  });
  const needle = text.trim().toLowerCase();
  const shown = rows.filter(
    (row) =>
      (!needle || `${row.control.controlId} ${row.name}`.toLowerCase().includes(needle)) &&
      (!status || row.status === status) &&
      (!source || row.control.sources.includes(source)),
  );
  useEffect(() => {
    if (selected) table.current?.querySelector('tr[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  const present = useMemo(() => new Set(baseline.controls.map((control) => control.controlId)), [baseline.controls]);
  const patch = (row: ControlRow, change: Partial<ControlsBaselineControl>) => onChange(setControl(baseline, row.control.controlId, change));

  return (
    <div className="sa-pane" style={{ overflow: "hidden" }}>
      <div className="sa-bar">
        <Input aria-label="Filter controls" type="search" placeholder="Control ID or name" value={text} onChange={(event) => setText(event.target.value)} />
        <Select
          aria-label="Status"
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          options={[{ value: "", label: "All statuses" }, ...STATUSES.map((value) => ({ value, label: value }))]}
        />
        <Select
          aria-label="Source"
          value={source}
          onChange={(event) => setSource(event.target.value)}
          options={[{ value: "", label: "All sources" }, ...SOURCES.map((value) => ({ value, label: value }))]}
        />
        <span className="ui-spacer" />
        <Select
          aria-label="Add NIST control"
          value=""
          disabled={readOnly || add.isPending}
          error={add.error ? errorText(add.error) : null}
          onChange={(event) => event.target.value && add.mutate(event.target.value)}
          options={[
            { value: "", label: "Add NIST control" },
            ...taxonomy.nistItems
              .filter((node) => !present.has(node.externalId))
              .map((node) => ({ value: node.externalId, label: `${node.externalId} ${node.name}` })),
          ]}
        />
      </div>
      <div className="sa-bar">
        {STATUSES.map((value) => (
          <Badge key={value} tone={TONE[value]}>
            {value} {rows.filter((row) => row.status === value).length}
          </Badge>
        ))}
        <span className="ui-count">{rows.length} controls</span>
      </div>
      {shown.length === 0 ? (
        <EmptyState title={rows.length === 0 ? "No controls in the baseline" : "No controls match the filters"} />
      ) : (
        <div className="ui-table-wrap" style={{ flex: 1, minHeight: 0 }} ref={table}>
          <table className="ui-table">
            <thead>
              <tr>
                {[
                  "Control ID",
                  "Control Name",
                  "Source",
                  "Selected",
                  "Tailored Out",
                  "Tailor Reason",
                  "Mapped Core Control",
                  "Req Count",
                  "Status",
                  "Actions",
                ].map((name) => (
                  <th key={name} scope="col">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.slice(0, limit).map((row) => {
                const { control, mapped } = row;
                const id = control.controlId;
                const active = isActive(control);
                return (
                  <tr key={id} data-status={row.status} aria-selected={selected === id} onClick={() => selected !== id && onSelect(id)}>
                    <td className="ui-mono">{id}</td>
                    <td>{row.name || "Null"}</td>
                    <td title={provenance(control).join("\n")}>{control.sources.join(", ") || "Null"}</td>
                    <td>
                      <Checkbox
                        label=""
                        aria-label={`${id} selected`}
                        checked={control.selected}
                        disabled={readOnly || (control.selected && control.selectedBy.length > 0)}
                        title={control.selected && control.selectedBy.length > 0 ? "A generated control is removed by tailoring" : undefined}
                        onChange={(value) => patch(row, { selected: value })}
                      />
                    </td>
                    <td>
                      <Checkbox
                        label=""
                        aria-label={`${id} tailored out`}
                        checked={control.tailoredOut}
                        disabled={readOnly}
                        onChange={(value) => patch(row, { tailoredOut: value, tailorReason: value ? control.tailorReason : null })}
                      />
                    </td>
                    <td>
                      {control.tailoredOut && (
                        <Input
                          aria-label={`${id} TailorReason`}
                          value={control.tailorReason ?? ""}
                          disabled={readOnly}
                          error={control.tailorReason?.trim() ? null : "Required"}
                          onChange={(event) => patch(row, { tailorReason: event.target.value })}
                        />
                      )}
                    </td>
                    <td>
                      {mapped ? (
                        <>
                          <button type="button" className="ui-link" disabled={!onOpenNode} onClick={() => onOpenNode?.(mapped.hid)}>
                            <span className="ui-mono">{mapped.hid}</span> {mapped.name}
                          </button>
                          {row.matched && (
                            <>
                              {" "}
                              <Badge outline title="Same ControlID. Saved on commit.">
                                Matched
                              </Badge>
                            </>
                          )}
                        </>
                      ) : control.mappedControlHID ? (
                        <Badge tone="error">{control.mappedControlHID} no longer exists</Badge>
                      ) : (
                        active && !row.unknown && <span className="ui-muted">Created on commit</span>
                      )}
                    </td>
                    <td className="ui-numeric">{row.requirements.length}</td>
                    <td>
                      <Badge tone={TONE[row.status]}>{row.status}</Badge>
                    </td>
                    <td>
                      {active && !row.unknown && (
                        <span className="sa-row" style={{ flexWrap: "nowrap" }}>
                          <Button size="sm" disabled={readOnly} onClick={() => setMapping(row)}>
                            Map / Create SecurityControl
                          </Button>
                          <Button
                            size="sm"
                            disabled={readOnly || !mapped}
                            title={mapped ? undefined : "Created with the SecurityControl on commit"}
                            onClick={() => setRequirement(row)}
                          >
                            Generate Requirement
                          </Button>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {shown.length > limit && (
            <div className="sa-bar">
              <Button size="sm" onClick={() => setLimit(limit + PAGE)}>
                Show {Math.min(PAGE, shown.length - limit)} more of {shown.length}
              </Button>
            </div>
          )}
        </div>
      )}
      {mapping && (
        <MappingDialog
          row={mapping}
          live={live}
          onApply={(hid) => {
            patch(mapping, { mappedControlHID: hid });
            setMapping(null);
          }}
          onClose={() => setMapping(null)}
        />
      )}
      {requirement?.mapped && <RequirementDialog row={requirement} live={live} soi={soi} onClose={() => setRequirement(null)} />}
    </div>
  );
}

function MappingDialog({
  row,
  live,
  onApply,
  onClose,
}: {
  row: ControlRow;
  live: GraphIndex;
  onApply: (hid: string | null) => void;
  onClose: () => void;
}) {
  const id = row.control.controlId;
  const controls = live.list("SecurityControl");
  const matches = controls.filter((node) => prop(node, "ControlID") === id || prop(node, "ReferenceID") === id);
  const [choice, setChoice] = useState(row.mapped?.hid ?? "");
  const option = (hid: string, name: string) => ({ value: hid, label: `${hid} ${name}` });
  return (
    <Modal
      open
      title={`Map ${id}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => onApply(choice || null)}>
            Stage
          </Button>
        </>
      }
    >
      <div className="sa-form">
        <dl className="ui-properties">
          <dt>NIST Control</dt>
          <dd>
            <span className="ui-mono">{id}</span> {row.name}
          </dd>
        </dl>
        <Select
          label={NODE_SCHEMA.SecurityControl.stereotype}
          value={choice}
          onChange={(event) => setChoice(event.target.value)}
          options={[
            // With a matching ControlID the service reuses that SecurityControl instead of creating one.
            ...(matches.length === 0 ? [{ value: "", label: "Create from NIST reference on commit" }] : []),
            ...matches.map((node) => option(node.hid, node.name)),
            ...controls.filter((node) => !matches.includes(node)).map((node) => option(node.hid, node.name)),
          ]}
        />
      </div>
    </Modal>
  );
}

function RequirementDialog({
  row,
  live,
  soi,
  onClose,
}: {
  row: ControlRow;
  live: GraphIndex;
  soi: { hid: string; name: string };
  onClose: () => void;
}) {
  const id = row.control.controlId;
  const mapped = row.mapped!;
  const purpose = live.list("Purpose")[0];
  const [name, setName] = useState(`${id} ${row.name}`.trim());
  const [statement, setStatement] = useState(`${soi.name} SHALL implement ${id} (${row.name}).`);
  const [method, setMethod] = useState("Inspection");
  const commit = useCommitMutation();
  const toast = useWorkspaceStore((state) => state.toast);
  const create = () => {
    const tempId = newDraftId();
    commit.mutate(
      {
        toolId: "sstpa.controls",
        soiHID: soi.hid,
        createNodes: [{ tempId, label: "Requirement", properties: { Name: name.trim(), RStatement: statement.trim(), VMethod: method } }],
        createRelationships: [
          { sourceId: mapped.hid, targetId: tempId, type: "HAS_REQUIREMENT" },
          ...(purpose ? [{ sourceId: purpose.hid, targetId: tempId, type: "HAS_REQUIREMENT" }] : []),
        ],
      },
      {
        onSuccess: (response) => {
          toast(`${response.createdNodes[0]?.hid ?? "Requirement"} created.`, "success");
          onClose();
        },
      },
    );
  };
  return (
    <Modal
      open
      title="Generate Requirement"
      onClose={onClose}
      dismissible={!commit.isPending}
      footer={
        <>
          <Button disabled={commit.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" busy={commit.isPending} disabled={!name.trim() || !statement.trim()} onClick={create}>
            Commit Requirement
          </Button>
        </>
      }
    >
      <div className="sa-form">
        <dl className="ui-properties">
          <dt className="ui-mono">HAS_REQUIREMENT</dt>
          <dd>{[mapped, purpose].map((node) => node && `${node.hid} ${node.name}`).filter(Boolean).join(", ")}</dd>
        </dl>
        <Input label="Name" required value={name} onChange={(event) => setName(event.target.value)} />
        <Textarea label="RStatement" required value={statement} onChange={(event) => setStatement(event.target.value)} />
        <Select
          label="VMethod"
          value={method}
          onChange={(event) => setMethod(event.target.value)}
          options={["Inspection", "Demonstration", "Analysis", "Test", "Similarity"].map((value) => ({ value, label: value }))}
        />
        {commit.error && (
          <p className="ui-notice ui-tone-error" role="alert">
            {errorText(commit.error)}
          </p>
        )}
      </div>
    </Modal>
  );
}
