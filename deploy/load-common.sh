#!/usr/bin/env bash
set -euo pipefail
base=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
root=$(dirname "$base")
verify_sha() {
  local expected actual
  read -r expected _ < "$1.sha256"
  if command -v sha256sum >/dev/null; then
    actual=$(sha256sum < "$1")
  else
    actual=$(shasum -a 256 < "$1")
  fi
  [[ "$expected" =~ ^[a-fA-F0-9]{64}$ && "$expected" == "${actual%% *}" ]] || { echo "Checksum mismatch for $1" >&2; exit 1; }
}
cypher() {
  local runner=(docker compose -f "$base/docker-compose.yml" exec -T neo4j)
  if [[ -n "${NEO4J_CONTAINER:-}" ]]; then runner=(docker exec -i "$NEO4J_CONTAINER"); fi
  "${runner[@]}" sh -ec 'export NEO4J_USERNAME=neo4j NEO4J_PASSWORD="${NEO4J_AUTH#*/}"; exec cypher-shell --format plain --fail-fast "$@"' sh "$@"
}
load_script() {
  { echo ':begin'; cat "$1"; echo ':commit'; } | cypher
}
