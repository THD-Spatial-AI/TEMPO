# Runtime View

## Scenario 1: Application Startup

1. Electron starts and reads which components are installed.
2. For each service it chooses a port. If the default is taken, it asks the occupant's `/health` endpoint what it is. A matching TEMPO service is reused; anything else makes TEMPO take the next free port.
3. It starts the Go backend with the port and the path of `calliope.db` in the user-data folder.
4. For each installed engine and tool it repairs the service layer if needed and starts the service from its virtual environment. If an environment is missing and Docker runs, the engine's container is used instead.
5. The renderer loads, asks the main process for the backend and service URLs, and fetches the models. If required components are missing it shows the setup screen.
6. The updater checks GitHub for a newer release.

## Scenario 2: Building a Model from a Study Area

1. The user types a place name in Creation. The renderer queries Nominatim and shows matching areas.
2. For the chosen area it fetches the boundary and queries Overpass for power lines, substations and plants inside it, trying several mirrors.
3. The network builder joins lines into a mesh, connects substations and plants, and shows a preview on the map.
4. Optionally, the demand service estimates each substation's yearly demand and load shape.
5. On import, the locations, links, technologies and time series become part of the draft model, which the user saves.

## Scenario 3: Saving a Model

1. An edit changes the model in `DataContext`.
2. After 1.5 s without further edits, or on `Ctrl+S`, the renderer sends `PUT /api/models/:id` with the full model JSON, including time series as CSV text.
3. The backend stores the JSON in SQLite.
4. If the backend is unreachable, the renderer keeps the models in local storage until it is back.

## Scenario 4: Running a Model

1. On the Run page the renderer runs the JS model check. Critical issues block the run; errors need confirmation.
2. It calls the engine's `/assess` endpoint, which lists what the translation will approximate or drop.
3. It sends `POST /run` with the model to the selected engine service and receives a job id.
4. It opens `GET /run/{id}/stream` and appends log lines and CPU and memory figures as they arrive.
5. The service translates the model, solves it with HiGHS (GLPK for OSeMOSYS) and extracts the result contract.
6. On the `done` event the renderer fetches `/run/{id}/result`, shows the run as completed and saves it with `POST /api/completed-runs`.
7. Scenario Studio follows the same path for each year and variant of a batch.

## Scenario 5: Exporting a Model

1. The user chooses a format on the Export page.
2. Calliope 0.6.8 and 0.7 archives are built in the renderer. The 0.7 export reads the same rename table as the 0.7 runner.
3. PyPSA, OSeMOSYS and AdOpT-NET0 archives are built by the engine service's `/export` endpoint, with one dataset per scenario.
4. The renderer saves the ZIP.

## Scenario 6: Model Advisor

1. The renderer builds a text context from the run's result, applying the user's size limits.
2. It sends the prompt to the main process over IPC.
3. The main process reads the encrypted key, calls the provider and streams text deltas back over IPC.
