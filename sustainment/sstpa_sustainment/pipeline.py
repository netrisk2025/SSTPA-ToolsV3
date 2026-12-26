from . import acquire, normalize, transform, validate, package
from .common import cli, dump, log, write


def run(src, out, version, offline=False):
    work = out / "work" / version
    history = []

    def stage(module, source, destination):
        name = module.__name__.split(".")[-1]
        try:
            result = module.run(source, destination, version, offline)
        except Exception:
            log(name, "FAIL")
            raise
        log(name, "PASS")
        history.append(dump(dict(stage=name, status="PASS", version=version)))
        write(work / "execution.jsonl", "\n".join(history) + "\n")
        return result

    archive = stage(acquire, src, work)
    inf = stage(normalize, archive, work / "inf")
    graph = stage(transform, inf, work / "graph")
    stage(validate, graph, work / "validation")
    return stage(package, work, out / "artifacts")


def main():
    cli("pipeline", run)


if __name__ == "__main__":
    main()
