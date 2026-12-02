# Building Block View

## Level 1: System Overview

- **Electron host** (`electron/`). Manages windows and the lifecycle of every other process, installs components, picks ports, runs the updater, and calls LLM providers for Model Advisor. Exposes a narrow API to the renderer through `preload.cjs`.
- **React renderer** (`src/`). The user interface: model editing, map, model checks, run submission, results, scenarios and exports.
- **Go backend** (`backend-go/`). REST API for models and run history, SQLite storage, Overpass, Nominatim and technology catalogue proxies, optional GeoServer access.
- **Engine services** (`python/`). Calliope 0.6.8, Calliope 0.7, PyPSA, OSeMOSYS and AdOpT-NET0, each a FastAPI service in its own virtual environment.
- **Tool services** (`python/`). Renewables profiles (PV and wind) and demand estimation.
- **Optional GIS stack.** PostGIS and GeoServer in Docker, fed by the scripts in `osm_processing/`.

## Level 2: React Renderer

- **State** (`context/DataContext.jsx`). The single store for models, the active model and run state. Saves through the backend with a 1.5 s debounce.
- **Model building** (`Creation.jsx`, `creation/`, `MapView.jsx`, `Locations.jsx`, `Links.jsx`, `Technologies.jsx`, `TimeSeries.jsx`). Map editor, Study Area wizard, Tech Library, parameter editor and lists.
- **Model check** (`services/modelReadiness.js`, `shared/ReadinessPanel.jsx`). Authoring-time checks with Fix links; its issue codes match the engines' `/assess` checks.
- **Runs** (`Run.jsx`, `services/runService.js`, `calliopeClient.js`, `engineClient.js`, `memeClient.js`). Submission, log streaming, cancel and history, locally or on a MEME server.
- **Scenarios** (`ScenarioStudio.jsx`, `scenarioStudio/`, `services/scenarioResolver.js`). Year board, recipe cards, model scenarios and batch runs.
- **Results** (`Results.jsx`, `results/`). Tabs for overview, flow, dispatch, costs, shadow prices, analysis, SPORES, Model Advisor and logs; comparison of runs.
- **Import and export** (`Export.jsx`, `CalliopeYAMLImporter.jsx`, `CSVImportWizard.jsx`, `services/calliope07Format.js`, `archiveFormat.js`).
- **Data services clients** (`overpassClient.js`, `nominatim.js`, `demandServiceClient.js`, `renewablesClient.js`, `techDatabaseApi.js`).

## Level 2: Go Backend

- **api**: Gin router, strict CORS, handlers for models, completed runs, OSM, geocoding and the technology proxy.
- **storage**: SQLite through `modernc.org/sqlite` (no CGO), WAL mode, one connection.
- **overpass**: Overpass and Nominatim client with a short cache.
- **geoserver**: WFS access to the optional GeoServer.
- **calliope**: client for the legacy backend-driven run path, no longer used by the renderer.

## Level 2: Engine Services

Each engine has a service, a runner and (except Calliope 0.6.8) a translator:

- **Calliope 0.6.8**: `calliope_service.py` with `calliope_runner.py`.
- **Calliope 0.7**: the same service with `TEMPO_RUNNER_MODULE=calliope07_runner`; `calliope07_translate.py` and the rename table `calliope07_mapping.json`.
- **PyPSA**: `pypsa_service.py`, `pypsa_runner.py`, `pypsa_translate.py`, with scenario resolution in `engine_scenario.py`.
- **OSeMOSYS**: `osemosys_service.py`, `osemosys_runner.py`, `osemosys_translate.py`, `osemosys_import.py`, `osemosys_timeslices.py` and a vendored model file with a storage extension.
- **AdOpT-NET0**: `adoptnet0_service.py`, `adoptnet0_runner.py`, `adoptnet0_translate.py`.

Shared modules: `engine_service_base.py` (the common HTTP interface), `engine_common.py` (cost, capacity, storage and id conventions, HiGHS options), `engine_diagnostics.py` (checks and dropped-parameter reporting), `engine_overlay.py` with `parameterOntology.json` (engine-neutral and engine-specific technology parameters).
