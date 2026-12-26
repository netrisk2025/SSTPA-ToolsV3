#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/load-common.sh"
file=${1:-"$root/example-data/firesat/firesat-seed.cypher"}
verify_sha "$file"
required=$(grep -c 'MERGE (a)-\[r:REFERENCES\]' "$file")
load_script "$file"
actual=$(cypher 'MATCH (n {Creator:"SSTPA Tools"})-[r:REFERENCES]->() RETURN count(r);' | tail -1)
[[ "$actual" == "$required" ]] || { echo "Expected $required FireSat references, got $actual. Load reference data first." >&2; exit 1; }
