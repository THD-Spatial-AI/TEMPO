# Backend API

The Go backend serves a small REST API. Routes are defined in `backend-go/internal/api/server.go`.

- **Base URL:** `http://localhost:8082/api` by default. The port can change at startup; in the app, get the real URL from `window.electronAPI.getBackendURL()`. In browser development, Vite proxies `/api` and `/tech`.
- **Format:** JSON in and out.
- **CORS:** only the Electron origin (`null`) and the Vite dev server (`localhost:5173`, `5174`) are allowed.
- **Auth:** none. The backend binds to every network interface (`router.Run(":" + port)`), so keep the port closed in the firewall on shared networks. The strict CORS policy only stops browsers, not other clients.
- **Body limit:** model payloads may be up to 256 MB, because models carry their time series as CSV text.

Engine runs do not go through this API. The renderer calls the engine services directly (see [Codebase Reference](codebase-reference.md#running-a-model)).

---

## Health

| Method | Path | Returns |
|---|---|---|
| GET | `/api/health` | `{"status": "ok"}` |

---

## Models

Models are stored as JSON blobs in SQLite.

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/api/models` | | Array of models |
| POST | `/api/models` | Model JSON object | `201 {"id": "12", "name": "..."}` |
| GET | `/api/models/:id` | | The model JSON |
| PUT | `/api/models/:id` | Model JSON object (full replacement) | `{"id": "12", "name": "..."}` |
| DELETE | `/api/models/:id` | | `{"message": "Model deleted"}` |

Ids are integers sent as strings. An empty body or a body that is not a JSON object returns `400`.

---

## Completed runs

The run history shown on the Run page. The renderer saves each finished run here.

| Method | Path | Body | Returns |
|---|---|---|---|
| POST | `/api/completed-runs` | Run object (id, model, status, result, log) | `201 {"id": "..."}` |
| GET | `/api/completed-runs` | | Array of runs |
| DELETE | `/api/completed-runs/:id` | | `{"message": "deleted"}` |

---

## Jobs (legacy)

The first versions of TEMPO ran Calliope through the backend. These routes remain, but the app no longer uses them for runs.

| Method | Path | Returns |
|---|---|---|
| POST | `/api/models/:id/run` | A job record |
| GET | `/api/jobs/:id` | Job status |
| GET | `/api/jobs/:id/results` | Job results |

---

## OpenStreetMap

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/overpass/query` | Runs an Overpass QL query. Body: `{"query": "<overpass ql>"}`. Used for mirrors that don't allow browser requests |
| GET | `/api/overpass/power` | Power features in a box. Query: `kind` (`lines`, `substations`, `plants`), `bbox` (`minLon,minLat,maxLon,maxLat`), optional `min_voltage`. Cached for 10 minutes |
| GET | `/api/geocode?q=<place>` | Nominatim search |
| GET | `/api/osm/:layer` | A layer from the local GeoServer, as GeoJSON |
| GET | `/api/osm/layers` | Available GeoServer layers |
| GET | `/api/osm/regions` | Regions loaded into PostGIS |
| GET | `/api/osm/regions-db` | The Geofabrik region index |
| POST | `/api/osm/download` | Starts the OSM pipeline for a region (legacy, see [GeoServer Setup](../map/geoserver.md)) |

`/api/osm/*` needs the optional GeoServer stack.

---

## Technology catalogue proxy

These routes sit outside `/api`. They forward requests to the opentech-db catalogue, so the renderer avoids CORS.

| Method | Path | Forwards to |
|---|---|---|
| GET | `/tech/health` | Catalogue health |
| any | `/tech/api/v1/*path` | `<upstream>/api/v1/*path`, query string included, request body up to 4 MB |

The upstream is `https://otdb.th-deg.de`, or `TEMPO_TECH_UPSTREAM_URL` if set. See [Technology Templates](technology-templates.md).
