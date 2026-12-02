# Links

A link is a transmission connection between two locations. Energy can flow both ways on a link, so you never need a second link in the other direction.

---

## Adding a link

In **Creation**, choose **Link** mode, click the first location, then the second. A click picks the nearest model location within 24 px, so you can click an imported substation or plant directly. TEMPO tells you if you click the same location twice or if the two are already linked.

In **Links**, click **Add link** and fill in:

| Field | Notes |
|---|---|
| **From**, **To** | Two existing locations |
| **Carrier / Type** | The link type, which sets the carrier and default parameters (see below) |
| **Distance (km)** | Leave on *auto* to use the straight-line distance between the locations |
| **Capacity** | Optional |

---

## Link types

The type decides the carrier and gives the link default efficiency, lifetime and cost per distance.

| Carrier | Types |
|---|---|
| Electricity | HVAC Overhead Line, HVDC Overhead Line, HVAC Underground Cable, HVDC Subsea Cable |
| Heat and cooling | District Heating Network, District Cooling Network |
| Hydrogen | Hydrogen Pipeline, Hydrogen Truck Transport |
| Gas | Natural Gas Pipeline, Biogas Pipeline |
| Other | CO₂ Pipeline, Biomass Truck Transport, Biomass Rail Transport, Oil Pipeline, Fuel Truck, Water Pipeline, Generic Link |

Edit a link to change its parameters or costs.

---

## Distance and losses

Engines read the distance from the link's own setting if one is given, otherwise from the link. Losses come from the link type's efficiency, and costs can scale with distance.

---

## Editing and deleting

The Links page lists every link with its route, carrier, capacity and length, with a search box and filters. Edit or delete from the row. When you move a location in Creation, its links' lengths update.
