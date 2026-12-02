# Development Setup

How to run TEMPO from source and check changes.

---

## Prerequisites

| Tool | Version | For |
|---|---|---|
| Node.js | 22 | Frontend and Electron |
| Go | 1.26 | Backend |
| Python | 3.11 and 3.12 | Engine services: 3.11 for Calliope 0.6.8, 3.12 for the others |
| Git | any | |
| Docker with Compose v2 | optional | Engines in containers, GeoServer + PostGIS |

On Linux, macOS or Git Bash, `make check` lists what is missing and `make bootstrap` installs Node, Go and Docker.

---

## Quick path

```bash
git clone https://github.com/THD-Spatial-AI/TEMPO.git
cd TEMPO
npm install
npm run build:go          # Windows; on Linux/macOS: cd backend-go && go build -o backend .
npm run dev:electron
```

`npm run dev:electron` starts Vite on `http://localhost:5173`, waits for it, and opens Electron. Electron then starts the Go backend from `backend-go/` and every engine service whose Python environment it finds in the user-data folder. Missing engines can be installed from the setup screen, exactly as in the packaged app.

---

## Make targets

`make help` lists them all. The common ones:

| Target | What it does |
|---|---|
| `make install` | Node and Go dependencies, backend binary, `.env`, all Docker images |
| `make install-native` | The same, with native Python venvs (`.venv-*/`) instead of Docker images |
| `make up` / `make down` | Start or stop every Docker service |
| `make up-engines` | Start only the engine containers |
| `make dev` | Vite + Electron |
| `make web` | Vite only, in the browser |
| `make backend-run` | Go backend on :8082, needed for `make web` |
| `make test` | JS tests |
| `make venv-calliope`, `venv-calliope07`, `venv-pypsa`, `venv-osemosys`, `venv-adoptnet0`, `venv-osm` | One native venv |

---

## Browser-only mode

```bash
make backend-run          # terminal 1: Go backend on :8082
npm run dev               # terminal 2: Vite on :5173
```

Vite proxies `/api` and `/tech` to the backend (see `vite.config.js`). The renderer calls the engine services directly on their default ports (5000 to 5006), so start the ones you need. Features that need Electron are not available in the browser: the setup screen, engine install, Model Advisor (keys live in the main process), and in-app updates.

---

## Running an engine service by hand

Every engine is a FastAPI app. To debug one outside Electron:

```bash
# Calliope 0.6.8, from the repository root
.venv-calliope/Scripts/python -m uvicorn python.calliope_service:app --port 5000

# Calliope 0.7: same service, other runner
TEMPO_RUNNER_MODULE=calliope07_runner .venv-calliope07/Scripts/python -m uvicorn python.calliope_service:app --port 5002
```

The other engine services are `python/pypsa_service.py`, `osemosys_service.py` and `adoptnet0_service.py`. Every engine service exposes `/health`, `/assess`, `/run`, `/run/{id}/stream` (server-sent events), `/run/{id}/result` and `DELETE /run/{id}`; PyPSA, OSeMOSYS and AdOpT-NET0 also have `/export` and `/import`.

The two tool services have their own endpoints: `renewables_service.py` (`/pv`, `/wind`, `/optimise-orientation`, `/turbines`) and `demand_service.py` (`/estimate`, `/shape`, `/data/status`, `/data/ensure`).

Or run them in Docker: `make up-engines`.

!!! warning "Calliope 0.6.8 pins"
    Calliope 0.6.8 needs Python 3.9 to 3.11, numpy 1.23.5, pandas 1.5.3 and scipy 1.10.1. Calliope 0.7 needs pyomo 6.8.2 exactly. Don't loosen these pins without running the release gate.

---

## Tests

```bash
npm test                                           # JS: vitest, src/**/__tests__
npm run lint                                       # ESLint
python -m pytest python/tests -q                   # Python unit tests
python -m pytest python/tests/test_calliope07_translate.py -v   # runs without an engine venv
```

Some Python tests import an engine and only run inside that engine's venv.

---

## Checking the engines

Run these after changing a runner or translator.

```bash
# Solve the reference models on every installed engine and compare with Calliope
python scripts/verify_engines.py --auto

# Release gate: input audit plus objective equivalence with 0.6.8 on week payloads
python scripts/release_gate.py --auto week_full.json week_power.json

# Only the input audit: every 0.6.8 input must reach the 0.7 model and the PyPSA network
python scripts/audit_inputs.py --auto path/to/payload.json
```

`--auto` finds the engine venvs in the user-data folder. A run that ends `optimal` is not enough: the gate checks that each engine solved the same problem. The release gate is required before any release that touches an engine.

---

## Environment variables

None are needed for development. Useful ones:

| Variable | Effect |
|---|---|
| `TEMPO_TECH_UPSTREAM_URL` | Technology catalogue the backend proxies to (default `https://otdb.th-deg.de`) |
| `TEMPO_UPDATE_TEST_VERSION` | Pretend to be an older version to test the updater (dev builds only) |
| `TEMPO_<ENGINE>_PORT` | Preferred port for a service, e.g. `TEMPO_PYPSA_PORT` |

`make env` creates `.env` from `.env.example` with defaults for the Docker ports.
