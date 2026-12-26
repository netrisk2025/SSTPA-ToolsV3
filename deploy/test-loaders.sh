#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
export NEO4J_CONTAINER
NEO4J_CONTAINER=$(docker run -d --rm -e "NEO4J_AUTH=neo4j/$(openssl rand -hex 24)" "${NEO4J_IMAGE:-neo4j:community}")
trap 'docker rm -f "$NEO4J_CONTAINER" >/dev/null' EXIT
source ./load-common.sh
for ((attempt=0;attempt<45;attempt++)); do
  if cypher 'RETURN 1;' >/dev/null 2>&1; then break; fi
  sleep 2
done
for round in 1 2; do
  ./load-reference-data.sh "$@"
  ./load-firesat.sh
  counts=$(cypher 'MATCH (n) OPTIONAL MATCH (n)-[r]->() RETURN count(DISTINCT n), count(r);' | tail -1)
  echo "Pass $round: $counts"
  if ((round==2)); then [[ "$counts" == "$previous" ]]; fi
  previous=$counts
done
