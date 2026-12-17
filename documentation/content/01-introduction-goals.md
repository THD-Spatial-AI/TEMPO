# Introduction & Goals

TEMPO (Tool for Energy Model Planning and Optimization) is a desktop application developed at the Deggendorf Institute of Technology (DIT). Researchers use it to build energy system models on a map, solve them, and analyse the results without writing model files by hand.

A model is built once in TEMPO's internal format, which follows the structure of Calliope 0.6. It can then be solved by five optimisation engines: Calliope 0.6.8, Calliope 0.7, PyPSA, OSeMOSYS and AdOpT-NET0. Every engine returns the same result format, so the results views do not depend on the engine.

This document describes TEMPO 4.2.

## Goals

- Let energy researchers with little programming experience build multi-location, multi-carrier models through a graphical interface.
- Bring real geographic data into the model: the OpenStreetMap power grid, gridded electricity demand, and ERA5 weather for PV and wind profiles.
- Cover the workflow from model building to solver runs, scenario analysis and result export in one application.
- Make one model comparable across engines. On the same inputs, Calliope 0.7 and PyPSA must reach the objective of Calliope 0.6.8 within a tight tolerance.
- Keep models portable: import and export the native formats of all five engines.

## Quality Goals

In order of priority:

1. **Correctness.** Each engine must solve the problem the user built. A run that ends optimal is not enough; dropped or rescaled parameters must be reported, never hidden.
2. **Usability.** A researcher who knows energy systems but not the engines can build, check and run a model without reading source code or YAML.
3. **Installability.** The application installs on Windows or Linux without administrator rights and sets up Python and the engines itself.
4. **Extensibility.** A new engine, technology source or map layer can be added without changing the result views.

## Stakeholders

- **Energy system researchers** at DIT and partner institutions, who build and run models.
- **Developers** who maintain the application and its engine translators.
- **Project supervisors and reviewers**, who need the technical decisions and risks in one place.
