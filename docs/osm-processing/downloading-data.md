# Downloading OSM Data

This page loads one region into the local PostGIS and GeoServer stack from the command line. Start the stack first (see [GeoServer Setup](../map/geoserver.md)) and activate the OSM environment (see [Overview](overview.md#python-environment)).

---

## One command

```bash
cd osm_processing
python add_region_to_geoserver.py <Continent> <Country> [Region] [Subregion]
```

Examples:

```bash
python add_region_to_geoserver.py Europe Germany Bayern                 # federal state
python add_region_to_geoserver.py Europe Germany Bayern Niederbayern    # district
python add_region_to_geoserver.py Europe Spain                          # whole country
python add_region_to_geoserver.py South_America Chile Metropolitana
```

Names follow the Geofabrik folder names: case-sensitive, with underscores instead of spaces. The script downloads the PBF, extracts the power features, loads them into PostGIS and publishes the layers. It prints each stage as it goes.

If the download is interrupted, run the command again. Files already on disk are kept.

---

## Stage by stage

For control over each stage:

```bash
# 1. Create the folder trees (first time only)
python create_folder_structure.py
python create_extract_structure.py

# 2. Download the PBF from Geofabrik
python download_world_osm.py

# 3. Extract power features to GeoJSON
python extract_osm_region.py Europe Germany Bayern

# 4. Load the GeoJSON into PostGIS
python upload_to_postgis.py Europe Germany Bayern

# 5. Publish the PostGIS tables as GeoServer layers
python configure_geoserver.py
```

---

## Which regions exist

`osm_processing/geofabrik_regions_database.json` holds the full index. Some countries have sub-regional extracts:

| Country | Sub-regions |
|---|---|
| Germany | 16 federal states |
| France | Regions (Alsace, Bretagne, Île-de-France, ...) |
| Spain | Autonomous communities |
| United Kingdom | England, Scotland, Wales |
| United States | States, DC and territories |
| Canada | Provinces and territories |
| Brazil | 5 macro-regions |
| Russia | Federal districts |

Other countries are available as a whole.

---

## Download sizes

| Area | PBF size, roughly |
|---|---|
| District (e.g. Niederbayern) | 80 MB |
| German federal state (e.g. Bayern) | 600 MB |
| Spain | 2 GB |
| Germany | 4 GB |

Geofabrik also offers the whole planet (about 75 GB). Use a country or continent extract instead unless you need global coverage.
