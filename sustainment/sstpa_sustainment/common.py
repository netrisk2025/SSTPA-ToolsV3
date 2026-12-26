import argparse
import datetime as dt
import hashlib
import json
import logging
import re
import sys
from pathlib import Path

import yaml

ATTRIBUTIONS = [
    "This product uses the MITRE ATT&CK framework. ATT&CK is a registered trademark and copyright of The MITRE Corporation. Licensed under CC BY 4.0.",
    "This product uses MITRE ATLAS. Copyright 2023-2026 The MITRE Corporation. Licensed under Apache 2.0.",
    "This product incorporates NIST SP 800-53 Rev 5 content. NIST-authored material is in the public domain. Attribution: National Institute of Standards and Technology, U.S. Department of Commerce.",
    "This product uses MITRE EMB3D. Copyright 2024 The MITRE Corporation. Licensed under Apache 2.0.",
    "CREF and CSA mappings adapted for education from MITRE MTR210700R1, Mapping Cyber Resiliency to the CSEIG Cyber Survivability Attributes.",
    "CNSSI 1253, Committee on National Security Systems, Appendix D (2022).",
]
DEFAULT_VERSION = "2026-07-04-v1"
SCHEMAS = {
    "ATT&CK": "ATT_CK",
    "ATLAS": "ATLAS",
    "NIST_800_53_R5": "NIST",
    "EMB3D": "EMB3D",
    "CREF": "CREF",
    "CSA": "CSA",
    "CNSSI_1253": "CNSSI_1253",
}


def read(path):
    with path.open(encoding="utf8") as f:
        return yaml.safe_load(f) if path.suffix in (".yml", ".yaml") else json.load(f)


def dump(obj):
    return json.dumps(
        obj, ensure_ascii=False, sort_keys=True, allow_nan=False, default=str
    )


def write(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        obj
        if isinstance(obj, str)
        else json.dumps(obj, ensure_ascii=False, indent=2, allow_nan=False, default=str)
        + "\n",
        encoding="utf8",
    )


def sha(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def checksum(path):
    write(Path(str(path) + ".sha256"), f"{sha(path)}  {path.name}\n")


def log(stage, status, **details):
    logging.warning(dump(dict(stage=stage, status=status, **details)))


def check(cond, msg):
    if not cond:
        raise ValueError(msg)


def cli(stage, run):
    logging.basicConfig(format="%(message)s")
    p = argparse.ArgumentParser(prog="sstpa-ref-" + stage)
    p.add_argument("--input", type=Path, required=True)
    p.add_argument("--output", type=Path, required=True)
    p.add_argument("--version", default=DEFAULT_VERSION)
    p.add_argument("--dry-run", action="store_true")
    p.add_argument(
        "--offline",
        action="store_true",
        help="Local acquisition and static validation for educational fixtures",
    )
    a = p.parse_args()
    try:
        check(
            re.fullmatch(r"\d{4}-\d\d-\d\d-v[1-9]\d*", a.version),
            "Expected YYYY-MM-DD-vN",
        )
        dt.date.fromisoformat(a.version[:10])
        check(a.input.exists(), f"Missing input {a.input}")
        if a.dry_run:
            log(
                stage,
                "DRY_RUN",
                input=str(a.input),
                output=str(a.output),
                version=a.version,
            )
            return
        result = run(a.input, a.output, a.version, a.offline)
        log(stage, "PASS", output=str(result))
    except Exception as exc:
        log(stage, "FAIL", error=str(exc))
        sys.exit(1)
