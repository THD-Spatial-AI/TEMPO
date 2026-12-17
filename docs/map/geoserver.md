# GeoServer Setup

GeoServer and PostGIS are optional. TEMPO loads the OpenStreetMap grid straight from Overpass (see [OSM Infrastructure Layers](osm-layers.md)), so most users never need them.

The local stack is for research groups that want a fixed OSM snapshot in a database, for offline work, or for areas too large for public Overpass servers.

!!! note "Current status"
    The in-app region selector and **Download GIS Data** panel that used this stack are switched off in TEMPO 4.x (`SHOW_LEGACY_REGION_SELECTOR` in `src/components/OsmInfrastructurePanel.jsx`). The stack and the scripts still work from the command line, and the Go backend still serves its layers at `/api/osm/:layer`.

---

## Requirements

- Docker with Compose v2.
- About 5 GB for the images, plus disk space for the OSM data (a German state is about 600 MB of PBF).

---

## Starting the stack

From the repository:

```bash
docker compose -f docker-compose.geoserver.yml up -d
# or
make up-geoserver
```

In the desktop app, install **PostGIS + GeoServer** under **Settings → Optimization Engines → Components**. TEMPO then starts the containers with the other services when Docker is running.

| Service | Container | Host port | Login |
|---|---|---|---|
| GeoServer | `calliope-geoserver` | 8081 | `admin` / `geoserver` |
| PostGIS | `calliope-postgis` | 5432 | `postgres` / `geoserver123`, database `gis` |

Set `TEMPO_GEOSERVER_PORT` or `TEMPO_POSTGIS_PORT` to use other host ports.

The GeoServer web interface is at <http://localhost:8081/geoserver/web>.

!!! warning "Local use only"
    The passwords are fixed defaults in the compose file. Don't expose these ports outside your machine.

---

## Loading a region

The scripts in `osm_processing/` download an extract from Geofabrik, pull out the power features, load them into PostGIS and publish them in GeoServer. See [Downloading OSM Data](../osm-processing/downloading-data.md).

After loading, GeoServer's **Layer Preview** lists the layers `osm:osm_substations`, `osm:osm_power_plants`, `osm:osm_power_lines`, `osm:osm_communes` and `osm:osm_districts`. If one is missing, run `configure_geoserver.py` again.

---

## Stopping and resetting

```bash
make down-geoserver     # stop
make clean-docker       # stop everything and delete the volumes, including the PostGIS data
```
