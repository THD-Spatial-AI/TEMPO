# Solution Strategy

## One internal model, many engines

TEMPO stores a model in one internal format based on the Calliope 0.6 structure. Each engine has a translator that turns this format into the engine's own model at run time. The alternative, a separate model per engine, would have made cross-engine comparison impossible to keep consistent.

All runners return the same result contract (objective, capacities, generation, dispatch, costs and so on). The results views, Scenario Studio and the exports read only this contract and contain no engine-specific code.

## One process per engine

The engines' Python dependencies conflict (Calliope 0.6.8 needs numpy 1.23, the others need much newer stacks). Each engine therefore has its own virtual environment and runs as a separate FastAPI service with the same HTTP interface: `/health`, `/assess`, `/run`, a server-sent-event log stream, `/result` and cancel. A shared base (`engine_service_base.py`) provides this interface, and one client module in the renderer (`runService.js`) speaks it.

## Electron as host and installer

Electron hosts the React renderer and manages every other process. On first start it installs the components the user chooses: it downloads a suitable Python if needed, creates the virtual environments, and pins their dependencies. It picks free ports, starts the services, and updates the application from GitHub releases.

## Go for persistence and proxies

A small Go backend stores models and run history in SQLite and proxies calls the renderer cannot make directly (some Overpass mirrors, the technology catalogue). Go compiles to one static binary with no runtime to install.

## Renderer calls the engines directly

The renderer submits runs to the engine services itself and streams their logs. The Go backend is not in the run path. This keeps the backend small and lets the same run client serve the Run page, Scenario Studio and batch runs.

## Correctness is tested against the reference engine

Calliope 0.6.8 is the reference. Shared translator helpers (`engine_common.py`) hold the cost, capacity and storage conventions. A cross-engine verifier and a release gate check that Calliope 0.7 and PyPSA receive every input and reach the 0.6.8 objective. Parameters a translator cannot carry are listed in the run's limitations instead of being dropped silently.

## Map-first, data-driven model building

Models are drawn on a MapLibre/Deck.gl map. The Study Area tool builds a zonal model from a place name with OpenStreetMap data fetched live, so no local GIS stack is needed. Local services add demand estimation and weather-based profiles.
