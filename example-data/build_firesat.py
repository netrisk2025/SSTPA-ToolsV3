"""Rebuild portable JSON and self-contained Cypher for the example project."""

import hashlib
import json
from pathlib import Path
from firesat.model import build, encoded

ROOT = Path(__file__).resolve().parent
SEED = ROOT / "firesat" / "firesat-seed.json"
REFERENCE = ROOT.parent / "sustainment" / "seed" / "reference-seed.json"


def literal(props):
    def render(k, v):
        value = encoded(v)
        return (
            "datetime(" + value + ")"
            if k
            in (
                "Created",
                "LastTouch",
                "TraceDate",
                "AttackTreeCreated",
                "AttackTreeLastModified",
                "LastTreeBuild",
            )
            else value
        )

    return (
        "{"
        + ", ".join(f"`{k}`: " + render(k, v) for k, v in sorted(props.items()))
        + "}"
    )


def cypher(graph, refs):
    lines = ["// FireSat educational baseline. Load the SSTPA reference seed first."]
    patterns = {}
    for node in refs["nodes"]:
        p = node["properties"]
        patterns[node["id"]] = (
            ":"
            + node["label"]
            + " "
            + literal(
                {k: p[k] for k in ["ExternalID", "FrameworkName", "FrameworkVersion"]}
            )
        )
    for n in graph["nodes"]:
        pattern = ":" + n["label"] + " " + literal(dict(HID=n["id"]))
        patterns[n["id"]] = pattern
        lines.append(
            f"CYPHER 25 MERGE (n{pattern}) SET n += " + literal(n["properties"]) + ";"
        )
    for e in graph["relationships"]:
        a, b = patterns[e["sourceId"]], patterns[e["targetId"]]
        key = {
            k: v
            for k, v in e["properties"].items()
            if k in ("TraceStateHID", "TraceVersion", "LossHID")
        }
        rel = e["type"] + (" " + literal(key) if key else "")
        lines.append(
            f"CYPHER 25 MATCH (a{a}), (b{b}) MERGE (a)-[r:{rel}]->(b) SET r += "
            + literal(e["properties"])
            + ";"
        )
    lines.append(
        'CYPHER 25 MATCH (n) WHERE n.Creator = "SSTPA Tools" RETURN count(n) AS exampleNodes;'
    )
    return "\n".join(lines) + "\n"


def main():
    graph = build()
    refs = json.loads(REFERENCE.read_text())
    from validate_firesat import validate

    validate(graph, refs)
    SEED.write_text(json.dumps(graph, indent=2, ensure_ascii=False) + "\n")
    path = SEED.with_suffix(".cypher")
    path.write_text(cypher(graph, refs))
    for f in [SEED, path]:
        digest = hashlib.sha256(f.read_bytes()).hexdigest()
        Path(str(f) + ".sha256").write_text(f"{digest}  {f.name}\n")


if __name__ == "__main__":
    main()
