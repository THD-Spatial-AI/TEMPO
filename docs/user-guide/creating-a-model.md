# Creating a Model

A model holds everything one energy system needs: locations, links, technologies, time series, scenarios and overrides, and settings such as the time window and the model unit. Models are stored in a SQLite database on your computer.

---

## Ways to start a model

| Start from | Where |
|---|---|
| An empty map | **Creation**: draw locations and links, then **Save model**. See the [Quick Start](../getting-started/quick-start.md) |
| A place name | **Creation → OSM Infrastructure → Study Area**. See [Study Area](study-area.md) |
| A Calliope 0.6 or 0.7 YAML model | **Models → Import → YAML Archive** |
| Spreadsheets | **Models → Import → CSV Wizard** |
| A PyPSA, OSeMOSYS or AdOpT-NET0 archive | **Models → Import → Framework Archive** |
| An example | The Italian, UK and Cambridge Calliope models in **Models**. UK and Cambridge are downloaded on first use |

Imports are described in [Import & Export](import-export.md).

---

## The Save dialog

**Save model** in Creation opens a dialog with the model's settings:

| Field | Meaning |
|---|---|
| **Model Name**, **Description** | How the model appears in lists and exports |
| **Time Horizon** | Start and end date. This is the model's single run window, shared by Run, Scenario Studio, Export, remote runs and resource profiles |
| **Mode** | **Planning** optimises capacity. **Operate** fixes capacity and optimises dispatch only |
| **Solver** | HiGHS by default |
| **Calliope Version** | 0.6.8 or 0.7 |
| **Advanced Options** | Cyclic storage, ensure feasibility (allow unmet demand at a penalty), objective cost class, MIP relative gap, solver threads |

**Save as New Model** keeps the original and saves a copy.

---

## Managing models

**Models** lists every model on this computer. From there you can:

- make a model the active one (the sidebar card shows which model is active, and you can switch from it too),
- rename, pin to the top, or delete a model,
- select several models to delete them or export them as JSON.

Deleting a model cannot be undone.

With **Auto-save** on (the default), changes are saved 1.5 s after you stop editing. Otherwise press `Ctrl+S`. See [Configuration](../getting-started/configuration.md#general).

Location names are the model's keys, so they must be unique. TEMPO blocks duplicates in the dialogs and renames them when it loads an older model.

---

## Model checks

TEMPO checks the model before an engine sees it. Each issue has a level:

| Level | Meaning | Effect on a run |
|---|---|---|
| **Critical** | The model cannot run: no locations, no technologies, an invalid date range, two locations with the same name, or links to missing locations | Blocks the run |
| **Error** | The engine will probably run, but the result may not describe your system | Asks you to confirm with **Run anyway** |
| **Warning** | Worth a look | Never blocks |

Where the checks appear:

- **Model check** in the sidebar shows a count for the active model. Click it for a drawer with every issue.
- Each issue has a **Fix** link that opens the right page and highlights the row, field or technology. Issues tied to a place open Map View, fly to the location and ring it.
- Locations, links and technologies with issues carry a marker in their lists. Map View badges locations.
- **Creation** checks the draft as you work and shows a short checklist for an empty model. The Save dialog lists open issues but never blocks saving.
- **Ignore** hides a warning for this model. Ignored warnings stay listed under their own heading, where you can restore them.
- On **Run**, the *Model check* card covers the selected model and each selected scenario with its overrides applied. *Check what <engine> supports* asks the engine which features its translation approximates or drops.

### What is checked

Errors (besides the critical ones above):

- no demand technology on any location and no location demand profile
- nothing produces the demanded carrier
- a demand with no profile, no `file=` resource and no numeric resource (0 counts; on a scenario or override run this is only a warning)
- a demand time series that is not in the model
- links to a missing location or to the same location

Warnings:

- technologies listed on a location but not defined (engines skip them; hub labels such as substations are ignored)
- locations without coordinates or without technologies, and technologies placed nowhere
- links whose transmission technology is missing or undefined (Calliope 0.6 creates a default line; other engines skip the link)
- no costs at all
- solar, wind or hydro without a resource series
- a location whose demand nothing local or linked can serve, or a network split into islands
- a missing non-demand time series, or time series that don't cover the model period

TEMPO also checks lifetimes, capacity bounds, efficiencies, storage, carriers and the model unit. Calliope 0.6.8 refuses capacity costs without a lifetime, and the check says so. A reservoir with no inflow is flagged unless something else, such as weather-driven supply, feeds it.

A location demand profile counts as demand even if the location lists no demand technology: the engines place every defined demand technology there.

Time-series coverage: a series must reach the end of the last model day. Timestamps are read as UTC. Series whose timestamps are not ISO dates are not checked.
