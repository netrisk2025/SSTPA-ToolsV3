#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if command -v sha256sum >/dev/null; then sha256sum -c SHA256SUMS; else shasum -a 256 -c SHA256SUMS; fi
if [[ -f images.tar ]]; then docker image load -i images.tar; fi
if [[ ! -f deploy/.env ]]; then
  umask 077
  {
    echo "NEO4J_PASSWORD=$(openssl rand -hex 24)"
    echo "GRAFANA_PASSWORD=$(openssl rand -hex 24)"
    echo 'SSTPA_HOST=localhost'
  } > deploy/.env
fi
docker compose --env-file deploy/.env -f deploy/docker-compose.yml up -d --no-build --pull never --wait
echo "SSTPA started at https://localhost. See README.md for the local certificate."
