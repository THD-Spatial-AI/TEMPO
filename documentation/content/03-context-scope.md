# Context & Scope

TEMPO is a desktop application used by one person at a time. It sits between the user, the optimisation engines it runs locally, and a set of external data services.

## Business Context

The user works only through the graphical interface.

Inputs from the user:

- model structure: locations, links, technologies, time series, scenarios and overrides
- model settings: time window, mode, model unit, engine and solver options
- study areas (a place name), demand estimation and resource profile requests
- requests to run, compare and export models and results
- imported model archives in Calliope, PyPSA, OSeMOSYS or AdOpT-NET0 format

Outputs to the user:

- the model on an interactive map, with OpenStreetMap infrastructure and weather overlays
- model checks with links to the item that needs fixing
- live solver logs, then results as charts, maps and tables
- exported model archives for every engine, and results as CSV, PNG and SVG

## Technical Context

External systems the application talks to:

- **Engine services (local).** One FastAPI process per installed engine, started by Electron and called by the renderer over HTTP with server-sent events for logs.
- **Nominatim.** Place search and boundaries for study areas.
- **Overpass API.** Power lines, substations and plants inside a study area. Several public mirrors are tried; some are reached through the Go backend.
- **Open-Meteo (ERA5).** Hourly weather for PV and wind profiles, fetched by the renewables service.
- **opentech-db** (`otdb.th-deg.de`). Technology catalogue, reached through the Go backend's `/tech` proxy.
- **GitHub.** Release check and installer download for in-app updates, release notes for the What's New dialog, and download of the larger example models.
- **MEME server (optional).** Remote execution of large runs.
- **LLM providers (optional).** Anthropic, Google, OpenAI, Groq, any OpenAI-compatible endpoint, or a local Ollama server, used by Model Advisor with the user's own key.
- **Docker (optional).** PostGIS and GeoServer for a local OpenStreetMap snapshot, and container fallbacks for engines whose environment is missing.

Model data leaves the computer only through Model Advisor (except with Ollama) and remote MEME runs, and only when the user starts them.
