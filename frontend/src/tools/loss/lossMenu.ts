import type { LogicOperator } from "@/types/models";
import type { MenuItem } from "@/components/ui/Primitives";
import type { DiagramTarget } from "@/components/sysml";
import { ENTITY_LABELS, isDraftId, type GraphIndex } from "./support/graph";
import type { ChildLabel } from "./lossDialogs";
import { acceptsMetrics, isProjected, isTailored, isTerminal, type EdgeDecision, type TreeEdge, type TreeModel } from "./lossDraft";

export interface MenuHandlers {
  inspect: (target: { type: "node" | "edge"; id: string }) => void;
  openNode?: (hid: string) => void;
  openTool?: (slug: "context" | "state" | "attack" | "trace", hid: string) => void;
  openLoss: (hid: string) => void;
  defineMetrics: () => void;
  rebuild: () => void;
  gate: (sourceHID: string, gate: LogicOperator) => void;
  addChild: (parentHID: string, label: ChildLabel) => void;
  cloneAttack: (parentHID: string) => void;
  cloneCountermeasure: (parentHID: string) => void;
  expand: (attackHID: string) => void;
  ask: (edge: TreeEdge, decision: EdgeDecision) => void;
  clear: (edge: TreeEdge, decision: EdgeDecision) => void;
  remove: (edge: TreeEdge) => void;
  fold: (hid: string) => void;
  unfoldAll: () => void;
  arrange: () => void;
  colors: () => void;
  compartments: () => void;
}

const ACTION: Record<EdgeDecision, [set: string, unset: string]> = {
  TailoredOut: ["Tailor Out", "Restore"],
  CompleteBlock: ["Set CompleteBlock", "Remove CompleteBlock"],
  AllowedRV: ["Mark as Allowed RV", "Withdraw Allowed RV"],
};

/** Context menu for one canvas target. */
export function treeMenu(
  target: DiagramTarget,
  model: TreeModel,
  live: GraphIndex,
  collapsed: string[],
  readOnly: boolean,
  on: MenuHandlers,
): MenuItem[] {
  const item = (label: string, onSelect: () => void, extra: { detail?: string; disabled?: boolean; danger?: boolean; checked?: boolean } = {}): MenuItem => ({
    id: `${label} ${extra.detail ?? ""}`,
    label,
    onSelect,
    ...extra,
  });
  const line = (id: string): MenuItem => ({ type: "separator", id });
  const view = [item("Type Colors", on.colors), item("Card Compartments", on.compartments)];

  if (target.type === "canvas")
    return [item("Arrange", on.arrange), item("Roll Down All", on.unfoldAll, { disabled: collapsed.length === 0 }), line("view"), ...view];

  const decision = (edge: TreeEdge, key: EdgeDecision, detail?: string) => {
    const set = edge.properties[key] === true;
    return item(ACTION[key][set ? 1 : 0], () => (set ? on.clear(edge, key) : on.ask(edge, key)), { detail, disabled: readOnly });
  };
  const decisions = (edge: TreeEdge, detail?: string): MenuItem[] => {
    if (isProjected(edge))
      return isDraftId(edge.targetHID) ? [item("Remove from Tree", () => on.remove(edge), { detail, disabled: readOnly, danger: true })] : [];
    if (edge.targetLabel === "Environment") return [];
    return [
      ...(edge.targetLabel === "Countermeasure" ? [decision(edge, "CompleteBlock", detail)] : []),
      ...(edge.targetLabel === "Attack" && !isTailored(edge) && isTerminal(model.edges, edge.targetHID) ? [decision(edge, "AllowedRV", detail)] : []),
      decision(edge, "TailoredOut", detail),
      item("Remove from Tree", () => on.remove(edge), { detail, disabled: readOnly, danger: true }),
    ];
  };

  if (target.type === "edge") {
    const edge = model.edges.find((candidate) => candidate.id === target.id);
    if (!edge) return [];
    const derived = model.out(edge.sourceHID).some(isProjected);
    const gates =
      isProjected(edge) || isTailored(edge) || edge.targetLabel === "Environment"
        ? []
        : (["AND", "OR", "SAND"] as const)
            .filter((gate) => gate !== "AND" || edge.sourceLabel !== "Loss")
            .map((gate) =>
              item(gate, () => on.gate(edge.sourceHID, gate), {
                checked: edge.properties.LogicOperator === gate,
                disabled: readOnly || (gate === "SAND" && derived),
              }),
            );
    return [
      item("Properties", () => on.inspect(target)),
      ...(gates.length > 0 ? [{ type: "heading" as const, id: "gate", label: "Sibling gate" }, ...gates, line("decisions")] : []),
      ...decisions(edge),
    ];
  }

  const node = model.node(target.id);
  if (!node) return [];
  const { hid, label } = node;
  const saved = !isDraftId(hid);
  const incoming = model.in(hid);
  const add = (name: string, child: ChildLabel) => item(name, () => on.addChild(hid, child), { disabled: readOnly });
  const tool = (name: string, slug: "context" | "state" | "attack" | "trace") =>
    on.openTool && saved ? [item(name, () => on.openTool!(slug, hid))] : [];
  const specific: MenuItem[] = [];
  if (label === "Loss")
    specific.push(item("Define Metrics", on.defineMetrics), item("Rebuild Tree", on.rebuild, { disabled: readOnly }), ...tool("Context Tool", "context"));
  else if (label === "Environment") specific.push(...tool("Context Tool", "context"));
  else if (label === "State") {
    const root = incoming.find((edge) => edge.sourceLabel === "Loss" && !isTailored(edge));
    if (root)
      for (const gate of ["OR", "SAND"] as const)
        specific.push(
          item(`State gate ${gate}`, () => on.gate(root.sourceHID, gate), { checked: root.properties.LogicOperator === gate, disabled: readOnly }),
        );
    specific.push(...tool("Context Tool", "context"), ...tool("State Tool", "state"));
  } else if (ENTITY_LABELS.includes(label))
    specific.push(
      add("Add Attack", "Attack"),
      item("Clone Attack from Reference", () => on.cloneAttack(hid), { disabled: readOnly }),
      ...tool("Attack Tool", "attack"),
      ...tool("Trace Tool", "trace"),
    );
  else if (label === "Attack")
    specific.push(
      add("Add Countermeasure", "Countermeasure"),
      item("Clone Countermeasure from Reference", () => on.cloneCountermeasure(hid), {
        disabled: readOnly || live.list("Security").length === 0,
      }),
      add("Add Sub-Attack", "Attack"),
      item("Expand Sub-Attacks", () => on.expand(hid), { disabled: readOnly || live.in(hid, "SUBORDINATE_TO").length === 0 }),
      item("Set MetricsJSON", () => on.inspect(target), { disabled: readOnly || !acceptsMetrics(model, node) }),
      ...tool("Attack Tool", "attack"),
    );
  else if (label === "Countermeasure") specific.push(add("Add Counter-Attack", "Attack"), add("Add Derived Asset", "DerivedAsset"));
  else if (label === "Asset")
    for (const edge of live.out(hid, "HAS_LOSS")) specific.push(item("Open Attack Tree", () => on.openLoss(edge.targetHID), { detail: edge.targetHID }));

  const folded = collapsed.includes(hid);
  const edges = incoming.flatMap((edge) =>
    decisions(edge, incoming.length > 1 ? (isDraftId(edge.sourceHID) ? "not yet committed" : edge.sourceHID) : undefined),
  );
  return [
    item("Properties", () => on.inspect(target)),
    ...(on.openNode && saved ? [item("Open in Data Drawer", () => on.openNode!(hid))] : []),
    ...(specific.length > 0 ? [line("specific"), ...specific] : []),
    ...(edges.length > 0 ? [line("edges"), ...edges] : []),
    line("view"),
    item(folded ? "Roll Down" : "Roll Up", () => on.fold(hid), { disabled: !folded && model.out(hid).length === 0 }),
    ...view,
  ];
}
