# Results

**Results** shows one finished run at a time. Pick the run from the selector at the top, or open it from the Run page. Every engine returns the same result format, so all views work for every engine.

Results are always in MW and MWh, whatever unit the model was built in. Costs are in the model's currency, shown with a € sign.

---

## Tabs

Tabs appear when the run has the data for them.

| Tab | What it shows |
|---|---|
| **Overview** | Installed capacity by technology and by location, generation mix, transmission capacity, unmet demand, a technology summary table, and a location map |
| **Energy Flow** | A Sankey diagram from supply to demand |
| **Dispatch** | The generation stack over time and dispatch totals per technology |
| **Costs** | Total cost by technology and location, and cost per MWh by technology |
| **Shadow Prices** | The marginal price of each carrier over time, when the engine reports it (Calliope 0.7) |
| **Analysis** | Capacity factors, LCOE, renewable share and a per-location capacity breakdown |
| **SPORES** | The alternatives of a SPORES run. See [SPORES](spores.md) |
| **Model Advisor** | An LLM-written report and chat about the run. See [Model Advisor](model-advisor.md) |
| **Logs** | The full solver log |

The Overview map can be coloured by capacity, technology mix, transmission, demand, unmet demand, demand met (%) or a generation heatmap.

---

## What a result contains

| Field | Content |
|---|---|
| `objective` | Total system cost, excluding the unmet-demand penalty |
| `capacities` | Installed capacity per location and technology. Transmission is keyed `location::tech:remote` |
| `storage_capacities` | Storage energy capacity per location and technology |
| `generation`, `consumption` | Production per technology; demand technologies are in `consumption` |
| `dispatch`, `transmission_flow`, `demand_timeseries` | Energy per time step. At 3-hourly resolution a step holds three hours of energy |
| `costs_by_tech`, `costs_by_location` | Cost breakdown. Revenues (exports, markets) are negative, so the parts sum to the objective |
| `unmet_demand_*` | Present only when demand went unmet |
| `limitations` | Parameters the engine's translation could not carry |
| `units` | What each field holds, and `timestep_hours` |

Download the whole result as JSON from the run list on the Run page.

---

## Importing a result

**Import result**, next to the run selector, loads a result JSON as a completed run, for example one written by a MEME server. See [SPORES](spores.md#paper-figures-for-any-model) for how imported SPORES results are grouped.

---

## Comparing and exporting

Switch from **Single Run** to **Compare Scenarios** to put several runs side by side. To export charts, maps and CSV data, use **Export → Results**. Both are described in [Comparing & Exporting](comparing-exporting.md).
