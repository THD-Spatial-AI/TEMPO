# Technologies

Technologies are what sits at a location: generators, storage, conversion plants, demands and transmission. TEMPO uses Calliope's technology types for every engine and translates them when a model runs elsewhere.

---

## Technology types

| Type | Example |
|---|---|
| `supply` | Solar PV, wind turbine, gas plant |
| `supply_plus` | Hydro reservoir, CSP with storage |
| `demand` | Electricity demand, export |
| `storage` | Battery, pumped hydro |
| `conversion` | Electrolyser, heat pump |
| `conversion_plus` | CHP, multi-output plants |
| `transmission` | Power line, pipeline (see [Links](links.md)) |

---

## Where technologies come from

The **Tech Library** reads the [opentech-db](https://otdb.th-deg.de) catalogue. When the catalogue cannot be reached, TEMPO uses its built-in list. See [Technology Templates](../reference/technology-templates.md).

There are two ways in:

- **Creation → Tech Library** (button on the map). Click **Add to model** on a technology to add its definition to the model, then assign it to locations in the location dialog.
- **Tech Database** in the sidebar. Browse by category, look at a technology's parameters and sources, and **Add to active model**. **Duplicate to My Technologies** makes an editable copy for your own variants.

Technologies taken from the catalogue are converted to the model unit.

---

## Editing parameters

The parameter editor has two tiers.

**Common parameters** work on every engine. You set them once and TEMPO maps them to each engine's own parameter:

| Parameter | Unit | Calliope name |
|---|---|---|
| Maximum installed capacity | kW | `energy_cap_max` |
| Efficiency | fraction | `energy_eff` |
| Lifetime | years | `lifetime` |
| Ramp rate | fraction/hour | `energy_ramping` |
| Capital cost (per capacity) | per kW | `energy_cap` |
| Fixed O&M cost | per kW per year | `om_annual` |
| Variable O&M cost | per kWh | `om_prod` |
| Interest rate | fraction | `interest_rate` |
| Maximum storage capacity | kWh | `storage_cap_max` |
| Storage capital cost (per energy) | per kWh | `storage_cap` |
| Storage standing loss | fraction/hour | `storage_loss` |
| C-rate (power/energy) | ratio | `energy_cap_per_storage_cap_equals` |

Units shown are for a model in kW; a model in MW uses MW and MWh.

**Engine-specific parameters** are optional and collapsed. The **Calliope (advanced)** panel holds every other Calliope constraint and cost. The PyPSA, OSeMOSYS and AdOpT-NET0 panels hold native parameters for that engine only.

The editor appears in the Tech Database view for the model-wide definition, and in the location dialog for per-location overrides.

!!! note "Lifetime with capacity costs"
    Calliope 0.6.8 refuses a capacity cost without a lifetime. The model check flags it before you run.

---

## Time-varying resources

Solar, wind and hydro need a resource series. You can:

- calculate one from weather data, per technology: see [Resource Profiles](tech-profiles.md),
- upload a CSV and point the technology at a column: see [Time Series](time-series.md).

---

## Colours

Each technology has a colour and an icon. Location markers, the map legend and result charts all use the same colours.
