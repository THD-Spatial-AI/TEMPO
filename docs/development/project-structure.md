# Project Structure

Where things are in the repository. For how the parts talk to each other at runtime, see the [Codebase Reference](../reference/codebase-reference.md).

---

## Top level

```
TEMPO/
├── src/                    React frontend
├── electron/               Electron main process, preload bridge, installers, updater
├── backend-go/             Go REST API (models, run history, OSM proxy)
├── python/                 Engine and tool services (FastAPI) with their runners and translators
├── osm_processing/         Geofabrik -> PostGIS -> GeoServer scripts
├── scripts/                Verification, release gate, data preparation, reference payloads
├── solvers/                Bundled solver binaries (GLPK, CBC)
├── public/                 Static assets and the example Calliope models
├── build/                  installer.nsh (NSIS install/update/uninstall rules)
├── docs/                   This MkDocs site
├── documentation/          arc42 architecture document (LaTeX + Markdown)
├── landing/                Project website
├── ollama-gateway/         Optional authenticated gateway for a shared Ollama server
├── Dockerfile*, docker-compose*.yml   Engine containers and the GeoServer stack
├── Makefile                Install, run, venv and Docker targets
├── package.json            npm scripts and the electron-builder configuration
└── mkdocs.yml
```

---

## Frontend: `src/`

```
src/
├── main.jsx, App.jsx        Entry; App.jsx switches views with useState (no router), all but Dashboard lazy-loaded
├── context/DataContext.jsx  Global store: models, active model, auto-save (1.5 s debounce, Ctrl+S)
├── components/
│   ├── Creation.jsx         Map editor: drawing modes, Study Area wizard, Tech Library, Save dialog
│   ├── MapView.jsx          Saved-model map
│   ├── Models.jsx, Locations.jsx, Links.jsx, TimeSeries.jsx, Technologies.jsx
│   ├── Run.jsx              Run form, model check, active and completed runs
│   ├── Results.jsx          Results dashboard; tabs in results/tabs/
│   ├── ScenarioStudio.jsx   Year board; parts in scenarioStudio/
│   ├── Export.jsx           Model and results export
│   ├── Settings.jsx, SetupScreen.jsx, ComponentInstaller.jsx
│   ├── creation/            Creation sub-components, SaveModelDialog, TechParameterEditor, draftModel.js
│   ├── profiles/            PV and wind profile dialogs
│   ├── demand/              Substation demand estimate panel
│   ├── map/                 Overlays, demand cells, legend
│   ├── results/             Result maps, SPORES panels, batch comparison
│   ├── shared/              Readiness panel, demand card, log fix links, time-window fields
│   └── ui/                  Buttons, dialogs, icons, confirm
├── services/                Clients and pure logic (see below)
├── hooks/                   Location, technology, polyline and OSM layer state
├── config/                  Carriers, link types, map styles, grid techs, frameworks
├── utils/                   Units, colours, time window, result charts and exports
└── meshGenerator/           Grid mesh from OSM lines (used by the Study Area builder)
```

Key services:

| File | Role |
|---|---|
| `api.js` | Go backend client |
| `calliopeClient.js`, `engineClient.js`, `runService.js` | Engine runs over HTTP + server-sent events; export/import of engine archives |
| `memeClient.js`, `memeFormat.js` | Remote runs on a MEME server |
| `modelReadiness.js` | Model check (`checkModel`), shared issue codes with the engines |
| `scenarioResolver.js` | Applies overrides to a model before sending it to OSeMOSYS or AdOpT-NET0 |
| `calliopeYamlImport.js`, `calliope07Format.js`, `archiveFormat.js` | Model import/export formats |
| `overpassClient.js`, `nominatim.js`, `zonalModelBuilder.js` | Study Area: boundary, grid fetch, network builder |
| `demandServiceClient.js`, `substationDemand.js`, `renewablesClient.js`, `techProfiles.js` | Demand and resource profiles |
| `sporesAnalysis.js`, `sporesFigures.js` | SPORES views and the Lombardi et al. figures |
| `aiClient.js`, `aiContext.js`, `aiPrompts.js`, `aiSettings.js` | Model Advisor |
| `techDatabaseApi.js`, `parameterOntology.js` | Technology catalogue and engine-neutral parameters |

Tests live in `src/**/__tests__/` and run with `npm test`.

---

## Electron: `electron/`

| File | Role |
|---|---|
| `main.cjs` | Windows, IPC handlers, starts the backend and every service, picks ports |
| `preload.cjs` | `window.electronAPI`, the only bridge from the renderer to the OS |
| `setupComponents.cjs`, `engineService.cjs`, `pythonPick.cjs` | Component catalogue, venv creation, Python selection and download |
| `serviceLayer.cjs` | Repairs a missing FastAPI/uvicorn layer in an engine venv before start |
| `servicePorts.cjs` | Port choice; identifies TEMPO services by their `/health` answer |
| `removeVenv.cjs` | Component removal |
| `templateStore.cjs` | Example models: small ones ship with the app, UK and Cambridge are downloaded on first use and cached |
| `updater.cjs` | GitHub release check, download, SHA-256 check, install |
| `ai/providers.cjs`, `ai/keystore.cjs` | Model Advisor provider calls and encrypted key storage |
| `windowControls.cjs` | Custom title bar |

---

## Go backend: `backend-go/`

```
backend-go/
├── main.go                  Flags --port and --db, opens SQLite, starts Gin
└── internal/
    ├── api/                 server.go (routes, CORS), models.go, jobs.go, runs.go, osm.go, techproxy.go
    ├── storage/database.go  SQLite (modernc.org/sqlite, WAL, one connection)
    ├── models/              Go types
    ├── calliope/client.go   Legacy client for the /api/models/:id/run path
    ├── overpass/client.go   Overpass and Nominatim client with caching
    └── geoserver/client.go  GeoServer WFS client
```

Routes are listed in [Backend API](../reference/api-endpoints.md).

---

## Python: `python/`

| Files | Role |
|---|---|
| `calliope_service.py` | FastAPI service for both Calliope engines; `TEMPO_RUNNER_MODULE` picks the runner |
| `calliope_runner.py`, `calliope07_runner.py`, `calliope07_translate.py`, `calliope07_mapping.json` | Calliope 0.6.8 and 0.7 runs; the mapping is the single source of 0.6 to 0.7 renames, also used by the JS export |
| `pypsa_service.py`, `pypsa_runner.py`, `pypsa_translate.py` | PyPSA |
| `osemosys_service.py`, `osemosys_runner.py`, `osemosys_translate.py`, `osemosys_import.py`, `osemosys_timeslices.py`, `osemosys/` | OSeMOSYS with TEMPO's vendored model file |
| `adoptnet0_service.py`, `adoptnet0_runner.py`, `adoptnet0_translate.py` | AdOpT-NET0 |
| `engine_service_base.py` | Shared FastAPI app for the engine services |
| `engine_common.py` | Shared translator helpers: annuity, contract ids, time series rows, link distance, HiGHS options |
| `engine_diagnostics.py` | `/assess` checks and the list of dropped parameters |
| `engine_scenario.py` | Scenario and override resolution for PyPSA |
| `engine_overlay.py`, `parameterOntology.json` | Engine-neutral and engine-specific technology parameters |
| `spores_lombardi.py` | SPORES setup of Lombardi et al. (2020) |
| `renewables_*.py` | PV and wind profiles, weather, atlas layers |
| `demand_*.py`, `demandlib_profile.py` | Substation demand estimation and load shapes |
| `requirements.*.txt` | One pinned dependency set per venv |
| `tests/` | pytest suite |

---

## Scripts: `scripts/`

| Script | Purpose |
|---|---|
| `verify_engines.py` | Solves the reference models on every installed engine and compares them |
| `release_gate.py`, `audit_inputs.py` | Release gate and the build-only input audit |
| `reference_model*.json`, `make_reference_rich.py` | Reference payloads; regenerate the rich one, don't edit it by hand |
| `readiness_cases.json` | Model-check cases shared by the JS checker and `engine_diagnostics` |
| `make_*.py`, `fetch_*.py`, `check_ec_raster.py` | Build the data behind demand estimation |
| `smoke_*.py`, `smoke_*.mjs` | Smoke tests for services |
| `build_linux_wsl.sh`, `download_cbc.ps1`, `install_calliope07.ps1` | Build and install helpers |
