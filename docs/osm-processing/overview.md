# OSM Data Processing: Overview

The scripts in `osm_processing/` build a local copy of OpenStreetMap power infrastructure: they download an extract from Geofabrik, pull out the power features, load them into PostGIS and publish them through GeoServer.

You don't need this pipeline to use TEMPO. The [Study Area](../user-guide/study-area.md) tool loads the grid for any area straight from Overpass. Use the pipeline when you want:

- a fixed OSM snapshot for a reproducible study,
- offline access,
- areas too large for public Overpass servers.

!!! note "Command line only"
    TEMPO 4.x has no in-app download panel; the scripts are run by hand. See [GeoServer Setup](../map/geoserver.md).

---

## Stages

```
 Geofabrik download   ->  OSM PBF file           public/data/countries/...
 osmium extract       ->  power-only GeoJSON     public/data/osm_extracts/...
                          (substations, power plants, power lines, boundaries)
 PostGIS import       ->  tables in the gis database
 GeoServer publish    ->  WFS layers osm:osm_*
```

---

## Scripts

| Script | Purpose |
|---|---|
| `add_region_to_geoserver.py` | Runs every stage for one region. Start here |
| `download_world_osm.py` | Downloads PBF files from Geofabrik, interactively or from arguments |
| `download_country.py`, `download_country_detailed.py` | Download one country |
| `extract_osm_region.py` | Extracts power features from a PBF file to GeoJSON |
| `upload_to_postgis.py` | Loads the GeoJSON files into PostGIS |
| `configure_geoserver.py` | Publishes the PostGIS tables as GeoServer layers |
| `update_database_for_region.py` | Re-extracts and re-imports one region |
| `create_folder_structure.py`, `create_extract_structure.py` | Create the data folder trees |

`geofabrik_regions_database.json` lists every region Geofabrik offers.

---

## Python environment

The scripts need `osmium`, `geopandas`, `shapely`, `pyproj`, `psycopg2-binary` and a few smaller packages, listed in `osm_processing/requirements.txt`. They need numpy 1.24 or newer, so they cannot share the Calliope 0.6.8 environment.

Create the environment with:

```bash
make venv-osm           # creates .venv-osm/
```

or by hand:

```bash
python -m venv .venv-osm
.venv-osm/Scripts/pip install -r osm_processing/requirements.txt    # Windows
.venv-osm/bin/pip install -r osm_processing/requirements.txt        # Linux / macOS
```

The desktop app installs the same packages into `osm-venv` in the user-data folder when you install the **OSM region tools** component.

---

## Data layout

```
public/data/
├── countries/
│   └── Europe/Germany/Bayern/niederbayern-latest.osm.pbf
└── osm_extracts/
    └── Europe/Germany/Bayern/
        ├── niederbayern_substations.geojson
        ├── niederbayern_power_plants.geojson
        ├── niederbayern_power_lines.geojson
        └── niederbayern_boundaries.geojson
```

`public/data/` is not committed to Git.
