# Technology Templates

TEMPO's technologies come from the [opentech-db](https://otdb.th-deg.de) catalogue (otdb), a public database of techno-economic data aligned with the Open Energy Ontology (OEO). A built-in list in `src/components/TechnologiesData.js` is the fallback when the catalogue cannot be reached.

---

## The catalogue

The Go backend forwards `/tech/api/v1/*` to the catalogue (see [Backend API](api-endpoints.md#technology-catalogue-proxy)). The frontend client is `src/services/techDatabaseApi.js`.

| Endpoint | Returns |
|---|---|
| `GET /api/v1/technologies` | The catalogue, paginated |
| `GET /api/v1/technologies/{id}` | One technology with all its instances |
| `GET /api/v1/technologies/category/{category}` | Technologies in one category |
| `GET /api/v1/technologies/{id}/instances` | Every instance (source, year, variant) of a technology |
| `GET /api/v1/technologies/{id}/instances/{instance}` | One instance |
| `GET /api/v1/technologies/calliope` | The whole catalogue as a Calliope `techs:` block |
| `GET /api/v1/technologies/{id}/calliope` | One technology in Calliope format |

The catalogue also publishes a Swagger UI, linked from the Tech Database view.

To use another catalogue instance, set `TEMPO_TECH_UPSTREAM_URL` before starting TEMPO. Technologies added from the catalogue are converted to the model unit.

---

## Built-in fallback

Each entry carries Calliope essentials, constraints and costs. The ids match the catalogue's ids, so the catalogue values replace the fallback values when it is reachable.

| Calliope type | Ids |
|---|---|
| `supply_plus` | `solar_pv_utility_scale`, `solar_pv_distributed`, `concentrated_solar_power_csp`, `onshore_wind`, `offshore_wind_fixed_bottom`, `offshore_wind_floating`, `hydroelectric_run_of_river`, `marine_energy` |
| `supply` | `hydroelectric_reservoir`, `combined_cycle_gas_turbine_ccgt`, `open_cycle_gas_turbine_ocgt`, `internal_combustion_engine`, `coal_power_plant`, `nuclear_power_conventional`, `small_modular_reactors_smr`, `geothermal_power`, `biomass_power_plant`, `biogas_power_plant`, `waste_to_energy` |
| `storage` | `lithium_ion_bess`, `redox_flow_batteries`, `sodium_sulfur_batteries`, `lead_acid_batteries`, `pumped_hydro_storage`, `compressed_air_energy_storage_caes`, `liquid_air_energy_storage_laes`, `flywheels`, `sensible_thermal_storage`, `latent_thermal_storage`, `hydrogen_storage_tanks`, `hydrogen_underground_storage` |
| `conversion_plus` | `alkaline_water_electrolyzer_awe`, `proton_exchange_membrane_electrolyzer_pem`, `solid_oxide_electrolyzer_cell_soec`, `pem_fuel_cell`, `solid_oxide_fuel_cell_sofc`, `air_source_heat_pump`, `ground_source_heat_pump`, `electric_boilers`, `combined_heat_and_power_chp`, `biomass_chp`, `methanation_reactors`, `fischer_tropsch_synthesis`, `haber_bosch_process`, `direct_air_capture_dac`, `carbon_capture_systems` |
| `transmission` | `hvac_overhead_lines`, `hvdc_overhead_lines`, `hvac_underground_cables`, `hvdc_subsea_cables`, `electrical_transformers`, `natural_gas_pipelines`, `hydrogen_pipelines`, `co2_pipelines`, `district_heating_networks` |
| `demand` | `power_demand`, `heat_demand`, `h2_demand`, `gas_demand`, `cooling_demand` |

The Study Area importer maps OpenStreetMap plant sources to some of these ids; see [Study Area](../user-guide/study-area.md#3-power-plants).

---

## Your own technologies

- In **Tech Database**, **Duplicate to My Technologies** copies a catalogue technology into an editable entry. Use it for a variant with your own costs or efficiencies.
- In a model, any technology can be changed in the parameter editor, model-wide or for one location. See [Technologies](../user-guide/technologies.md#editing-parameters).
- To change the fallback list itself, edit `TechnologiesData.js` and rebuild the frontend.
