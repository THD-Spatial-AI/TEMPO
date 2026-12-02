# Architectural Decisions

## ADR-01: Electron as Desktop Shell

**Context**: The tool must run as a desktop program on Windows and Linux, manage several local processes, and install software for the user.

**Decision**: Wrap the React application in Electron. The main process owns process management, installation and updates.

**Consequences**: The package is larger than a native application, but the interface is one web codebase, and Node gives the main process everything it needs to manage Python environments and services.

## ADR-02: Separate Go Process for Persistence

**Context**: Models need durable local storage, and some external services cannot be called from the renderer because of CORS.

**Decision**: A standalone Go backend with SQLite (`modernc.org/sqlite`, no CGO) and a small REST API.

**Consequences**: One more process to start and monitor. In exchange the backend is a single static binary, simple to package for both platforms.

## ADR-03: One FastAPI Service per Engine

**Context**: The engines need mutually incompatible Python dependency stacks.

**Decision**: Each engine runs in its own virtual environment as a FastAPI service with an identical HTTP interface. Calliope 0.6.8 and 0.7 share one service file and choose their runner through `TEMPO_RUNNER_MODULE`.

**Consequences**: Several processes and environments to install and keep healthy, handled by the setup screen, the service-layer repair and pin re-sync at start. Engines can be installed, removed or replaced independently, and the renderer needs one run client for all of them.

## ADR-04: Renderer Calls the Engine Services Directly

**Context**: The first versions sent runs through the Go backend, which made log streaming and batch runs complicated.

**Decision**: The renderer submits runs to the engine services and reads their server-sent-event streams. Finished runs are saved in the backend afterwards.

**Consequences**: The backend stays small. The renderer must learn the service addresses from the main process, because ports are chosen at startup. The old backend run routes remain but are unused.

## ADR-05: Calliope 0.6 Structure as the Internal Model

**Context**: Users came from Calliope 0.6.8 and existing studies are written for it.

**Decision**: Keep the internal model in Calliope 0.6 structure and translate to Calliope 0.7, PyPSA, OSeMOSYS and AdOpT-NET0. The 0.6 to 0.7 renames live in one JSON table read by both the Python runner and the JS exporter.

**Consequences**: Calliope 0.6.8 needs no translator and is the natural reference. Every other engine needs a translator, and gaps must be reported as limitations.

## ADR-06: Calliope 0.6.8 as the Correctness Reference

**Context**: Versions 4.2.1 to 4.2.3 ran Calliope-Italy on 0.7 and PyPSA to an optimal status while solving a different problem (about 8 percent below 0.6.8).

**Decision**: A release that touches an engine must pass a gate: a build-only audit that every 0.6.8 input reaches the other models, and objective equivalence within 1e-5 on reference week payloads.

**Consequences**: Releases take longer to prepare. Silent translation errors are caught before they reach users.

## ADR-07: Live OpenStreetMap Data for Study Areas

**Context**: The original workflow needed Docker, PostGIS, GeoServer and a downloaded extract before any grid data appeared.

**Decision**: Fetch boundaries from Nominatim and the grid from public Overpass mirrors at the time of use. Keep the PostGIS/GeoServer pipeline as an optional command-line path.

**Consequences**: Works anywhere with an internet connection and no setup. Depends on public servers that can be slow or busy, which the client handles by trying mirrors in turn.

## ADR-08: No Authentication on Local Services

**Context**: TEMPO is a single-user desktop tool.

**Decision**: The backend and engine services have no authentication. The backend restricts browser access through CORS.

**Consequences**: Acceptable on a personal machine. The backend binds to all interfaces, so on shared networks its port should be closed in the firewall; binding it to the loopback interface would remove this risk.
