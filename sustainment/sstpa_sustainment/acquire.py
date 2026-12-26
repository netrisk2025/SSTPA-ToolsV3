import shutil
from urllib.request import urlopen
from .common import check, cli, read, sha, write


def run(src, out, version, offline=False):
    dest = out / "ref-archive" / version
    sources = (
        read(src)["sources"]
        if src.suffix in (".yml", ".yaml")
        else [
            dict(
                path=src.name,
                format="graph",
                version=version,
                license="See framework attributions",
            )
        ]
    )
    files = []
    for i, item in enumerate(sources):
        uri = item.get("url", item.get("path"))
        pin = item["version"]
        check(pin and item["license"], "Missing source version/license")
        name = f"{i:02d}-" + uri.split("/")[-1]
        path = dest / name
        path.parent.mkdir(parents=True, exist_ok=True)
        if "url" in item:
            check(
                not offline and uri.startswith("https://"),
                "Remote acquisition disabled or insecure",
            )
            check(
                str(pin) in uri.split("/") or item.get("sha256"),
                "Remote URL must include pinned revision or SHA-256",
            )
            with urlopen(uri, timeout=90) as f, path.open("wb") as g:
                shutil.copyfileobj(f, g)
        else:
            shutil.copyfile(src.parent / uri, path)
        digest = sha(path)
        check(item.get("sha256", digest) == digest, "Source SHA-256 mismatch")
        files.append(
            {
                **item,
                "source": uri,
                "path": name,
                "sha256": digest,
                "timestamp": version[:10] + "T00:00:00Z",
            }
        )
    check(files, "No sources")
    write(dest / "acquisition-manifest.json", dict(version=version, files=files))
    return dest


def main():
    cli("acquire", run)


if __name__ == "__main__":
    main()
