# SSTPA Tools V3

[![License: MIT-NoClaude-OpenAI-1.0](https://img.shields.io/badge/License-MIT--NoClaude--OpenAI--1.0-da1e28.svg)](LICENSE)

Model-Based System Security Engineering (MBSSE) workbench implementing the **Systems Security-Theoretic Process Analysis (SSTPA)** methodology per `SSTPA Tool SRS V7` and `SSTPA Methodology White Paper v17`.

Clean-slate rebuild featuring a Go + Neo4j Community backend, deterministic SysML v2.0 / KerML 1.0 bidirectional interchange (`G2M`/`M2G`), and an Apple-minimalist unified desktop workspace where all 17 Add-on Tools present models directly in authentic **SysML v2.0**, **KerML 1.0**, and **GSN Community Standard v3** notation.

## Architecture

| Directory | Contents |
|---|---|
| `backend/` | Go 1.26 REST API (`chi`), dual ACID `GraphStore` (`Neo4jStore` Cypher-25 + `MemoryStore`), canonical 39-label schema, single `/api/commit` pipeline, Trace/Loss/Controls/Goal Keeper/Reports engines, SysML 2.0 / KerML 1.0 `G2M`/`M2G` engine (`internal/model/`), SHA-384 auth + RBAC, Prometheus `/metrics` |
| `frontend/` | Tauri v2 + React 19 + TypeScript 5 + Vite 7 unified workspace (multi-tab, split pane, pop-out windows, Light & Dark modes, local ELK Layered layout, native SysML v2.0 / KerML 1.0 / GSN v3 SVG renderers, all 17 Add-on Tools) |
| `startup/` | Tauri v2 desktop launcher (backend lifecycle, SHA-384 auth, private session handoff, clean shutdown) |
| `deploy/` | 7-service Docker Compose stack (`caddy`, `backend`, `neo4j:community`, `otel-collector`, `prometheus`, `tempo`, `grafana`) across isolated `edge` and `backend` networks |
| `sustainment/` | Offline Python 3.12+ 5-stage reference-data pipeline (`acquire` → `normalize` → `transform` → `validate` → `package`) covering MITRE ATT&CK, ATLAS, EMB3D, NIST SP 800-53 Rev 5, CNSSI 1253, CREF, and CSA |
| `example-data/` | Clean-slate FireSat multi-tier aerospace example model (`CAP_0` → `SYS_1.1.2_0` Fire Detection Payload) with validator and Cypher/JSON seeds |
| `installer/` | Cross-platform packaging scripts, install/uninstall helpers (Linux, macOS, Windows), SHA-256 manifests, and CycloneDX SBOM |

## Quick Start

### Local Development (In-Memory ACID Store + FireSat & Reference Seeds)

```bash
# Terminal 1 — Go backend
cd backend
STORE_DRIVER=memory \
FIRESAT_SEED_PATH=../example-data/firesat/firesat-seed.json \
REFERENCE_SEED_PATH=../sustainment/seed/reference-seed.json \
SEED_DEV_USERS=true \
go run ./cmd/sstpa-backend

# Terminal 2 — Unified Workspace UI
cd frontend
npm install && npm run dev
```

### Full Docker Stack (Neo4j CE + Caddy TLS + OTel / Tempo / Prometheus / Grafana)

```bash
cd deploy && docker compose up -d
./load-reference-data.sh ../sustainment/seed/reference-seed.cypher
./load-firesat.sh ../example-data/firesat/firesat-seed.cypher
```

## Verification

```bash
# Backend unit, race, SysML/KerML round-trip, and FireSat integration tests
cd backend && go test -race ./...

# Frontend typecheck, unit tests, and production bundle
cd frontend && npm run build && npm test

# Sustainment & FireSat validation
python3 -m unittest discover -s sustainment/tests
python3 example-data/validate_firesat.py

# Installer smoke package + SBOM
./installer/scripts/build-package.sh --skip-tauri --skip-docker --skip-reference-data
```

## License

Copyright (c) 2025–2026 Nicholas Triska.

Licensed under the **MIT + No Claude or OpenAI License (`MIT-NoClaude-OpenAI-1.0`)** (`SPDX-License-Identifier: LicenseRef-MIT-NoClaude-OpenAI-1.0`). Permissive MIT terms apply to all users and organizations **except Anthropic, PBC and OpenAI** (including their affiliates, personnel, crawlers, and training pipelines), to whom no rights are granted. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
