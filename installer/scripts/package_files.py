"""Produce a reproducible zip, CycloneDX file inventory and SHA-256 manifests."""

import hashlib
import json
from pathlib import Path
import shutil
import sys
import zipfile


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def package(root, version, out):
    files = sorted(p for p in root.rglob("*") if p.is_file())
    inventory = {p.relative_to(root).as_posix(): digest(p) for p in files}
    components = [
        dict(type="file", name=name, hashes=[dict(alg="SHA-256", content=h)])
        for name, h in inventory.items()
    ]
    if (root / "images.txt").exists():
        for image in (root / "images.txt").read_text().splitlines():
            name, tag = image.rsplit(":", 1)
            components.append(dict(type="container", name=name, version=tag))
    sbom = dict(
        bomFormat="CycloneDX",
        specVersion="1.5",
        version=1,
        metadata=dict(
            component=dict(type="application", name="SSTPA Tools", version=version)
        ),
        components=components,
    )
    path = root / "sbom.cdx.json"
    path.write_text(json.dumps(sbom, indent=2) + "\n")
    inventory[path.name] = digest(path)
    (root / "SHA256SUMS").write_text(
        "".join(f"{h}  {name}\n" for name, h in inventory.items())
    )
    dest = out / (root.name + ".zip")
    with zipfile.ZipFile(dest, "w", allowZip64=True) as z:
        for name in sorted([*inventory, "SHA256SUMS"]):
            p = root / name
            info = zipfile.ZipInfo(root.name + "/" + name)
            info.external_attr = (
                0o100755 if p.suffix == ".sh" or p.stat().st_mode & 0o111 else 0o100644
            ) << 16
            info.compress_type = zipfile.ZIP_DEFLATED
            with p.open("rb") as src, z.open(info, "w", force_zip64=True) as stream:
                shutil.copyfileobj(src, stream)
    Path(str(dest) + ".sha256").write_text(f"{digest(dest)}  {dest.name}\n")
    shutil.copyfile(path, out / (root.name + ".cdx.json"))
    print(dest)


if __name__ == "__main__":
    package(Path(sys.argv[1]), sys.argv[2], Path(sys.argv[3]))
