"""Check every fixture record, graph boundary, recursive family and persisted layout."""

from collections import Counter, defaultdict
from graphlib import TopologicalSorter
import json
import re
from build_firesat import SEED, REFERENCE, cypher
from firesat.model import (
    PREFIX,
    OWNER,
    ASSURANCE,
    CRITICALITY,
    TRACE,
    FLOW,
    build,
    uid,
    soi,
    protection,
    encoded,
)


def check(value, context):
    if not value:
        raise ValueError(context)


# Allowed endpoint prefixes, including the ControlsBaseline extension.
RULES = """CAP HAS_SYSTEM SYS
EL PARENTS SYS
SYS ACTS_IN ENV
SYS HAS_CONNECTION CNN
SYS HAS_INTERFACE INT
SYS HAS_FUNCTION FUN
SYS HAS_ELEMENT EL
SYS REALIZES PUR
SYS EXHIBITS ST
SYS HAS_ASSET AST
SYS HAS_PERSPECTIVE PRS
SYS HAS_CONTROLS_BASELINE CBL
CBL IMPLEMENTS_BY CTRL
ENV,ST HAS_HAZARD HAZ
ST VALID_IN ENV
ST TRANSITIONS_TO ST
INT PARTICIPATES_IN CNN
INT CONNECTS FUN
FUN FLOWS_TO_FUNCTION FUN
FUN FLOWS_TO_INTERFACE INT
FF CONTAINS FUN,INT,CNN,EL,AST
FUN,INT ALLOCATED_TO EL
PUR HAS_CONSTRAINT CST
PUR HAS_VALIDATION VAL
PUR HAS_USECASE UC
PUR,PRS HAS_CONTROL_STRUCTURE CS
PUR HAS_FUNCTIONAL_FLOW FF
UC INCLUDES FUN
UC INVOLVES INT
UC INCLUDES_UC UC
UC EXTENDS UC
REQ PARENTS REQ
REQ VERIFIED_BY VER
CAP,PUR,CNN,INT,FUN,EL,CST,CM,CTRL HAS_REQUIREMENT REQ
PRS HAS_SECURITY SEC
SEC HAS_CONTROL CTRL
SEC HAS_COUNTERMEASURE CM
CTRL ENFORCES CST
CTRL MITIGATES HAZ
CM SATISFIES CTRL
CM APPLIES_TO_FUNCTION FUN
CM APPLIES_TO_INTERFACE INT
CM APPLIES_TO_ELEMENT EL
CM APPLIES_TO_STATE ST
CM BLOCKS ATK
HAZ VIOLATES CST
HAZ THREATENS AST
HAZ USES_ATTACK ATK
ATK SUBORDINATE_TO ATK
ATK EXPLOITS EL,INT,FUN
ATK TARGETS_LOSS LOS
AST HAS_REGIME REG
AST HAS_LOSS LOS
AST HAS_GOAL G
LOS,CX HAS_ENVIRONMENT ENV
LOS AT_RELATES_TO ENV,ST
ST AT_RELATES_TO INT,FUN,EL
INT,FUN,EL AT_RELATES_TO ATK
ATK AT_RELATES_TO ATK,CM
CM AT_RELATES_TO ATK,AST
CS HAS_CONTROL_ALGORITHM CAL
CS HAS_PROCESS_MODEL PM
CS HAS_CONTROLLED_PROCESS CP
CS HAS_FEEDBACK FB
CS HAS_CONTROL_ACTION ACT
FUN IMPLEMENTS CAL,CP,PM
CAL GENERATES ACT
ACT COMMANDS CP
ACT CAUSES HAZ
CP PRODUCES FB
FB INFORMS PM
PM TUNES CAL
G SUPPORTED_BY G,SGY,SOL
G,SGY IN_CONTEXT_OF ASM,JUS,CX
SOL HAS_VALIDATION VAL
SOL HAS_VERIFICATION VER
SOL HAS_LOSS LOS"""
ALLOWED = {
    (x, rel, y)
    for row in RULES.splitlines()
    for a, rel, b in [row.split()]
    for x in a.split(",")
    for y in b.split(",")
}
ALLOWED.update((x, r, "AST") for x in ["ST", "FUN", "INT", "EL"] for r in TRACE)


def validate(graph, refs):
    external = {n["id"]: n for n in refs["nodes"]}
    nodes = {n["id"]: n["properties"] for n in graph["nodes"]}
    check(
        len(nodes) == len(graph["nodes"]) and "CAP_0" in nodes,
        "Duplicate or missing HID",
    )
    seq = Counter()
    for n in graph["nodes"]:
        h, p = n["id"], n["properties"]
        t = h.split("_")[0]
        check(
            n["label"] == p["TypeName"] == PREFIX[t]
            and h == p["HID"]
            and p["uuid"] == uid(h),
            h,
        )
        check(
            p["Name"]
            and p["Owner"] == p["Creator"] == OWNER
            and p["VersionID"] == "7.0",
            h,
        )
        if h != "CAP_0":
            check(re.fullmatch(r"[A-Z]+_[1-9]\d*(?:\.[1-9]\d*)*_\d+", h), h)
            seq[t, soi(h)] += 1
            check(
                int(h.split("_")[2]) == (0 if t == "SYS" else seq[t, soi(h)])
                and "SYS_" + soi(h) + "_0" in nodes,
                h,
            )
        for key, value in p.items():
            if value and (
                key.endswith("JSON") or key in ("ActorList", "GoalStructure")
            ):
                json.loads(value)
    outgoing = defaultdict(list)
    incoming = defaultdict(list)
    dag = defaultdict(TopologicalSorter)
    gates = defaultdict(list)
    traces = defaultdict(list)
    seen = set()
    for e in graph["relationships"]:
        a, r, b, p = e["sourceId"], e["type"], e["targetId"], e["properties"]
        t, u = a.split("_")[0], b.split("_")[0]
        check(a in nodes and encoded(e) not in seen, e)
        seen.add(encoded(e))
        if r == "REFERENCES":
            check(
                b in external
                and external[b]["label"]
                == {"CTRL": "NIST_Control", "ATK": "AK_Technique"}[t]
                and b == nodes[a]["ReferenceFramework"] + ":" + nodes[a]["ReferenceID"],
                e,
            )
            continue
        check(b in nodes and (t, r, u) in ALLOWED, e)
        if r not in ("HAS_SYSTEM", "PARENTS", "PARTICIPATES_IN"):
            check(soi(a) == soi(b), e)
        outgoing[a, r].append(b)
        incoming[b, r].append(a)
        if r in [
            "PARENTS",
            "SUPPORTED_BY",
            "INCLUDES_UC",
            "EXTENDS",
            "SUBORDINATE_TO",
            "HAS_ELEMENT",
            "HAS_SYSTEM",
            "AT_RELATES_TO",
        ]:
            group = "hierarchy" if r in ["PARENTS", "HAS_ELEMENT", "HAS_SYSTEM"] else r
            dag[group, p.get("LossHID")].add(b, a)
        if r == "PARENTS" and t == "EL":
            check(soi(b) == soi(a) + "." + a.split("_")[2], e)
        if r in FLOW:
            check(
                len(p) == 7
                and p["FlowDirectionality"]
                in ["Unidirectional", "Bidirectional", "Multicast"],
                e,
            )
        if r == "TRANSITIONS_TO":
            check(
                p["TransitionKind"]
                in ["FUNCTIONAL", "BOTH", "COUNTERMEASURE_REQUIRED"],
                e,
            )
            if p["TransitionKind"] != "FUNCTIONAL":
                cm = p["RequiredByCountermeasureHID"]
                check(
                    nodes[cm]["TypeName"] == "Countermeasure"
                    and soi(cm) == soi(a)
                    and uid(cm) == p["RequiredByCountermeasureUUID"],
                    e,
                )
        if r in TRACE:
            state = p["TraceStateHID"]
            check(
                nodes[state]["TypeName"] == "State"
                and soi(state) == soi(a)
                and p["TraceStatus"] == "CURRENT"
                and p["TraceVersion"] == 1
                and b not in traces[a],
                e,
            )
            traces[a].append(b)
        if r == "AT_RELATES_TO":
            loss = p["LossHID"]
            check(
                nodes[loss]["TypeName"] == "Loss"
                and p["Lossuuid"] == uid(loss)
                and soi(loss) == soi(a),
                e,
            )
            if u == "ENV":
                check(
                    a == loss
                    and p["LogicOperator"] == "AND"
                    and p["SANDSequence"] is None
                    and not p["TailoredOut"],
                    e,
                )
            else:
                if t == "LOS":
                    check(a == loss and p["LogicOperator"] in ("OR", "SAND"), e)
                gates[loss, a].append(p)
    for sort in dag.values():
        tuple(sort.static_order())
    for (loss, a), props in gates.items():
        op = props[0]["LogicOperator"]
        check(
            op in ["AND", "OR", "SAND"]
            and all(p["LogicOperator"] == op for p in props),
            a,
        )
        order = [p["SANDSequence"] for p in props]
        check(
            (
                sorted(order) == list(range(len(order)))
                if op == "SAND"
                else all(x is None for x in order)
            ),
            a,
        )
    for h, p in nodes.items():
        t = h.split("_")[0]
        if t == "SYS":
            check(
                all(outgoing[h, r] for r in ["REALIZES", "EXHIBITS", "ACTS_IN"])
                and len(outgoing[h, "HAS_PERSPECTIVE"]) == 1,
                h,
            )
            check(len(incoming[h, "HAS_SYSTEM"] + incoming[h, "PARENTS"]) == 1, h)
        if t in ["FUN", "INT", "EL", "CNN"]:
            assets = traces[h]
            if t == "CNN":
                ports = incoming[h, "PARTICIPATES_IN"]
                check(
                    len(set(ports)) >= 2 and len(incoming[h, "HAS_CONNECTION"]) == 1, h
                )
                assets = [port for port in ports if traces[port]]
            check(
                all(
                    p[k] == v for k, v in protection([nodes[a] for a in assets]).items()
                ),
                h,
            )
        if t == "UC":
            check(
                len(incoming[h, "HAS_USECASE"]) == 1
                and outgoing[h, "INCLUDES"]
                and outgoing[h, "INVOLVES"],
                h,
            )
            if p["IsComplete"]:
                purpose = incoming[h, "HAS_USECASE"][0]
                for entity in outgoing[h, "INCLUDES"] + outgoing[h, "INVOLVES"]:
                    check(
                        set(outgoing[entity, "HAS_REQUIREMENT"]).intersection(
                            outgoing[purpose, "HAS_REQUIREMENT"]
                        ),
                        (h, entity),
                    )
            actors = json.loads(p["ActorList"])
            check(
                actors
                and len({a["ActorID"] for a in actors}) == len(actors)
                and all(
                    i in outgoing[h, "INVOLVES"]
                    for a in actors
                    for i in a["InterfaceHIDs"]
                ),
                h,
            )
        if t == "CBL":
            baseline = json.loads(p["ControlsBaselineJSON"])
            check(p["Status"] == "REVIEWED" and baseline["schema"] == "SSTPA-CB-1.0", h)
            rows = baseline["controls"]
            check(
                rows
                and sorted(row["mappedControlHID"] for row in rows)
                == sorted(outgoing[h, "IMPLEMENTS_BY"]),
                h,
            )
            for row in rows:
                ctrl = row["mappedControlHID"]
                check(
                    row["controlId"] == nodes[ctrl]["ReferenceID"]
                    and row["controlName"] == nodes[ctrl]["Name"]
                    and row["family"] == row["controlId"].split("-")[0]
                    and row["sources"]
                    and row["selectedBy"]
                    and row["selected"]
                    and not row["tailoredOut"]
                    and row["status"] == "Implemented"
                    and row["requirementCount"]
                    == len(outgoing[ctrl, "HAS_REQUIREMENT"])
                    > 0,
                    ctrl,
                )
        if t == "ATK":
            check(
                outgoing[h, "EXPLOITS"]
                and p["AttackLevel"] in ["STRATEGY", "TACTIC", "PROCEDURE"],
                h,
            )
        if t == "LOS":
            check(
                sum(p[k] for k in ASSURANCE)
                == sum(p[k + "Critical"] for k in CRITICALITY)
                == 1,
                h,
            )
            check(
                len([x for x in incoming[h, "HAS_LOSS"] if x.startswith("AST_")])
                == len(outgoing[h, "HAS_ENVIRONMENT"])
                == 1,
                h,
            )
            tree = json.loads(p["AttackTreeJSON"])
            edges = {
                (e["sourceId"], e["targetId"])
                for e in graph["relationships"]
                if e["properties"].get("LossHID") == h
            }
            check(
                (h, outgoing[h, "HAS_ENVIRONMENT"][0]) in edges
                and edges
                == {(e["sourceKey"], e["targetKey"]) for e in tree["layout"]["edges"]}
                and {a for a, b in edges} - {b for a, b in edges} == {h},
                h,
            )
            check(
                {n["nodeKey"] for n in tree["layout"]["nodes"]}
                == {k for pair in edges for k in pair},
                h,
            )
            check(
                {d["MetricName"] for d in json.loads(p["MetricDefinitionsJSON"])}
                == {"AttackCost", "AttackProbability"},
                h,
            )
    return len(nodes), len(seen)


if __name__ == "__main__":
    graph = json.loads(SEED.read_text())
    refs = json.loads(REFERENCE.read_text())
    counts = validate(graph, refs)
    check(graph == build(), "JSON is stale")
    check(
        SEED.with_suffix(".cypher").read_text() == cypher(graph, refs),
        "Cypher is stale",
    )
    print("FireSat PASS — %d nodes, %d relationships" % counts)
