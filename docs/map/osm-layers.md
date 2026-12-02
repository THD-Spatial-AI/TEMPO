# OSM Infrastructure Layers

Creation can show the real power grid from OpenStreetMap: power lines, substations and power plants. Use it to place locations where the grid is, check your links against real lines, or turn the grid into a model with the [Study Area](../user-guide/study-area.md) tool.

---

## Where the data comes from

When you pick a study area, TEMPO queries the public [Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API) for the power features inside that area's boundary. Boundaries come from [Nominatim](https://nominatim.openstreetmap.org).

- The query runs from the app. It needs an internet connection, but not the Go backend, Docker or any downloaded data.
- TEMPO tries several Overpass mirrors in turn. Mirrors that don't allow browser requests are reached through the Go backend, which caches power-grid queries for 10 minutes.
- Features just outside the boundary are dropped.
- If a mirror returns nothing after data was already loaded, TEMPO keeps the data it has instead of clearing the map.

Large areas can take a minute. If loading fails, wait and try again, or choose a smaller area.

---

## The layers

| Layer | OSM source | Drawn as |
|---|---|---|
| **Power Lines** | `power=line`, `power=cable` | Lines, coloured by voltage |
| **Substations** | `power=substation` | Icons, split into transmission and distribution |
| **Power Plants** | `power=plant` | Icons by energy source, sized by capacity |

Toggle them with the layers button on the map (see [Map Interface](map-interface.md#layer-visibility)).

The layers are a reference: they are not part of the model until you import them with the Study Area network builder.

---

## Coverage

OpenStreetMap coverage differs a lot between countries. Many plants have no capacity tag, and distribution lines are often incomplete. Check the counts the Study Area panel shows before you import, and expect to fix some capacities by hand.

For very large areas or offline work, the older pipeline can load OSM extracts into a local PostGIS and GeoServer. See [GeoServer Setup](geoserver.md).
