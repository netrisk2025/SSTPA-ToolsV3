#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root"
tauri=1 docker_build=1 reference=1
for option in "$@"; do
  case "$option" in
    --skip-tauri) tauri=0 ;;
    --skip-docker) docker_build=0 ;;
    --skip-reference-data) reference=0 ;;
    *) echo "Unknown option $option" >&2; exit 2 ;;
  esac
done
version=${SSTPA_VERSION:-3.0.0}
[[ "$version" =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]*$ ]] || exit 2
mkdir -p installer/dist
stage=$(mktemp -d "$root/installer/dist/.build-XXXXXXXX")
trap 'rm -rf "$stage"' EXIT
dest="$stage/sstpa-$version"
mkdir -p "$dest/deploy" "$dest/example-data/firesat"
cp installer/templates/* installer/README.md "$dest/"
cp deploy/{Caddyfile,docker-compose.yml,otel-collector.yaml,prometheus.yml,tempo.yaml,load-*.sh} "$dest/deploy/"
cp -R deploy/grafana "$dest/deploy/"
cp example-data/firesat/firesat-seed.* "$dest/example-data/firesat/"
python3 example-data/validate_firesat.py
if ((reference)); then
  (cd sustainment && python3 -m sstpa_sustainment.pipeline --input offline.yml --output "$stage/reference")
  cp "$stage"/reference/artifacts/* "$dest/"
  mkdir -p "$dest/sustainment/seed"
  cp sustainment/seed/reference-seed.* "$dest/sustainment/seed/"
fi
if ((tauri)); then
  # Allow a signed, platform-specific build from a separate build host.
  if [[ -n "${TAURI_BUNDLE:-}" ]]; then
    mkdir "$dest/desktop"
    cp -R "$TAURI_BUNDLE" "$dest/desktop/"
  else
    app=${TAURI_DIR:-startup}
    (cd "$app" && npm ci && npm run tauri build)
    cp -R "$app/src-tauri/target/release/bundle" "$dest/desktop"
  fi
fi
if ((docker_build)); then
  export NEO4J_PASSWORD=build-placeholder GRAFANA_PASSWORD=build-placeholder
  compose=(docker compose -f deploy/docker-compose.yml)
  "${compose[@]}" pull --ignore-buildable
  "${compose[@]}" build
  "${compose[@]}" config --images > "$dest/images.txt"
  images=()
  while IFS= read -r image; do images+=("$image"); done < "$dest/images.txt"
  docker image save -o "$dest/images.tar" "${images[@]}"
fi
python3 installer/scripts/package_files.py "$dest" "$version" "$root/installer/dist"
