# Crosscutting Concepts

## Result Contract

Every runner returns the same JSON structure: objective and termination condition, capacities keyed `location::tech` (transmission `location::tech:remote`), storage capacities, generation and consumption, dispatch, transmission flow and demand series, costs by technology and location, technology metadata, unmet demand when present, limitations and units. Ids follow Calliope 0.6.8's rules. This contract is the boundary between engines and the rest of the application.

## Cross-Engine Conventions

All translators follow Calliope 0.6.8: investment cost annualised with the capital recovery factor and scaled to the modelled hours, capacity measured on the output side, storage efficiency applied on charge and discharge, and the objective reported without the unmet-demand penalty. The shared helpers in `engine_common.py` hold these rules, and new translators must use them.

## No Silent Loss

A run that solves is not proof that the right problem was solved. Every parameter a translator does not carry is listed in the run's `limitations` and in the log. Before each release that touches an engine, a release gate audits that every input reaches Calliope 0.7 and PyPSA and that their objectives match Calliope 0.6.8 within 1e-5.

## Model Checks

Checks run at authoring time in the renderer (`modelReadiness.js`) and in each engine (`engine_diagnostics.py`, exposed as `/assess`). They share issue codes, pinned by a common test file (`scripts/readiness_cases.json`). Issues are critical (block a run), errors (need confirmation) or warnings. Each issue carries the entity it refers to, so the interface can link to the exact row or map location.

## Units

Models can be built in kW or MW. Runs convert to MW and MWh at the boundary of the store, and results are always shown in MW. Series in the result contract are energy per time step, and the contract states the time-step length.

## Error Handling and Logging

Engine services stream log lines, resource statistics and a final done or error event over server-sent events. The renderer turns entity names and issue codes in logs into links. React error boundaries keep a failing view from blanking the whole app. Notifications report save and run failures.

## Security and Privacy

- The renderer has no Node access; all OS access goes through the preload bridge.
- The Go backend allows only the Electron origin and the local Vite dev server through CORS. It has no authentication.
- Model Advisor keys are encrypted with the operating system's secure storage in the main process; the renderer only learns whether a key exists.
- Model data is sent off the computer only by Model Advisor (except with a local Ollama server) and remote MEME runs.
- Updates are verified against the SHA-256 digest GitHub publishes for each asset.

## Configuration

User preferences (default view, auto-save, update checks, Model Advisor provider and model, MEME server) are kept in the renderer's local storage. API keys are not. Service ports and paths are decided by the main process at startup. A few environment variables override defaults for development, such as `TEMPO_TECH_UPSTREAM_URL` and `TEMPO_<SERVICE>_PORT`.

## Testing

- JavaScript unit tests with Vitest (`src/**/__tests__`).
- Python unit tests with pytest (`python/tests`), some inside the matching engine environment.
- Cross-engine verification on reference models (`scripts/verify_engines.py`) and the release gate (`scripts/release_gate.py`, `scripts/audit_inputs.py`).
