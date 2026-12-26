import os
import secrets
import subprocess
import time
from .common import ATTRIBUTIONS, check, cli, read, sha, write


def docker(*args):
    return subprocess.check_output(["docker", *args], text=True).strip()


def database(script, report):
    from neo4j import GraphDatabase

    password = secrets.token_hex(24)
    container = docker(
        "run",
        "--rm",
        "-d",
        "-p",
        "127.0.0.1::7687",
        "-e",
        "NEO4J_AUTH=neo4j/" + password,
        os.getenv("NEO4J_IMAGE", "neo4j:community"),
    )
    try:
        addr = docker("port", container, "7687/tcp")
        with GraphDatabase.driver(
            "bolt://" + addr, auth=("neo4j", password), max_transaction_retry_time=0
        ) as driver:
            for attempt in range(90):
                try:
                    driver.verify_connectivity()
                    break
                except Exception:
                    if attempt == 89:
                        raise
                    time.sleep(1)
            with driver.session(database="neo4j") as session:
                for line in script.splitlines():
                    if line.startswith("CYPHER "):
                        session.run(line.removesuffix(";")).consume()

                def count(query):
                    return session.run(query).single()[0]

                check(
                    count("MATCH (n) RETURN count(n)") == report["nodes"],
                    "Node count mismatch",
                )
                check(
                    count("MATCH ()-[r]->() RETURN count(r)")
                    == report["relationships"],
                    "Edge count mismatch",
                )
                check(
                    count(
                        "MATCH (n) WHERE coalesce(n._ReadOnly,false) <> true OR n.ExternalID IS NULL OR n.FrameworkName IS NULL OR n.FrameworkVersion IS NULL OR n.Name IS NULL OR n.LongDescription IS NULL OR (n:NIST_Control AND n.ControlID IS NULL) RETURN count(n)"
                    )
                    == 0,
                    "Invalid reference properties",
                )
                check(
                    count(
                        "MATCH (n) RETURN count(DISTINCT [n.FrameworkName,n.FrameworkVersion,n.ExternalID])"
                    )
                    == report["nodes"],
                    "Duplicate reference identity",
                )
                check(
                    count(
                        "MATCH (a)-[:AK_TACTIC_CONTAINS]->(b) WHERE NOT (a:AK_Tactic AND b:AK_Technique) RETURN count(*)"
                    )
                    == 0,
                    "Bad tactic edge",
                )
                check(
                    count(
                        "MATCH (a)-[:AT_MAPS_TO_ATTACK]->(b) WHERE NOT (a:AT_Technique AND b:AK_Technique) RETURN count(*)"
                    )
                    == 0,
                    "Bad framework mapping",
                )
                counts = dict(
                    session.run("MATCH (n) RETURN labels(n)[0], count(*)").values()
                )
                check(counts == report["counts"], "Domain count mismatch")
    finally:
        docker("rm", "-f", container)


def run(src, out, version, offline=False):
    dest = out / f"sstpa-ref-validate-report-{version}.json"
    report = read(src / "transform-report.json")
    result = dict(
        report, status="VALIDATED: FAIL", mode="static" if offline else "neo4j"
    )
    try:
        norm = read(src / "normalization-report.json")
        path = src / f"sstpa-ref-load-{version}.cypher"
        check(
            report["script"] == path.name
            and report["version"] == version
            and report["sha256"] == sha(path),
            "Script digest/version mismatch",
        )
        script = path.read_text()
        check(
            all("// " + a in script.splitlines()[:6] for a in ATTRIBUTIONS),
            "Missing attribution",
        )
        check(
            report["nodes"] == norm["nodes"] == sum(report["counts"].values()) > 0
            and report["relationships"] == norm["relationships"],
            "Reference counts differ",
        )
        check(
            "n._ReadOnly = true" in script and " MERGE " in script,
            "Invalid load script",
        )
        if not offline:
            database(script, report)
        result["status"] = "VALIDATED: PASS"
    finally:
        write(dest, result)
    return dest


def main():
    cli("validate", run)


if __name__ == "__main__":
    main()
