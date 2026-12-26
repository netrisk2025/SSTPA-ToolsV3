import gzip
import tarfile
from .common import ATTRIBUTIONS, check, checksum, cli, read, sha, write


def run(src, out, version, offline=False):
    validation = src / "validation" / f"sstpa-ref-validate-report-{version}.json"
    report = read(validation)
    check(
        report["status"] == "VALIDATED: PASS" and report["version"] == version,
        "Validation has not passed",
    )
    check(offline or report["mode"] == "neo4j", "Static fixtures require --offline")
    graph = src / "graph"
    script = graph / f"sstpa-ref-load-{version}.cypher"
    check(sha(script) == report["sha256"], "Load script changed after validation")
    note = out / f"sstpa-ref-data-{version}.md"
    write(
        note,
        f"# SSTPA reference data {version}\n\n{report['nodes']} records. Validation mode: {report['mode']}.\n\n"
        + "\n\n".join(ATTRIBUTIONS)
        + "\n",
    )
    files = {
        p.name: p
        for p in [
            script,
            note,
            graph / "acquisition-manifest.json",
            graph / "normalization-report.json",
            graph / "transform-report.json",
        ]
    }
    files["validation-report.json"] = validation
    if (src / "execution.jsonl").exists():
        files["execution.jsonl"] = src / "execution.jsonl"
    archive = out / f"sstpa-ref-data-{version}.tar.gz"
    with (
        archive.open("wb") as f,
        gzip.GzipFile(filename="", fileobj=f, mode="wb", mtime=0) as gz,
        tarfile.open(mode="w", fileobj=gz) as tar,
    ):
        for name, path in sorted(files.items()):
            info = tarfile.TarInfo(name)
            info.size = path.stat().st_size
            with path.open("rb") as stream:
                tar.addfile(info, stream)
    checksum(archive)
    return archive


def main():
    cli("package", run)


if __name__ == "__main__":
    main()
