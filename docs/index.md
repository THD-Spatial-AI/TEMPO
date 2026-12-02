# TEMPO

TEMPO is a desktop app, developed at the [Deggendorf Institute of Technology](https://www.th-deg.de), for building energy system models on a map and solving them without writing model files by hand. One model runs on five engines: Calliope 0.6.8, Calliope 0.7, PyPSA, OSeMOSYS and AdOpT-NET0.

This site covers TEMPO 4.2.

---

## The workflow

1. **Build the model.** Draw locations and links in **Creation**, or search a place and let the [Study Area](user-guide/study-area.md) tool build a zonal model from the OpenStreetMap grid. Add technologies from the Tech Library.
2. **Add data.** Estimate [substation demand](user-guide/demand-profiles.md), calculate [PV and wind profiles](user-guide/tech-profiles.md), or upload your own [time series](user-guide/time-series.md).
3. **Run it.** Pick an engine on the [Run](user-guide/running-optimization.md) page. The model check lists problems before the solver sees them, and the log streams while it solves.
4. **Explore variants.** Build year-by-year scenarios in [Scenario Studio](user-guide/scenario-studio.md), or generate near-optimal alternatives with [SPORES](user-guide/spores.md).
5. **Read the results.** Charts, maps and costs in [Results](user-guide/results.md), side-by-side [comparison](user-guide/comparing-exporting.md), and an optional LLM report from [Model Advisor](user-guide/model-advisor.md).
6. **Take it elsewhere.** [Export](user-guide/import-export.md) the model as Calliope YAML or as a PyPSA, OSeMOSYS or AdOpT-NET0 archive, and export results as CSV, PNG and SVG.

---

## How it is built

```
 Electron main process
   ├── Go backend (Gin + SQLite)          :8082   models, run history, OSM proxy
   ├── Calliope 0.6.8 service (FastAPI)   :5000
   ├── Calliope 0.7 service               :5002
   ├── AdOpT-NET0 service                 :5001   optional engines and tools,
   ├── PyPSA service                      :5003   each in its own Python venv
   ├── OSeMOSYS service                   :5004
   ├── Renewables profiles service        :5005
   └── Demand estimation service          :5006
 Renderer: React 19 + Vite + MapLibre GL + Deck.gl
```

Ports are defaults; TEMPO moves a service to a free port if its default is taken. The renderer talks to the backend over HTTP and to the engine services directly, using the URLs the main process hands it. See [Project Structure](development/project-structure.md) for details.

---

## Start here

<div class="grid cards" markdown>

- **[Installation](getting-started/installation.md)**
  Install TEMPO on Windows or Linux and set up the engines.

- **[Quick Start](getting-started/quick-start.md)**
  Draw a two-location model and solve it.

- **[Study Area](user-guide/study-area.md)**
  Build a model from a place name.

- **[Development Setup](development/setup.md)**
  Run TEMPO from source.

</div>

---

!!! info "Engine documentation"
    These pages cover TEMPO. For the modelling frameworks themselves, see the documentation of [Calliope](https://calliope.readthedocs.io/), [PyPSA](https://pypsa.readthedocs.io/), [OSeMOSYS](https://osemosys.readthedocs.io/) and [AdOpT-NET0](https://adopt-net0.readthedocs.io/).
