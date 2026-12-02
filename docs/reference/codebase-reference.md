# Codebase Reference

How TEMPO's processes start, talk to each other, and move a model from the editor to a result. For where files live, see [Project Structure](../development/project-structure.md).

---

## Processes

| Process | Language | Default port | Started by |
|---|---|---|---|
| Electron main | Node.js (CommonJS) | | The user |
| Renderer | React 19 in Chromium | | Electron |
| Go backend | Go, Gin, SQLite | 8082 | Electron, with `--port` and `--db <userData>/calliope.db` |
| Calliope 0.6.8 service | Python, FastAPI | 5000 | Electron, from `calliope-venv` |
| AdOpT-NET0 service | Python | 5001 | Electron, from `adoptnet0-venv` |
| Calliope 0.7 service | Python (same app, `TEMPO_RUNNER_MODULE=calliope07_runner`) | 5002 | Electron, from `calliope07-venv` |
| PyPSA service | Python | 5003 | Electron, from `pypsa-venv` |
| OSeMOSYS service | Python + GLPK | 5004 | Electron, from `osemosys-venv` |
| Renewables service | Python | 5005 | Electron, from `renewables-venv` |
| Demand service | Python | 5006 | Electron, from `demand-venv` |
| PostGIS, GeoServer | Docker | 5432, 8081 | Electron or `make up-geoserver`, optional |

### Startup

1. Electron reads which components are installed.
2. For each service it picks a port (`electron/servicePorts.cjs`). If the default is taken, it checks the occupant's `/health` answer: a TEMPO service of the right kind is reused, anything else (often another project's Docker container) makes TEMPO move to the next free port.
3. Before starting an engine, `serviceLayer.cjs` repairs a missing FastAPI/uvicorn layer in its venv, and dependency pins are re-synced.
4. Services start natively from their venvs. If a venv is missing and Docker is running, the engine's container is the fallback.
5. If required pieces are missing, the renderer shows the setup screen.

The renderer never hardcodes ports. It asks the main process with `window.electronAPI.getBackendURL()` and `getServiceURLs()`.

---

## Renderer ↔ main process

`electron/preload.cjs` exposes `window.electronAPI`; the renderer has no Node access. Adding a capability takes three changes:

1. `preload.cjs`: expose a function that calls `ipcRenderer.invoke('<channel>', …)`.
2. `main.cjs`: `ipcMain.handle('<channel>', handler)`.
3. The React code that calls it.

Main-process duties reached this way: service URLs and status, component install/remove and progress events, Python selection, templates, file dialogs, updates, window controls, and Model Advisor.

---

## Saving a model

`src/context/DataContext.jsx` holds every model and the active one. Edits mark the model dirty; with auto-save on, it is saved 1.5 s after the last change (`Ctrl+S` saves at once).

```
DataContext ──PUT /api/models/:id──▶ Go backend ──▶ SQLite models table (JSON blob)
```

If the backend is unreachable, models are kept in `localStorage` (`calliopeModels`) until it is back. Time series travel inside the model as CSV text, which is why the backend accepts bodies up to 256 MB.

---

## Running a model

```
Run page / Scenario Studio
  │  modelReadiness.checkModel()          JS model check (critical blocks, errors confirm)
  │  POST <engine>/assess                 engine's own check: what it approximates or drops
  ▼
calliopeClient.js / engineClient.js      pick the service URL for the engine
  ▼
runService.js
  POST <engine>/run           -> {job_id}
  GET  <engine>/run/{id}/stream   SSE: log, stats (CPU/RAM every ~10 s), done, error
  GET  <engine>/run/{id}/result   full result
  DELETE <engine>/run/{id}        cancel
  ▼
DataContext ──POST /api/completed-runs──▶ Go backend (run history)
```

Engine choice: Calliope models with `modelConfig.calliopeVersion` starting with `0.7` go to the 0.7 service; other Calliope runs go to 0.6.8. The Framework selector on the Run page picks PyPSA, OSeMOSYS or AdOpT-NET0.

Scenarios: the Calliope services receive the scenario and override names and apply them natively. PyPSA resolves them itself (`python/engine_scenario.py`). For OSeMOSYS and AdOpT-NET0, `src/services/scenarioResolver.js` applies the overrides to a copy of the model before sending it.

Remote runs take a different path: `memeClient.js` converts the model to MEME's format, submits it to the configured server and polls its log.

---

## The result contract

Every runner returns the same JSON, so Results, Scenario Studio and the exports have no engine-specific code.

| Key | Content |
|---|---|
| `objective`, `termination_condition` | System cost (excluding the unmet-demand penalty) and solver status |
| `capacities` | `{"loc::tech": value}`; transmission keyed `loc::tech:remote`, both ends reported |
| `storage_capacities` | Storage energy per location and tech |
| `generation`, `consumption` | Production; demand techs in `consumption` |
| `dispatch`, `transmission_flow`, `demand_timeseries`, `timestamps` | Series, energy per time step |
| `costs_by_tech`, `costs_by_location` | Include negative costs (revenues); sum to the objective |
| `tech_metadata`, `tech_parents` | Names, colours, types |
| `unmet_demand_timeseries`, `unmet_demand_by_location`, `total_unmet_demand_mwh` | Only when demand went unmet |
| `limitations` | Every input parameter the engine's translation did not carry |
| `units` | What each field holds, and `timestep_hours` |

Ids follow Calliope 0.6.8's rules (`engine_common.contract_id`, locations lowercased). All runners follow the same cost, capacity and storage conventions; `scripts/verify_engines.py` and `scripts/release_gate.py` check them.

---

## Engine translation

Each non-Calliope engine has a `*_translate.py` that turns TEMPO's internal model (Calliope 0.6 structure) into the engine's own model, using shared helpers in `python/engine_common.py`. Calliope 0.7 uses `calliope07_translate.py` and the rename table `calliope07_mapping.json`, which the JS export reads too.

A translator never drops a key silently: `engine_diagnostics.dropped_parameter_issues` (and `pypsa_translate.untranslated_keys`) put every untranslated key into the run's `limitations`.

Engine-neutral technology parameters come from `python/parameterOntology.json`. Engine-specific values live in `engineParams` and are applied by `engine_overlay.py`.

---

## Model Advisor

```
AIAnalysisTab ─ aiContext.buildResultContext() ─ aiClient.streamAI()
     │ IPC 'ai:send'                                   ▲ IPC 'ai:stream' (text deltas)
     ▼                                                 │
electron/ai/providers.cjs ── HTTPS ──▶ Anthropic / Gemini / OpenAI / Groq / Ollama / compatible
electron/ai/keystore.cjs  (keys encrypted with safeStorage in userData/ai-keys.json)
```

The renderer never sees a key, only a `hasKey` flag. Adding a provider means an adapter in `ADAPTERS` (`providers.cjs`) and an entry in `AI_PROVIDERS` (`src/services/aiSettings.js`).

---

## Updates

`electron/updater.cjs` reads the latest GitHub release, chooses the asset for the install type (NSIS, AppImage, `.deb`), checks its SHA-256 digest and installs it. Release rules are in [Building the Desktop App](../development/building.md#releasing).
