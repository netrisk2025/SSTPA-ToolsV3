import { useMemo, useState, type Ref } from "react";
import type { CoreNode, ReferenceNode, SysMLNotationMeta } from "@/types/models";
import { SysMLDiagramCanvas, type DiagramEdge, type DiagramNode } from "@/components/sysml";
import { EmptyState, SegmentedControl, Select } from "@/components/ui/Primitives";
import { NODE_SCHEMA, relationshipRule } from "@/domain/schema";
import { cardSpec } from "../loss/support/nodeSpec";
import { placeScene, useElkLayout } from "../loss/support/toolSupport";
import { referenceKey } from "../reference/referenceData";
import { TRACE_HEADERS, type TraceRow } from "./controlsModel";
import type { Taxonomy } from "./taxonomy";

/** Reference Data is annotation content: it has no Core feature declaration. */
const REFERENCE_NOTATION: SysMLNotationMeta = { ...NODE_SCHEMA.SecurityControl, displayName: "Reference", stereotype: "#externalref" };

const LABEL_ROOM = 120;

function traceScene(rows: TraceRow[], taxonomy: Taxonomy) {
  const nodes = new Map<string, DiagramNode>();
  const edges = new Map<string, DiagramEdge>();
  const flow: Array<{ id: string; sourceId: string; targetId: string }> = [];
  /** Edges drawn right to left, following the stored relationship. */
  const reversed = new Set<string>();
  const reference = (node: ReferenceNode | undefined) => {
    if (!node) return undefined;
    const id = referenceKey(node);
    if (!nodes.has(id))
      nodes.set(id, {
        id,
        kind: "sysml",
        x: 0,
        y: 0,
        spec: { notation: REFERENCE_NOTATION, form: "annotation", hid: node.externalId, name: node.name, maxWidth: 240 },
      });
    return id;
  };
  const core = (node: CoreNode | undefined) => {
    if (!node) return undefined;
    if (!nodes.has(node.hid)) nodes.set(node.hid, { id: node.hid, kind: "sysml", x: 0, y: 0, spec: cardSpec(node, [], { externalRefs: undefined, maxWidth: 240 }) });
    return node.hid;
  };
  const link = (left: string | undefined, right: string | undefined, label: string, options: { reverse?: boolean; stereotype?: string } = {}) => {
    if (!left || !right) return;
    const id = `${left} ${right}`;
    if (edges.has(id)) return;
    flow.push({ id, sourceId: left, targetId: right });
    if (options.reverse) reversed.add(id);
    edges.set(id, {
      id,
      sourceId: options.reverse ? right : left,
      targetId: options.reverse ? left : right,
      kind: options.stereotype ? "directed" : "dependency",
      ...(options.stereotype ? { stereotype: options.stereotype } : { label }),
    });
  };
  for (const row of rows) {
    const principle = reference(row.principle);
    const technique = reference(row.technique);
    const approach = reference(row.approach);
    const csa = reference(row.csa);
    const id = row.control.control.controlId;
    const control = reference(taxonomy.nist(id));
    const mapped = core(row.control.mapped);
    const countermeasure = core(row.countermeasure);
    link(principle, technique, "CREF_USES_TECHNIQUE");
    link(technique, approach, "CREF_HAS_APPROACH");
    link(approach, csa, "CREF_MAPS_TO_CSA");
    if (csa) link(csa, control, "CSA_MAPS_TO_NIST");
    else link(approach, control, "CREF_MAPS_TO_NIST");
    link(control, mapped, "REFERENCES", { reverse: true });
    link(mapped, countermeasure, "SATISFIES", {
      reverse: true,
      stereotype: relationshipRule("SATISFIES", "Countermeasure", "SecurityControl")?.stereotype,
    });
    for (const requirement of row.requirements) {
      const target = core(requirement);
      const direct = row.control.requirements.some((node) => node.hid === requirement.hid);
      const owner = direct ? "SecurityControl" : "Countermeasure";
      link(direct ? mapped : countermeasure, target, "HAS_REQUIREMENT", {
        stereotype: relationshipRule("HAS_REQUIREMENT", owner, "Requirement")?.stereotype,
      });
    }
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()], flow, reversed };
}

function TraceGraph({
  rows,
  taxonomy,
  sceneKey,
  svgRef,
  onOpenNode,
}: {
  rows: TraceRow[];
  taxonomy: Taxonomy;
  sceneKey: string;
  svgRef: Ref<SVGSVGElement>;
  onOpenNode?: (hid: string) => void;
}) {
  const { nodes, edges, flow, reversed } = useMemo(() => traceScene(rows, taxonomy), [rows, taxonomy]);
  const { layout, error } = useElkLayout(nodes, flow, "RIGHT", LABEL_ROOM);
  const scene = useMemo(() => placeScene(nodes, edges, layout, {}, reversed), [nodes, edges, layout, reversed]);
  if (error)
    return (
      <div className="tool-error" role="alert">
        {error}
      </div>
    );
  return (
    <SysMLDiagramCanvas
      label="Controls traceability"
      nodes={scene.nodes}
      edges={scene.edges}
      sceneKey={sceneKey}
      onNodeOpen={(id) => !id.includes(":") && onOpenNode?.(id)}
      showMinimap
      svgRef={svgRef}
      empty={<EmptyState title="Arranging" />}
    />
  );
}

export function TraceabilityView({
  rows,
  taxonomy,
  presentation,
  svgRef,
  onPresentation,
  onOpenNode,
}: {
  rows: TraceRow[];
  taxonomy: Taxonomy;
  presentation: "table" | "graph";
  svgRef: Ref<SVGSVGElement>;
  onPresentation: (value: "table" | "graph") => void;
  onOpenNode?: (hid: string) => void;
}) {
  const [control, setControl] = useState("");
  const controls = [...new Map(rows.map((row) => [row.control.control.controlId, row.control.name]))];
  const active = controls.some(([id]) => id === control) ? control : "";
  const shown = useMemo(() => (active ? rows.filter((row) => row.control.control.controlId === active) : rows), [rows, active]);
  const reference = (node?: ReferenceNode) =>
    node && (
      <>
        <span className="ui-mono">{node.externalId}</span> {node.name}
      </>
    );
  const core = (node?: CoreNode) =>
    node && (
      <button key={node.hid} type="button" className="ui-link" disabled={!onOpenNode} onClick={() => onOpenNode?.(node.hid)}>
        <span className="ui-mono">{node.hid}</span> {node.name}
      </button>
    );
  return (
    <>
      <div className="sa-bar">
        <SegmentedControl
          label="Presentation"
          size="sm"
          options={[
            { value: "table", label: "Table" },
            { value: "graph", label: "Graph" },
          ]}
          value={presentation}
          onChange={onPresentation}
        />
        <Select
          aria-label="Control"
          value={active}
          onChange={(event) => setControl(event.target.value)}
          options={[{ value: "", label: "All controls" }, ...controls.map(([id, name]) => ({ value: id, label: `${id} ${name}` }))]}
        />
        <span className="ui-count">{shown.length} chains</span>
      </div>
      {shown.length === 0 ? (
        <EmptyState title="No active controls in the baseline" />
      ) : presentation === "graph" ? (
        <TraceGraph rows={shown} taxonomy={taxonomy} sceneKey={active || "all"} svgRef={svgRef} onOpenNode={onOpenNode} />
      ) : (
        <div className="ui-table-wrap" style={{ flex: 1, minHeight: 0 }}>
          <table className="ui-table">
            <thead>
              <tr>
                {TRACE_HEADERS.map((name) => (
                  <th key={name} scope="col">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((row, at) => (
                <tr key={at}>
                  <td>{reference(row.principle)}</td>
                  <td>{reference(row.technique)}</td>
                  <td>{reference(row.approach)}</td>
                  <td>{reference(row.csa)}</td>
                  <td>
                    <span className="ui-mono">{row.control.control.controlId}</span> {row.control.name}
                  </td>
                  <td>{core(row.control.mapped)}</td>
                  <td>{core(row.countermeasure)}</td>
                  <td>{row.requirements.map(core)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
