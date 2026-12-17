# Running Optimization

The **Run** page sends a model to an engine, streams the solver log, and keeps a list of finished runs.

---

## Engines

| Engine | Solver | Notes |
|---|---|---|
| Calliope 0.6.8 | HiGHS | Always installed. Native scenarios and SPORES |
| Calliope 0.7 | HiGHS (CBC if HiGHS is missing) | Experimental. Also runs on a remote MEME server, including SPORES |
| PyPSA | HiGHS | |
| OSeMOSYS (otoole + GLPK) | GLPK | Windows of up to 31 days are exact; longer windows use representative days |
| AdOpT-NET0 | HiGHS | Runs as a pure LP |

Install the optional engines in **Settings → Optimization Engines**. Every engine returns the same result format, so Results works the same whichever one solved the model.

All engines follow Calliope 0.6.8's conventions for costs, capacity and storage. `scripts/verify_engines.py` and `scripts/release_gate.py` check that they agree; see [Development Setup](../development/setup.md#checking-the-engines).

---

## Starting a run

The page has four steps:

1. **Model & mode**: the model, planning or operate (or SPORES), the **Model unit**, and any **Scenarios / Overrides** to run.
2. **Framework**: the engine. The dot shows whether its service is running.
3. **Time horizon**: the start and end date. They are saved with the model, so Scenario Studio, Export and remote runs use the same window.
4. **Solver options**: ensure feasibility, cyclic storage, and the advanced HiGHS parameters (see [Parameters & Scenarios](parameters-scenarios.md#solver-options)). Calliope 0.7 also accepts custom math here.

If a MEME server is configured, a **Compute** switch chooses between this computer and the server. See [Remote Runs](remote-runs.md).

Click **Run Model**. If the *Model check* card shows critical problems the button is disabled; if it shows errors, TEMPO asks you to confirm with **Run anyway**. See [Model checks](creating-a-model.md#model-checks).

---

## Several scenarios at once

Select several scenarios or overrides to start one run each. Each run gets its own log. Every scenario is checked with its overrides applied; the ones with critical problems are skipped and the log says why. A Calliope service solves one model at a time, so runs on the same Calliope engine queue.

For year-by-year studies or many variants, use [Scenario Studio](scenario-studio.md).

---

## The run log

The log streams while the engine works. The active-runs panel also shows elapsed time, CPU and memory.

| Line | Meaning |
|---|---|
| translation notes, `Time resolution: …` | The model is being built for the engine |
| solver output (HiGHS, GLPK) | The solver is working |
| `termination_condition: optimal` | Solved |
| `termination_condition: infeasible` | No solution meets every constraint |
| `WARNING: unmet demand` | The run used the unmet-demand slack (ensure feasibility). The amount is in the results |
| `ERROR:` | A translation or solver error; read the message |

Parameters an engine cannot translate are never dropped silently. They are listed in the run's limitations and in the log, with the technologies and locations they apply to.

Location, technology and issue names in the log are links: click one to open the item it names. This works in finished and failed runs too.

---

## Stopping a run

Click **Stop** on the run card. The solver process ends and no result is saved.

---

## Finished runs

Completed and failed runs are listed below the form and stored in the database, so they survive a restart. From a run you can open the Results dashboard, show its log, download the result as JSON, or delete it.

---

## Troubleshooting

**The engine's dot is grey.** The service is not running or not installed. Open **Settings → Optimization Engines**, install the engine, or use its repair button.

**Infeasible.**

- Demand is not covered. Make sure something can supply each location with demand, locally or through a link.
- A minimum capacity is larger than its maximum.
- A resource series is all zeros where it should not be.

Turning on **ensure feasibility** lets the model leave demand unmet at a high cost, which shows where the shortfall is.

**Unbounded.** A technology has unlimited capacity and no cost. Add a cost or a capacity limit.

**Out of memory or very slow.**

- Shorten the time window.
- Resample to 3-hourly with a `model.time` override.
- Send the run to a MEME server.

**PyPSA or 0.7 differs from Calliope 0.6.8.** On the same inputs they should agree to a tiny tolerance. Check the run's limitations for parameters the translation could not carry. OSeMOSYS on windows longer than 31 days and AdOpT-NET0 can differ more, because their time and storage treatment differs.

!!! warning "Scenario results from before 4.2.0"
    Calliope 0.6.8 scenario and override runs before TEMPO 4.2.0 solved the baseline model. Run old scenario comparisons again.
