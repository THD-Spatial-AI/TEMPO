# Map Interface

TEMPO has two maps:

- **Creation** is the editor. You draw and change the model here, and load OpenStreetMap grid data for a study area.
- **Map View** shows the saved model. Use it to inspect the network, follow **Fix** links from the model check, and edit a location from its marker.

Both use MapLibre GL for the base map and Deck.gl for the model layers, with the same colours and legend.

---

## Creation layout

| Area | Contents |
|---|---|
| Left panel | Drawing modes (**Location**, **Link**, **Polyline**) and the lists of locations and links |
| Map | The model, OSM layers, overlays and the legend |
| Top of the map | Place search, **Tech Library**, **Save model** |
| Right panel | **OSM Infrastructure**: the [Study Area](../user-guide/study-area.md) tool and the infrastructure layers |
| Map corner | Zoom in and out, fit all locations, map style menu |

Both side panels can be collapsed.

---

## Drawing modes

| Mode | Click on the map to… |
|---|---|
| **Location** | drop a location and open its dialog |
| **Link** | connect two locations: click the first, then the second |
| **Polyline** | place a chain of locations, each linked to the one before |

The **?** button next to the modes opens a short guide with an animation of each mode.

Drag a marker to move a location. The map stops panning while you drag, and the lengths of its links update.

---

## Navigating

| Action | Result |
|---|---|
| Drag the map | Pan |
| Scroll | Zoom |
| Hover a marker | Show its name |
| Click a marker | Open the location editor |
| Fit button | Zoom to all locations |

---

## Map styles and overlays

The map style menu switches the base map: **Grey** (muted OpenStreetMap), **Streets**, **Satellite**, **Terrain** and **Dark**.

Its **Overlays** section adds data on top:

| Overlay | Shows |
|---|---|
| Sunshine | Solar irradiance as a raster, hour by hour |
| Wind | Animated wind streamlines |
| Demand cells | Each substation's service area, coloured by demand density or total, after a [substation demand](../user-guide/demand-profiles.md) import |

The sunshine and wind overlays need the Renewables profiles component. See [Resource Profiles](../user-guide/tech-profiles.md#map-overlays).

---

## Layer visibility

The layers button toggles each layer:

- **Model layers**: Locations, Links.
- **OSM layers**: Power Lines, Power Plants, Substations.

---

## Markers and legend

Location markers are coloured by the technologies at the location. Links are coloured by link type. The legend lists node kinds, technologies and links with the colours the map uses; it is the same in Creation and Map View.

In Map View, locations with model-check issues carry a badge, and a **Fix** link flies to the location and rings it.

!!! note "Graphics"
    The map needs WebGL. If WebGL is not available, Creation offers a compatibility mode with a simpler map.
