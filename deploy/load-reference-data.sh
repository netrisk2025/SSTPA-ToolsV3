#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/load-common.sh"
file=${1:-"$root/sustainment/seed/reference-seed.cypher"}
verify_sha "$file"
if [[ "$file" == *.tar.gz ]]; then
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  tar -xOzf "$file" validation-report.json > "$tmp/report"
  grep -q '"status": "VALIDATED: PASS"' "$tmp/report"
  expected=$(awk '/"nodes":/{gsub(/,/, "", $2); print $2; exit}' "$tmp/report")
  script=$(basename "$file" .tar.gz)
  tar -xOzf "$file" "${script/sstpa-ref-data-/sstpa-ref-load-}.cypher" > "$tmp/load.cypher"
  file="$tmp/load.cypher"
else
  expected=$(grep -o '`_ReadOnly`: true' "$file" | wc -l | tr -d ' ')
fi
[[ "$expected" =~ ^[1-9][0-9]*$ ]]
load_script "$file"
actual=$(cypher 'MATCH (n) WHERE n._ReadOnly = true RETURN count(n);' | tail -1)
[[ "$actual" == "$expected" ]] || { echo "Expected $expected reference nodes, got $actual" >&2; exit 1; }
