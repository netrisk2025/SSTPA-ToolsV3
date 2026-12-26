from collections import defaultdict
from pathlib import Path
import json
import jsonschema

from .adapters import Graph, atlas, nist, stix
from .common import SCHEMAS, check, cli, dump, read, sha, write


def validate_inf(data, framework):
    schema = read(
        Path(__file__).resolve().parents[1] / "schemas" / (SCHEMAS[framework] + ".json")
    )
    jsonschema.Draft202012Validator(schema).validate(data)
    for n in data["nodes"]:
        p = n["properties"]
        check(
            n["id"] == framework + ":" + p["ExternalID"]
            and n["label"] == p["ExternalType"],
            "Reference identity mismatch",
        )
        check(isinstance(json.loads(p["RawData"]), dict), "Invalid RawData")
        if n["label"] in ("NIST_Control", "NIST_Enhancement"):
            check(p.get("ControlID"), "Missing ControlID")


def validate_edges(nodes, edges):
    for e in edges:
        s, t = nodes[e["sourceId"]], nodes[e["targetId"]]
        types = {
            "AK_TACTIC_CONTAINS": ("AK_Tactic", "AK_Technique"),
            "AT_MAPS_TO_ATTACK": ("AT_Technique", "AK_Technique"),
            "AT_TACTIC_CONTAINS": ("AT_Tactic", "AT_Technique"),
            "EMB3D_MITIGATES": ("EMB3D_CourseOfAction", "EMB3D_Vulnerability"),
            "EMB3D_RELATES_TO_DEVICE": ("EMB3D_Vulnerability", "EMB3D_Device"),
        }
        if e["type"] in types:
            check(
                (s["label"], t["label"]) == types[e["type"]],
                f"Invalid endpoints {e['type']}",
            )


def run(src, out, version, offline=False):
    manifest = read(src / "acquisition-manifest.json")
    check(manifest["version"] == version, "Manifest version mismatch")
    nodes = {}
    edges = {}
    retired = []
    source_links = set()
    for item in manifest["files"]:
        path = src / item["path"]
        check(
            path.resolve().is_relative_to(src.resolve())
            and sha(path) == item["sha256"],
            "Acquisition digest mismatch",
        )
        raw = read(path)
        if item["format"] == "graph":
            data = raw
        else:
            g = Graph(
                item["framework"],
                str(item.get("release", item["version"])),
                item["domain"],
                item["source"],
                item["timestamp"],
            )
            {"atlas": atlas, "oscal": nist, "stix": stix}[item["format"]](g, raw)
            data = g.graph()
            retired.extend(g.deprecated)
        for n in data["nodes"]:
            p = n["properties"]
            if p.get("IsDeprecated") or p.get("IsRevoked"):
                retired.append(n)
                continue
            if n["id"] in nodes:
                old = nodes[n["id"]]["properties"]
                check(
                    old.get("StixID")
                    and old["StixID"] == p.get("StixID")
                    and old["FrameworkDomain"] != p["FrameworkDomain"]
                    and old["FrameworkVersion"] == p["FrameworkVersion"],
                    "Duplicate " + n["id"],
                )
                old.setdefault("AdditionalRawData", []).append(p["RawData"])
                old.setdefault("AdditionalDomains", []).append(p["FrameworkDomain"])
            else:
                nodes[n["id"]] = n
        for e in data["relationships"]:
            key = e["sourceId"], e["type"], e["targetId"]
            if item["format"] != "graph":
                source_links.add(key)
            if key in edges:
                check(item["format"] != "graph", "Duplicate relationship")
                if not e["properties"]:
                    continue
                edges[key]["properties"].setdefault("AdditionalRawData", []).append(
                    dump(e["properties"])
                )
            else:
                edges[key] = e
    retired_ids = {n["id"] for n in retired}
    unresolved = [
        e
        for k, e in sorted(edges.items())
        if k in source_links and (k[0] not in nodes or k[2] not in nodes)
    ]
    write(out / "unresolved.json", unresolved)
    edges = [
        e
        for k, e in sorted(edges.items())
        if not (set(k[::2]) & retired_ids) and e not in unresolved
    ]
    check(nodes, "Empty reference data")
    validate_edges(nodes, edges)
    parts = defaultdict(lambda: dict(nodes=[], relationships=[]))
    files = {}

    def part(uid):
        p = nodes[uid]["properties"]
        fw = p["FrameworkName"]
        name = {
            "ATT&CK": f"attck-{p['FrameworkDomain']}-{p['FrameworkVersion']}",
            "ATLAS": f"atlas-{p['FrameworkVersion']}",
            "NIST_800_53_R5": "nist-800-53-r5",
        }.get(fw, fw.lower()) + ".json"
        check(Path(name).name == name, "Invalid domain or version")
        files[name] = fw
        return parts[name]

    for uid in sorted(nodes):
        part(uid)["nodes"].append(nodes[uid])
    for edge in edges:
        part(edge["sourceId"])["relationships"].append(edge)
    for name, inf in parts.items():
        fw = files[name]
        inf["schema"] = "SSTPA-INF-" + SCHEMAS[fw] + "-1.0"
        validate_inf(inf, fw)
        write(out / name, inf)
    write(out / "deprecated.json", retired)
    write(out / "acquisition-manifest.json", manifest)
    write(
        out / "normalization-report.json",
        dict(
            version=version,
            files=files,
            nodes=len(nodes),
            relationships=len(edges),
            deprecated=len(retired),
            unresolved=len(unresolved),
        ),
    )
    return out


def load(src, version):
    report = read(src / "normalization-report.json")
    check(report["version"] == version, "INF version mismatch")
    nodes = {}
    edges = []
    for name, fw in report["files"].items():
        check(Path(name).name == name, "Invalid INF filename")
        inf = read(src / name)
        validate_inf(inf, fw)
        for n in inf["nodes"]:
            check(n["id"] not in nodes, "Duplicate " + n["id"])
            nodes[n["id"]] = n
        edges.extend(inf["relationships"])
    check(
        len(nodes) == report["nodes"] and len(edges) == report["relationships"],
        "INF counts mismatch",
    )
    validate_edges(nodes, edges)
    return nodes, edges


def main():
    cli("normalize", run)


if __name__ == "__main__":
    main()
