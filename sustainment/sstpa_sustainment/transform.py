from collections import Counter, defaultdict
import re
from .common import ATTRIBUTIONS, check, checksum, cli, dump, read, sha, write
from .normalize import load


def literal(props):
    values = []
    for key, value in sorted(props.items()):
        check(re.fullmatch("[A-Za-z_][A-Za-z0-9_]*", key), "Unsafe field name")
        if (
            isinstance(value, dict)
            or isinstance(value, list)
            and any(isinstance(x, (dict, list)) for x in value)
        ):
            value = dump(value)
        text = dump(value)
        if key in ("ImportedAt", "LastUpdated"):
            text = "datetime(" + text + ")"
        values.append(" `" + key + "`: " + text)
    return "{" + ",".join(values) + " }"


def identity(n, var, expr):
    return f"({var}:{n['label']} {{ExternalID: {expr}.ExternalID, FrameworkName: {expr}.FrameworkName, FrameworkVersion: {expr}.FrameworkVersion}})"


def batches(rows):
    for i in range(0, len(rows), 100):
        yield "[" + ", ".join(rows[i : i + 100]) + "]"


def render(nodes, edges, version):
    lines = ["// " + line for line in ATTRIBUTIONS] + [
        "// SSTPA " + version + " | acquisition-manifest.json"
    ]
    grouped = defaultdict(list)
    keys = {}
    for uid, n in sorted(nodes.items()):
        p = n["properties"]
        keys[uid] = literal(
            {k: p[k] for k in ("ExternalID", "FrameworkName", "FrameworkVersion")}
        )
        grouped[n["label"]].append(literal(p))
    for label, rows in sorted(grouped.items()):
        for batch in batches(rows):
            lines.append(
                f"CYPHER 25 UNWIND {batch} AS row MERGE "
                + identity({"label": label}, "n", "row")
                + " SET n += row, n._ReadOnly = true;"
            )
    grouped.clear()
    for e in sorted(edges, key=dump):
        a, b = e["sourceId"], e["targetId"]
        grouped[nodes[a]["label"], e["type"], nodes[b]["label"]].append(
            "{a:" + keys[a] + ",b:" + keys[b] + ",p:" + literal(e["properties"]) + "}"
        )
    for (source, rel, target), rows in sorted(grouped.items()):
        for batch in batches(rows):
            lines.append(
                f"CYPHER 25 UNWIND {batch} AS row MATCH "
                + identity({"label": source}, "a", "row.a")
                + ", "
                + identity({"label": target}, "b", "row.b")
                + f" MERGE (a)-[r:{rel}]->(b) SET r += row.p;"
            )
    lines.append(
        "CYPHER 25 MATCH (n) WHERE n._ReadOnly = true RETURN n.FrameworkName AS framework, count(n) AS nodes ORDER BY framework;"
    )
    return "\n".join(lines) + "\n"


def run(src, out, version, offline=False):
    nodes, edges = load(src, version)
    path = out / f"sstpa-ref-load-{version}.cypher"
    write(path, render(nodes, edges, version))
    checksum(path)
    for name in ["acquisition-manifest", "normalization-report"]:
        write(out / (name + ".json"), read(src / (name + ".json")))
    write(
        out / "transform-report.json",
        dict(
            version=version,
            script=path.name,
            sha256=sha(path),
            nodes=len(nodes),
            relationships=len(edges),
            counts=Counter(n["label"] for n in nodes.values()),
            frameworks=Counter(
                n["properties"]["FrameworkName"] for n in nodes.values()
            ),
        ),
    )
    return out


def main():
    cli("transform", run)


if __name__ == "__main__":
    main()
