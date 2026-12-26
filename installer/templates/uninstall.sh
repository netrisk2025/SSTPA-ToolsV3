#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
docker compose --env-file deploy/.env -f deploy/docker-compose.yml down
echo "Stopped SSTPA. Named volumes and deploy/.env were preserved."
