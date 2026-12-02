# Locations

A location is a node of the energy system: a city, a substation, a power plant or a bare connection point. It has coordinates and the technologies placed there. A location with no technologies is a node that links pass through.

You can work with locations in three places:

- **Creation** to place them on the map (Location mode) and drag them around.
- **Map View** to look at the saved model and edit a location from its marker.
- **Locations** in the sidebar for a searchable list with the full editor.

---

## Adding a location

In **Creation**, choose **Location** mode and click the map. In **Locations**, click **Add location** and type the coordinates.

| Field | Notes |
|---|---|
| **Name** | Must be unique in the model; it is the key engines use. The dialog stops you if it is taken |
| **Latitude**, **Longitude** | WGS84 decimal degrees. Filled in from your click in Creation |
| **Technologies** | Pick from the model's technologies. See below |

**Polyline** mode in Creation places a chain of locations, each linked to the previous one.

---

## Technologies on a location

Under **Technologies**, add the technologies that sit at this location. They are grouped by type: Supply, Supply Plus, Demand, Storage, Conversion, Conversion Plus.

Each assigned technology can override the model-wide values for this location only. Expand it and use **Add Constraint** or **Add Cost**, for example a lower `energy_cap_max` at one site. Values you don't override come from the technology's definition. See [Technologies](technologies.md).

A demand technology asks for its demand: a constant in the model unit, or a CSV profile.

---

## Demand card

A location with demand shows an **Electricity demand** card in the Locations list and in the edit dialog. It shows where the demand comes from (a constant or a time series), the yearly total in GWh, the average and the peak, and a sketch of the first week.

- **Rescale…** sets a new average and keeps the shape. A series shared with other locations is not changed for them.
- **Replace…** switches the source to a constant or to another time series in the model.

To estimate demand for many substations at once, see [Substation Demand](demand-profiles.md).

---

## Moving and deleting

In Creation, drag a marker to move a location; the lengths of its links update.

Deleting a location in Creation also deletes its links. Deleting it from the **Locations** page leaves its links in place; the model check then reports them as links to a missing location, which blocks a run until you delete them in **Links**.

---

## On the map

Markers are coloured by the technologies at the location, using the same colours in Creation and Map View. The map legend lists node kinds, technologies and link types. Hovering a marker shows its name; clicking it opens the editor.
