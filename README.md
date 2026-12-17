# TEMPO: Tool for Energy Model Planning and Optimization

[![Docs](https://img.shields.io/badge/docs-MkDocs-blue)](https://thd-spatial-ai.github.io/TEMPO/)
[![GitHub Release](https://img.shields.io/github/v/release/THD-Spatial-AI/TEMPO)](https://github.com/THD-Spatial-AI/TEMPO/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)
[![GitHub Discussions](https://img.shields.io/github/discussions/THD-Spatial-AI/TEMPO)](https://github.com/THD-Spatial-AI/TEMPO/discussions)

TEMPO is a desktop app for building energy system models on a map, solving them with one of five optimisation engines, and reading the results. It is developed at [TH Deggendorf](https://www.th-deg.de).

To use the app, download the installer from [GitHub Releases](https://github.com/THD-Spatial-AI/TEMPO/releases/latest):

- Windows: `TEMPO Setup x.y.z.exe`
- Linux: `TEMPO-x.y.z.AppImage` or `tempo_x.y.z_amd64.deb`

On first start, a setup screen installs Python and the engines you pick. Installed copies update themselves from GitHub Releases.

## What you can do with it

- Draw locations and links on a map, or search a place name and let TEMPO build a zonal model from the OpenStreetMap grid of that area.
- Estimate substation demand from gridded consumption data, and calculate PV and wind profiles from ERA5 weather.
- Pick technologies from the [opentech-db](https://otdb.th-deg.de) catalogue and set their parameters once for every engine.
- Run the same model on Calliope 0.6.8, Calliope 0.7, PyPSA, OSeMOSYS or AdOpT-NET0. Each engine returns the same result format.
- Build year-by-year scenarios in Scenario Studio, run SPORES (near-optimal alternatives), or send runs to a remote MEME server.
- Compare runs, export maps, charts and CSV data, and ask an LLM of your choice to explain a run (Model Advisor, bring your own key).
- Import and export Calliope 0.6 and 0.7 YAML, PyPSA, OSeMOSYS (otoole) and AdOpT-NET0 archives.

## Engines

| Engine | Default solver | Service port |
|---|---|---|
| Calliope 0.6.8 (always installed) | HiGHS | 5000 |
| Calliope 0.7 | HiGHS | 5002 |
| PyPSA 0.35 | HiGHS | 5003 |
| OSeMOSYS (otoole + GLPK) | GLPK | 5004 |
| AdOpT-NET0 | HiGHS | 5001 |

Ports are defaults. TEMPO picks a free port at startup if one is taken.

## Running from source

Prerequisites: Node.js 22, Go 1.26, Git. The engines need Python 3.11 (Calliope 0.6.8) and Python 3.12 (the other engines). Docker is optional.

```bash
git clone https://github.com/THD-Spatial-AI/TEMPO.git
cd TEMPO
npm install
npm run build:go        # Windows: backend-go/backend.exe
npm run dev:electron    # Vite on :5173 + Electron
```

On Linux or macOS, build the backend with `cd backend-go && go build -o backend .` instead.

Electron starts the Go backend and the engine services itself. If an engine is missing, the setup screen offers to install it into `%APPDATA%\TEMPO`.

With `make` available (Linux, macOS, or Git Bash on Windows):

```bash
make help               # list targets
make install            # Node/Go deps, backend, Docker images
make dev                # Vite + Electron
make install-native     # same, with native Python venvs instead of Docker
```

Run the tests:

```bash
npm test                                  # JS (vitest)
python -m pytest python/tests -q          # Python, needs the matching engine venv for some tests
python scripts/verify_engines.py --auto   # cross-engine comparison on the reference models
```

## Building installers

```bash
npm run dist            # Windows  -> release/TEMPO Setup x.y.z.exe
npm run dist:linux      # Linux    -> release/TEMPO-x.y.z.AppImage
npm run dist:all        # both
```

Pushing a `v*` tag runs `.github/workflows/release.yml`, which builds and publishes both. See [Building the Desktop App](docs/development/building.md) for the release rules the in-app updater depends on.

## Stack

| Layer | Technology |
|---|---|
| Desktop shell | Electron 40, electron-builder |
| Frontend | React 19, Vite 7, Tailwind CSS, MUI, MapLibre GL 6, Deck.gl 9 |
| Backend | Go + Gin, SQLite (`modernc.org/sqlite`), port 8082 |
| Engine services | Python, FastAPI, one virtual environment per engine |
| Map data | OpenStreetMap through Overpass and Nominatim; optional GeoServer + PostGIS |

## Documentation

- User and developer guide: [`docs/`](docs/index.md), published at <https://thd-spatial-ai.github.io/TEMPO/>. Run `mkdocs serve` to read it locally.
- Architecture (arc42, LaTeX): [`documentation/`](documentation/).
- Release history: [`CHANGELOG.md`](CHANGELOG.md).
- Contributing: [`CONTRIBUTING.md`](CONTRIBUTING.md).

Contact: ricardo.miranda-castillo@th-deg.de
