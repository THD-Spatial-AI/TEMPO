# Parameters & Scenarios

This page covers the model-wide settings (time window, mode, solver) and the Calliope scenarios and overrides a model carries.

---

## Model settings

| Setting | Where to set it |
|---|---|
| Time window (start and end date) | Save dialog in Creation, **Run → Time horizon**, or the Scenario Studio top bar. All three edit the same saved window |
| Mode: planning or operate | Save dialog, **Run → Model & mode** |
| Model unit (kW or MW) | **Run → Model & mode**. Runs convert to MW and MWh, and results are always shown in MW. A saved model in kW needs this set |
| Solver and its options | Save dialog, **Run → Solver options** |
| Cyclic storage, ensure feasibility | Save dialog (Advanced Options), **Run → Solver options** |
| Time resolution (e.g. 3-hourly) | A `model.time` resample override in one of the model's overrides (see below). Calliope 0.6.8, Calliope 0.7 and PyPSA apply it; the log says `Time resolution: resample to 3H (N timesteps)` |

!!! tip "Start small"
    Validate a model on one week at hourly resolution. Move to a full year once it solves.

### Solver options

HiGHS is the default solver on every engine except OSeMOSYS (GLPK). The Run page's advanced options are passed to HiGHS under their native names:

| Option | HiGHS name | Default |
|---|---|---|
| `method` | `solver` | HiGHS choice |
| `crossover` | `run_crossover` | HiGHS choice |
| `mipGap` | `mip_rel_gap` | 1e-3 |
| `primalTol`, `dualTol` | `primal_feasibility_tolerance`, `dual_feasibility_tolerance` | 1e-6 |
| `optimalityTol` | `ipm_optimality_tolerance` | 1e-6 |
| `threads`, `timeLimit`, `logFile` | `threads`, `time_limit`, `log_file` | |

Calliope 0.6.8, Calliope 0.7 and PyPSA use the same mapping and defaults, so the same model gives the same objective on all three.

---

## Scenarios and overrides

These follow Calliope's own concepts:

- An **override** is a named set of changes to the model, written as dotted keys, for example `techs.ccgt.costs.monetary.om_prod: 0.08`.
- A **scenario** is a named list of overrides applied together.

A model imported from Calliope YAML keeps its scenarios and overrides. You see and edit them in [Scenario Studio](scenario-studio.md#model-scenarios): select the model with no card selected, and they are listed in the side panel. From there you can edit values, add or remove settings, reorder overrides, create a **New override** or **Duplicate as…**. Edits are saved to the model and export back to Calliope as nested YAML.

To run one, select it on the **Run** page under **Scenarios / Overrides**, or put it on the Scenario Studio board as a **Model scenario** card.

How each engine applies them:

| Engine | How |
|---|---|
| Calliope 0.6.8, Calliope 0.7 | Receive the scenario name and apply it natively. 0.6 overrides are translated to 0.7 for the 0.7 engine |
| PyPSA | Expands and applies the scenario itself before translating. Each applied key is logged; a key it can't translate is logged as a warning |
| OSeMOSYS, AdOpT-NET0 | TEMPO resolves the scenario into a concrete model before sending it |

`techs.X.exists: false` (or `locations.L.techs.X.exists: false`) removes the technology on every engine.

!!! warning "Scenario results from before 4.2.0"
    Calliope 0.6.8 scenario and override runs in TEMPO before 4.2.0 solved the baseline model. Run old scenario comparisons again.
