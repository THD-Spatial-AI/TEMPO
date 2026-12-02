# Quality Requirements

## Quality Scenarios

These scenarios make the quality goals from the introduction testable.

### Correctness

- The Calliope-Italy week payload (`2050_eff,no_old_techs,res_3H`) solved on Calliope 0.7 and PyPSA gives an objective within 1e-5 of Calliope 0.6.8, with the same number of time steps. Checked by `scripts/release_gate.py`.
- The build-only audit finds no difference between the inputs Calliope 0.6.8 builds and the inputs of the Calliope 0.7 model and PyPSA network. Checked by `scripts/audit_inputs.py`.
- A parameter a translator cannot carry appears in the run's limitations and in the log.
- The three reference models solve on every installed engine with objectives and capacities within the per-engine tolerances of `scripts/verify_engines.py`.

### Usability

- A researcher opening TEMPO for the first time builds and solves a two-location model in under 30 minutes, guided by the in-app tutorial and the Quick Start.
- A user builds a zonal model of a German district from its name with the Study Area tool, without installing Docker or downloading data.
- Every model-check issue links to the row, field or map location that needs fixing.

### Installability

- On a clean Windows 11 machine without Python, the installer and setup screen produce a working Calliope 0.6.8 engine without administrator rights.
- An in-app update keeps all models, results and Python environments.

### Performance

- The map stays responsive with several hundred locations and links on a mid-range laptop with integrated graphics.
- A one-week hourly model with a handful of locations solves on Calliope 0.6.8 in seconds.

### Extensibility

- A new engine needs a translator, a runner that returns the result contract, and a service built on `engine_service_base.py`. The result views need no change.
- A new Model Advisor provider needs one adapter in `electron/ai/providers.cjs` and one entry in `src/services/aiSettings.js`.
