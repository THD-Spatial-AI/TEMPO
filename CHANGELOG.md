# Changelog

All notable changes to TEMPO are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [4.3.0] - 2026-12-17

TEMPO 4.3 adds a dark theme, describes a study as an Open Energy Platform scenario bundle, and stamps every run so it can be replicated. The user guide, README and architecture pages were rewritten against the current screens.

### Added

- **Dark theme** — Settings, General, **Appearance** offers Light, Dark and System. System follows the operating system. The app shell, dialogs, tour, map views, Creation, charts and result map overlays follow the theme, and so does the Electron window. Chart and figure exports stay light. The landing page and docs have a theme toggle too. A lint warning flags hardcoded greys in styles.
- **Study metadata (scenario bundles)** — Models, Edit, **Describe this study** opens a dialog in the format of the [Open Energy Platform](https://openenergyplatform.org/scenario-bundles/main): authors, funders, sectors, technologies and energy carriers, scenarios with regions and years, datasets and reports.
  - TEMPO fills in the title, the framework and one scenario for the base model plus one per model scenario.
  - Pick lists come from the Open Energy Ontology (OEO 2.15.0) and follow the OEP's own validation, so the OEP accepts every choice. Missing required terms show as critical issues.
  - Every model export (Calliope 0.6.8, 0.7, PyPSA, OSeMOSYS, AdOpT-NET0) contains `scenario_bundle.json`, and importing an archive restores it.
  - Settings, **Open Energy Platform** takes your API token. The bundle's Publish tab then publishes or updates the bundle, and Pull reads it back. Only the study metadata is sent, never model data or results. Updates are guarded by the bundle's version, and **Unlink from the OEP** makes TEMPO forget a published copy.
- **Run provenance** — every run records the TEMPO version, engine, solver and options, scenario, time window and a SHA-256 hash of the exact input sent to the engine. It is in the run's result, in the results export (`provenance.json`) and in the bundle. Two runs with the same hash solved the same input.

### Changed

- Links in the app open in the system browser.
- User guide pages for model building, run, results, import and export, getting started and the map pages match the current screens. The README lists the current features, engines and build steps. The arc42 page describes the multi-engine architecture, and there are new development setup, build and project structure pages.

### Fixed

- The dispatch chart crashed with a call-stack overflow on hourly runs with many locations, because it took the maximum over millions of values in one call.

## [4.2.4] - 2026-11-30

Calliope 0.7 and PyPSA now solve the same problem as Calliope 0.6.8. On Calliope-Italy's scenario `2050_eff,no_old_techs,res_3H` (HiGHS interior point without crossover) their objectives match 0.6.8 to within 2.4e-7 on one week and 3.9e-7 on the full year, with the same new capacities. Before, 0.7 was 8.5% and PyPSA 7.7% below it on the full year, because the translators dropped or rescaled parameters without saying so. The week objectives are in the release notes. Any parameter a translation can't carry is now listed in the run's limitations. Both engines also use the same HiGHS options and tolerances as 0.6.8, including a solver log file, and PyPSA runs scenarios and overrides itself.

### Fixed

- Calliope 0.7 dropped every HiGHS option set on the Run page. `method`, `crossover`, `logFile`, `threads`, `timeLimit`, `mipGap`, `primalTol`, `dualTol` and `optimalityTol` now map to the native HiGHS names. HiGHS also gets the 0.6.8 defaults (`mip_rel_gap` 1e-3, primal and dual feasibility 1e-6, `ipm_optimality_tolerance` 1e-6), and options you set override them.
- Calliope 0.7 wrote no HiGHS log file, because output was switched off. With `logFile` set, output goes to the file (not the console). The `highs` CLI path now gets every option through an options file, so the CLI and highspy paths behave the same. The run log names the path used and the options HiGHS accepted.
- PyPSA ignored the HiGHS options. They are now passed to linopy, with the same mapping, defaults and log-file behaviour.
- PyPSA ignored `scenario` and `override` in the run payload. Scenarios and comma-joined override names are now expanded and applied before translation. This covers `techs.X.exists: false` and `locations.L.techs.X.exists: false` (the tech is removed), tech and location `constraints` and `costs.monetary` (for example a demand switched to another file), `model.subset_time` and the `model.time` resample. Each applied key is logged, and any key that can't be translated is logged as a warning.
- Calliope 0.7 rejected 0.6 overrides that switch a demand to another file (Calliope-Italy's `2050_eff`: `locations.X.techs.demand_power.constraints.resource: file=demand_2050_eff.csv`) with 6 validation errors on `__resource_file__`. The file is now turned into a data table that replaces the base model's demand table while the override is active. Nodes the override leaves alone keep their base series.
- Calliope 0.7 rejected overrides that name a tech by a name that isn't a valid 0.7 id (`techs.oil_&_other.exists: false` in `no_old_techs`). Override tech names now get the same id as the base model's techs (`oil_other`), so the switch reaches the tech.
- PyPSA declared models with existing storage infeasible. A storage tech with a fixed capacity and an efficiency (Calliope-Italy's pumped hydro: 1356000 kW, 0.87) becomes two links tied by charge = 0.87 × discharge. linopy's default LP file writes the fixed capacities with 12 significant digits, so the tie missed HiGHS's tolerance. PyPSA now passes the model to HiGHS directly (`io_api='direct'`).
- Calliope 0.7 dropped per-link costs (`linkConfig.costs`), so new transmission was free: Calliope-Italy's 11 `inter_zonal_new` links (450 to 1660 EUR/kW) were all built to their limit. Link costs now reach the link, with the same per-end split as 0.6.8.
- Calliope 0.7 had no mapping for `energy_cap_per_storage_cap_equals`, so storage with a fixed power/energy ratio (Calliope-Italy's `phs_new`, 100 h) got unlimited free storage. It now maps to `flow_cap_per_storage_cap_min` and `_max`.
- Calliope 0.7 did not scale constant resources to the time resolution. A 0.6 resource is energy per timestep, so at 3H it is 3 times the hourly value, but 0.7 kept the hourly value for sinks: exports, curtailment and markets were capped at a third. Constant resources are now written as hourly series, which 0.7 sums when it resamples, as 0.6.8 does. This also applies to constant resources set by an override.
- Calliope 0.7 ignored a tech's `force_resource: true` when the resource was set per location (Calliope-Italy's PV and wind), so production was capped instead of fixed. The tech's setting now applies unless the location sets its own.
- Calliope 0.7 dropped `resource_cap_equals` (now `source_cap_min` and `_max`) and per-location costs (now translated like tech costs).
- PyPSA ignored `energy_cap_max_systemwide` (and `_min` and `_equals`): Calliope-Italy's 4 GW systemwide cap on `biogas_new` became six 4 GW caps. The tech's total output capacity is now constrained.
- PyPSA ignored the storage power/energy ratios (`energy_cap_per_storage_cap_equals`, `_min`, `_max`, `charge_rate`), so `phs_new` storage was unlimited and free and batteries had no minimum duration. They are now constraints on the discharge capacity and the store.
- Calliope 0.7 and PyPSA dropped parameters silently. Every 0.6 constraint, cost or cost class a translation does not carry, at tech, location, link or override level, is now in the run's `limitations` and in the run log, with the techs and locations it applies to.
- `costs_by_tech` left out negative costs (export and market revenues), so it summed to more than the objective. They are now included on every engine.
- PyPSA reported export and curtailment consumption as negative `generation`; Calliope reported none. On Calliope 0.6.8, Calliope 0.7 and PyPSA, demand techs (demands and optional sinks) are now in a separate `consumption` block, and `generation` holds production only.
- Link costs and parents were named differently by engine (`inter_zonal:r4` on 0.6.8, per-link ids on 0.7). `costs_by_tech`, `costs_by_location`, `tech_parents` and `tech_metadata` now use the tech name on every engine; transmission capacities stay `loc::tech:remote`.
- AdOpT-NET0 could not be installed. The install never finished, because its check read `adopt_net0.__version__`, which the package doesn't have. The install was also unpinned: it pulled tsam 4, which no longer has the `tsam.timeseriesaggregation` module adopt_net0 0.1.10 imports, so every run failed with "adopt_net0 package not found". The engine now installs a tested stack (adopt_net0 0.1.10, tsam 2.3.9, pandas 2.3.3, pyomo 6.11.0). Its check imports the module that broke. An existing AdOpT-NET0 environment with other versions is corrected when the service starts.

### Added

- `storage_capacities` (storage energy capacity per location and tech) in the results of Calliope 0.6.8, Calliope 0.7 and PyPSA.
- `units` in every engine's results: what each field holds, and `timestep_hours`. `dispatch`, `demand_timeseries` and `transmission_flow` are energy per timestep, so a 3-hour step holds 3 times the power.
- `scripts/audit_inputs.py`: a build-only audit that builds a model on Calliope 0.6.8 and 0.7, stops before the solve and compares every model input per location and tech with the Calliope 0.7 model and with the PyPSA network (including the constraints PyPSA adds at solve time). It passes when there is no difference.
- `scripts/release_gate.py`: the release test for engine changes. It runs the audit, then solves each payload on Calliope 0.6.8, 0.7 and PyPSA and requires every run optimal, the same number of timesteps, and objectives within 1e-5 of 0.6.8.

### Changed

- `build/installer.nsh` is now version-controlled. It decides whether an update keeps your models. The 4.2.2 installer was built from an older, untracked copy of this script, which most likely explains why installing 4.2.3 emptied the model store. Since 4.2.3, an update or reinstall over an existing install keeps `%APPDATA%\TEMPO`.

## [4.2.3] - 2026-11-23

Calliope 0.7 runs models whose overrides mix tech switches with a time resolution, PyPSA installs a dependency stack that gives the right objective, and updating from inside TEMPO no longer repeats the setup.

### Changed

- Updating from inside TEMPO on Windows is silent: the installer keeps the install folder, your data and the Python environments, and starts TEMPO again. The setup wizard only runs on a first install or a full reinstall, not after an update.

### Fixed

- Calliope 0.7 passed 0.6 overrides through untranslated when one of them only switched techs off (`techs.X.exists: false`, as in Calliope-Italy's `no_old_techs`). `res_3H` then reached Calliope as `model.time` and failed with "definition.model Extra inputs are not permitted"; the Run page's "3-Hour Resolution" template failed the same way. Any 0.6 marker now means 0.6, the Calliope YAML importer records the format, and `exists: false` becomes `active: false`.
- PyPSA: a fresh install resolved pandas 3.1, with which PyPSA 0.35 builds the capital-cost part of the objective from all costs times all capacities. The optimum was wrong (a 30 cost network solved at 1530). The install now pins pypsa 0.35.2, pandas 2.3.1, xarray 2025.6.1 and linopy 0.5.5. An existing PyPSA environment with other versions is corrected when the service starts.

## [4.2.2] - 2026-11-23

A coarser time resolution (e.g. 3-hourly) now runs on Calliope 0.6.8, Calliope 0.7 and PyPSA, and Calliope 0.7 applies the reserve margin.

### Fixed

- A `model.time` resample override (e.g. `res_3H`) only took effect on Calliope 0.6.8. Calliope 0.7 dropped it and solved hourly; PyPSA skipped it as "not supported outside Calliope". The override, or `modelConfig.timeResolution`, now resamples on all three engines. Calliope 0.7 uses `config.init.resample`. PyPSA averages the capacity factors and demand over each step and weights each step by its length in hours, including storage carry-over. Each run logs `Time resolution: resample to 3H (N timesteps)`.
- Calliope 0.7 ignored the reserve margin (`run.reserve_margin`, or `model.reserve_margin` in an override). It is now added as custom math, matching Calliope 0.6.8: supply and conversion capacity of the carrier must cover (1 + margin) times demand at the peak-demand timestep.

## [4.2.1] - 2026-11-20

Engine installs no longer fail on machines whose default Python is too new.

### Fixed

- Installing Calliope 0.7, PyPSA, OSeMOSYS or AdOpT-NET0 failed with "Microsoft Visual C++ 14.0 or greater is required" or "Could not find vswhere.exe" when the system Python was 3.14 or newer, or 32-bit. pip then built pandas and shapely from source. TEMPO now only uses a 64-bit Python 3.10 to 3.13 (3.12 or 3.13 for AdOpT-NET0). On Windows it downloads Python 3.12 when none fits. Reinstall an engine from Settings if its venv was built with another Python.

## [4.2.0] - 2026-11-20

TEMPO 4.2 shows the problems in a model next to the thing that needs fixing, lets you edit a model's own scenarios in Scenario Studio, and draws the SPORES figures of Lombardi et al. (2020) for any run. It also fixes Calliope 0.6.8 scenario runs, which solved the baseline model.

### Added

- **Model check overhaul** — issues are now critical, error or warning.
  - Only critical problems block a run: no locations, no technologies, an invalid date
    range, duplicate location names, or links to missing locations. Errors ask you to
    confirm with **Run anyway**. Warnings never block.
  - A **Model check** indicator in the sidebar opens a drawer with every issue for the
    loaded model.
  - Each item has a **Fix** link to the exact row, field or technology. Problems with a
    place on the map open the Map View, fly to the location and ring it.
  - Locations, links and technologies with issues carry a marker, and the Map View
    badges locations. Creation checks the draft as you work and shows a checklist for an
    empty model.
  - You can ignore a warning for one model and restore it later.
  - Scenarios are checked with their overrides applied. Run and Scenario Studio skip only
    the scenarios with critical problems and record why.
  - Run logs link entity names and issue codes to the item, in finished and failed runs
    too. All five engines return their issues with the run.
  - New checks cover lifetimes, capacity bounds, efficiencies, storage, carriers, the
    model unit, Calliope 0.6.8 capacity costs without a lifetime, and reservoirs with no
    inflow.
- **Model scenarios in Scenario Studio** — the scenarios and overrides that come with a
  model are listed in the side panel, and a **Model scenario** card applies one. You can
  edit values, add or remove settings, reorder an override, create a **New override** or
  **Duplicate as…**, and the edits are saved to the model. A guided builder asks what to
  change, which technology or location, which parameter and which value, and checks the
  choice as you go. Calliope engines apply the scenarios natively, and the other engines
  get them resolved first. Imported engine archives keep their overrides and scenarios.
- **One time window per model** — the start and end date are saved with the model and
  shared by the Run page, Scenario Studio, Export, MEME, resource profiles and the model
  check. Scenario Studio gets a time window field in its top bar.
- **Electricity demand card** — Locations and the location dialog show where a
  location's demand comes from, its yearly GWh, average and peak, and a sketch of the
  first week. **Rescale…** keeps the shape and sets a new average, and **Replace…**
  switches the source to a constant or another series.
- **SPORES paper figures** — Figures 1 to 6 and Tables 1, S1 and 2 of Lombardi et al.
  (2020), computed with the paper's definitions. They appear in the SPORES tab for every
  run, with the settings read from the result for models other than Italy. The SPORES
  map has hoverable bars and arrows and an in-map legend, and a multi-panel figure
  exports as PNG, SVG and CSV.
- **Import result** — loads a result contract JSON, such as one written by MEME, as a run.

### Changed

- The SPORES tab shows the paper figures first with a short cost summary. The
  per-technology views are behind a toggle.
- The Italy SPORES preset uses the paper's `nos` weight of 0.1.
- Demand regenerated in a model and technologies taken from the catalog are converted to
  the model unit, and a Calliope import sets the model unit.
- The Calliope service runs one solve at a time.
- The Go version is updated.

### Fixed

- **Calliope 0.6.8 scenario and override runs solved the baseline.** The runner wrote
  them into a place Calliope 0.6.8 ignores. This affected the Run page and the CO₂ cap of
  Scenario Studio. If you compare old scenario results, run them again. The renewable
  minimum and reserve margin settings also used the wrong keys.
- Two solves at once in one Calliope service could deadlock.
- Scenario Studio dropped results, sent no time series for a model that was not the
  loaded one, and ran the full year because it had no time window.
- Saved CSV time series whose index header was blank lost their date column.
- Override location and technology ids were not normalised, and override-only CSV files
  were not copied from the templates.
- Substations with an undefined technology in drafts and older models now get it filled
  in.
- The SPORES ensemble comparison no longer shows empty per-slack cells, and an imported
  result reads the slack from the SPORES when the metadata has none.
- Map View says **Update Location** when you edit an existing location.

## [4.1.1] - 2026-11-11

Fixes for placing and linking locations on the map, and one set of colours and one legend for both map views.

### Added

- **Drag to move a location** in Creation. Drag a marker and the map stops panning so the
  marker moves, and the distance of its links is updated.
- **Shared legend** for Creation and Map View. It lists node kinds, technologies and
  links with the same colours the map draws.

### Changed

- Technology colours, location markers and link colours are now computed in one place,
  so Creation and Map View look the same.

### Fixed

- Locations and links created in the same millisecond, such as a mesh import followed by
  a manual add, no longer get the same id.
- In link mode, a click now picks the nearest model location within 24 px. Before, it
  often hit the larger OpenStreetMap substation or plant marker underneath and no link
  was made. It also says when you click twice on the same location or when two
  locations are already linked.

## [4.1.0] - 2026-11-10

TEMPO 4.1.0 estimates how much electricity each substation supplies, and calculates PV
and wind profiles for your technologies, with weather overlays on the map. It also
adds a Components installer and makes location names unique.

### Added

- **Substation demand estimation** — the Study Area tool can estimate how much electricity
  each distribution substation supplies, anywhere in the world. The default for this is
  **Estimate from data**.
  - It places the demand with a global 1 km electricity-consumption map (Chen & Gao, 2022).
  - It scales the total to national demand statistics (Our World in Data).
  - It places the mining share of national demand (UN energy statistics) on mine sites from
    OpenStreetMap, or from Maus et al. (2022) satellite mining areas where OpenStreetMap is
    thin. Mines are withdrawn at their high-voltage substation. Against Chile's metered 2024
    withdrawals, this cut the median error on area totals from 51 % to 19 %.
  - It gives each substation a BDEW sector mix from OpenStreetMap land use.
  - It shifts the load shapes by six months in the southern hemisphere.
  - You can edit each substation's GWh and mix, or the area total, before import.
  - It runs as a local service in the new **Demand estimation** component.
- **Demand cells layer** — each substation's service area is saved with the model. In
  Creation and Map View it can be shown, coloured by density or total, under the new
  **Overlays** section of the map-style menu.
- **PV and wind profiles** — a technology can get an hourly capacity-factor profile
  calculated from Open-Meteo ERA5 weather. PV uses `pvlib` and wind uses turbine
  curves. Each dialog shows the points on a map, a daily and typical-day chart, and
  a table with tilt, azimuth and yield per point. PV tilt and azimuth can be
  optimised. Dispatchable plants and tidal or run-of-river techs get availability
  profiles from the technology database. A profile is written into the model as
  an ordinary time series (see the new Resource Profiles guide). It runs as a
  local renewables service.
- **Sunshine and wind overlays** — show solar irradiance as a raster and wind as
  animated streamlines on the map to compare sites.
- **Components installer** — Settings → Components installs and removes engines,
  solvers, services and tools. Removing an engine stops its service and deletes
  its Python environment. Engine panels have a repair button for a damaged
  service layer.
- **Chronological time scheme for OSeMOSYS** — windows of up to 31 days run with one
  season per real day, so non-cyclic storage and non-repeating profiles are exact.
  Longer windows keep the representative scheme.

### Changed

- The demand environment `demand-venv` replaces `demandlib-venv`. Uninstalling the
  component also removes the old one.
- The population split remains available as **Population split**.
- Runs convert to MW and MWh when they leave the model, and results are always shown
  in MW. A saved kW model needs its **Model unit** set on the Run page. SPORES
  metrics follow the same unit.
- Overpass queries go through the backend, and the map tile sources were updated.

### Fixed

- Location names are the keys of a model, so they are now unique. Duplicates are
  blocked in the dialogs and repaired when a model loads.
- Technologies used on a location but missing from the model's technology list
  (for example OpenStreetMap imports that use template ids) are added when the
  model loads, instead of leaving the plant with no parent, carriers or costs.

## [4.0.1] - 2026-10-19

Updates from inside the app, model checks before you run, and a round of interface polish.

### Added

- **In-app updates** — TEMPO checks the latest GitHub release at startup and every
  6 hours. It downloads the installer for your install type (Windows installer,
  AppImage or `.deb`), checks its SHA-256 digest and installs it. You can skip a
  version, or run a check from Settings → About.
- **Model readiness checks** — the Save dialog and the Run view list problems in
  a model before it runs, with a link to the view that fixes each one.
- **Multi-carrier conversion** — conversion technologies with several output
  carriers now work in Calliope 0.6.8 and 0.7, PyPSA, OSeMOSYS and AdOpT-NET0.
- **Server templates** — the Italian, UK and Cambridge example models download
  on demand and are cached.
- **Custom title bar** with app menus, and guided tours with animated how-to
  visuals.
- **Grey map style** for a muted OpenStreetMap look.

### Changed

- Templates are no longer bundled, so the installers are smaller.
- Resource scaling and demand handling now match across the engines.
- Redesigned dashboard overview, result charts, solver log viewer, notifications,
  dropdowns, map popups and the timeseries filter sidebar. Page headers and
  edit/delete buttons look the same everywhere.
- You can switch models from the active-model card in the sidebar. Models has a
  compact bar for bulk actions.
- Settings offers "Restart now" after you change the default view.
- Tutorial screenshots show the current interface.

### Fixed

- Restarting the guided tour works every time.
- The title bar shows the right title.

## [4.0.0] - 2026-10-14

TEMPO 4 is a redesign and a wider reach. The whole app has a new look that matches
the website, you can build a regional model from nothing but a place name, and all
five engines now agree on the same models. Scenario Studio moves to a year-by-year
board, and What's new now shows the release notes right inside the app.

### Added

- **Study area from a place name** — search for a city, province or country and
  TEMPO finds the boundary, pulls substations and lines from OpenStreetMap and
  builds a zonal model. A network-builder wizard, voltage filtering and substation
  classification let you shape the result before it is imported.
- **Synthetic demand for substations** — regional demand is spread over the
  substations (evenly or weighted by voltage), and each one gets an hourly load
  shape. Shapes come from a built-in generator or, optionally, from `demandlib`
  (BDEW standard load profiles, including the BDEW25 sectors), with a preview
  before you apply them.
- **Scenario Studio year board** — scenarios are laid out year by year, with
  config cards nested inside year cards. Cards cover emissions caps and renewable
  targets, and boards are saved per model. A sequential-run toggle runs the years
  one after another. The scenario transformations also gain link-capacity and
  vintage-residual operations.
- **SPORES reproduction of Lombardi et al. (2020)** — a paper panel and a
  comparison script to check TEMPO's SPORES results against the published study.
  SPORES support is extended to the Calliope 0.7 engine and to MEME.
- **Calliope YAML import and MEME conversion** — richer import of existing
  Calliope models, and conversion of a TEMPO model to the MEME format.
- **What's new in the app** — release notes are read from the GitHub releases of
  the project, with a version picker for older releases.
- **Ollama gateway** — an optional service with API-key authentication and rate
  limiting, for sharing one local model with a team.
- **Interoperability page** on the website, with a table of what carries over
  between engines.

### Changed

- **New interface** — the app now follows the website's design (Inter, square
  corners, black and white, Material Symbols). The dashboard, tutorial, sidebar,
  map editor, data pages, Run, Export, Settings, Scenario Studio, Tech Library,
  Models and Results views, and the map legend were all redesigned.
- **Engines agree on the same model** — PyPSA, OSeMOSYS, AdOpT-NET0 and both
  Calliope versions now use the same cost, capacity and storage conventions
  (shared helpers in `engine_common.py`), and `scripts/verify_engines.py` checks
  them against each other. The OSeMOSYS export is a self-contained parity dataset
  that imports back without loss. AdOpT-NET0 now runs as a pure LP.
- **HiGHS** is the solver shown in the Run view.
- The map basemap was switched to avoid API limits, and `maplibre-gl` is now 6.x.
- The Go backend's Overpass client caches power-grid queries for 10 minutes.
- Dependencies were updated, including Go modules, `react-map-gl` and the
  `shell-quote` override.

### Fixed

- The Model Advisor report and chat are kept when you switch tabs in Results.
- API keys are trimmed before they are saved, so a pasted trailing space no
  longer breaks a provider.
- Duplicate `removeLink` export in the location manager hook.
- Result maps no longer fail to load with `maplibre-gl` 6, which changed how the
  module is exported.
- Stray text in the sidebar, and development setup on Linux.

## [3.1.0] - 2026-08-27

TEMPO 3.1 introduces **Model Advisor** — an in-app assistant that turns a run's
results into a plain-language report and answers follow-up questions, helping
modellers interpret outcomes and decide what to change next. It runs on an LLM
provider of your choice (a cloud service or a local model on your own hardware);
no key or model is bundled, and model data is sent off-device only when you use
the feature.

### Added

- **Model Advisor** — a new tab in the Results view that auto-generates a
  structured report (what the solver decided, the key trade-offs, and
  recommendations) and provides a chat to ask questions about the selected run.
  Every statement is grounded in the run's frozen result contract, and the
  assistant also critiques the model's input assumptions (costs, potentials,
  efficiencies), not just the outcome.
- **Bring-your-own-key, multi-provider support** — Anthropic (Claude),
  Google (Gemini), OpenAI, any OpenAI-compatible endpoint, **Groq** (free tier),
  and **Ollama** for a local model. Provider, model, and key are configured in
  Settings → Model Advisor.
- **Local / private inference (Ollama)** — needs no API key and keeps model data
  on your own hardware; point it at localhost or another machine on your network,
  with a built-in connection test and troubleshooting hints.
- **Context controls** — a live token estimate plus "Data sent" caps to
  downsample the dispatch series, limit to the top-N capacity/cost keys, and
  include or exclude the model-input digest, so large models fit within a
  provider's context window.

### Security & Privacy

- API keys are stored **encrypted at rest** in the Electron main process
  (`safeStorage`); the renderer only ever sees a provider id and a `hasKey` flag.
  All provider calls run in the main process (no keys in the DOM, no CORS). Model
  data leaves the device only when the feature is used — and never when a local
  (Ollama) provider is selected.

### Fixed

- Reports to "thinking" models (Gemini 2.5 / 3 Flash) no longer return an empty
  response or time out on large contexts: the output-token budget reserves
  headroom for server-side reasoning and the response timeouts were raised.
- Transient provider errors (HTTP 429 / 500 / 502 / 503 / 504) are now retried
  automatically with exponential backoff.
- A base URL configured for one provider can no longer leak into another —
  fixed-endpoint providers ignore a stale base URL.

## [3.0.0] - 2026-08-25

TEMPO v3 builds a scenario-analysis and reporting layer on top of the v2
multi-engine core: design policy scenarios from reusable recipes, compare many
runs side by side, and export publication-ready maps, charts, and data.

### Added

- **Scenario Studio** — a policy-recipe library that replaces hand-built
  overrides for common studies. Ships demand growth, renewable transition,
  carbon cap, and cost sensitivity recipes (each with tests), configured through
  a guided UI and applied across engines.
- **Multi-model comparison** — a multi-model matrix view with selectable KPIs and
  a heatmap, plus a BatchComparison panel for visualising results across many
  jobs at once.
- **New results metrics** — unmet-demand and imports metrics extracted into the
  frozen contract and surfaced as KPIs, including demand metrics broken down by
  location.
- **Choropleth maps** — RegionChoropleth visualisation of demand metrics with
  bundled commune GeoJSON for regional (e.g. Chile) models.
- **Export overhaul** — a dedicated results export panel with live map previews;
  SVG generation for node/transmission maps and capacity, generation, and
  technology-mix maps; choropleth SVG export; and resultCharts / resultExports
  utilities for downloadable charts and data (JSON / CSV).
- **Custom operations editor** with per-engine capability warnings.
- **Tech Library panel** — enhanced technology management backed by the public
  tech database API.
- **Engine-neutral technology parameters** — a new parameter-ontology editor in
  the Creation view lets you set common technology values (capacity, efficiency,
  lifetime, CAPEX…) once and have them translated automatically to each engine.
  A single source of truth (`parameterOntology.json`) is shared by the JS UI and
  the Python translators (PyPSA / OSeMOSYS / AdOpT-NET0), with an opt-in
  Engine-specific panel for raw fields unique to one framework.
- **Shared running-jobs management** across the Run and Scenario Studio views.

### Changed

- **Simplified Creation sidebar** — location placement is now a single
  "Add Location" action (the separate Single/Multiple modes were removed).

- **MEME remote execution** — added a MEME server proxy and engine-specific
  handling (e.g. `allow_unmet_demand`) in the canonical model conversion, with
  improved contract fetching and time handling.
- **Calliope 0.7 importer** — root detection and user selection when a ZIP
  contains multiple models, plus translation/import fixes.
- Native Python virtual-environment setup and installation commands.
- Backend PID handling and production/development API URL resolution.
- Go toolchain updated to 1.26.6 with refreshed module dependencies.

## [2.0.0] - 2026-07-24

TEMPO v2 turns the single-engine modelling tool into a multi-engine energy
optimization platform — run one model on four local solvers or push it to a
remote server, with a rebuilt results dashboard and a far more forgiving import
pipeline.

### Added

- **PyPSA and OSeMOSYS engines** — both adapters are now fully supported, joining
  Calliope 0.6.8 / 0.7 and AdOpT-NET0. Engine and solver are selected per run and
  all four return the same frozen result contract, so every dashboard works
  unchanged across engines.
- **MEME remote execution** — send one canonical model to a remote MEME
  (Multi Energy Model Execution) server and have it translated and solved on
  PyPSA, Calliope 0.7, or AdOpT-NET0 without a local Python venv. Presents the
  same run/results surface as local engines via log polling.
- **Rebuilt results dashboard** — new tabbed analysis: Overview, Dispatch, Flow,
  Costs, Shadow prices, Analysis, Logs, and SPORES, plus transmission flow drawn
  on the results map and KPI cards.
- **Enhanced Calliope YAML importer** — imports 0.6.x / 0.7 models from a ZIP,
  folder, or loose YAML + CSV with recursive `import:` resolution and detailed
  warnings for missing timeseries.
- **CSV import wizard** — a guided, multi-step flow to build a full model
  (locations, links, technologies, scenarios, resource profiles) from spreadsheets.
- **Run and scenario management** — Active Jobs and Completed Runs panels, batch
  runs across selected scenarios and override groups, and a dedicated SPORES
  configuration panel (near-optimal alternatives, Calliope 0.6.8).
- **Shadow-price extraction and UI** (Calliope 0.7) plus custom math input.
- **TimeSeries editor** improvements — filterable data-table view, `data_table`
  source type, and storage initial-state configuration.
- **App settings** — default landing view and auto-save toggle; per-engine install
  panels in Settings.

### Changed

- Shared `engine_service_base.py` for the Python FastAPI runners.
- Makefile now orchestrates the combined npm + Go build.
- Landing page updated to v2 (engine lineup, "What's New in v2" section, download
  links).

### Under the hood

- Expanded test coverage: MEME format/client, YAML import, run service, and
  results-format modules.

## [1.0.0] - 2026-07-13

Initial public release.

- Electron desktop app for building, configuring, and running Calliope 0.6.8
  energy system models through a GIS-first GUI.
- Calliope 0.7 dual-engine support and AdOpT-NET0 integration.
- OpenStreetMap ingestion pipeline (Geofabrik + PostGIS + GeoServer) and
  interactive map-based model authoring.
- Timeseries editor, override/scenario engine, and SPORES mode.
- H₂ and CCS plant simulation services.

[4.3.0]: https://github.com/THD-Spatial-AI/TEMPO/releases/tag/Release_V4.3.0
[4.2.4]: https://github.com/THD-Spatial-AI/TEMPO/releases/tag/Release_V4.2.4
[4.2.3]: https://github.com/THD-Spatial-AI/TEMPO/releases/tag/Release_V4.2.3
[4.2.2]: https://github.com/THD-Spatial-AI/TEMPO/releases/tag/Release_V4.2.2
[4.2.1]: https://github.com/THD-Spatial-AI/TEMPO/releases/tag/Release_V4.2.1
[4.2.0]: https://github.com/THD-Spatial-AI/TEMPO/releases/tag/Release_V4.2.0
[4.1.1]: https://github.com/THD-Spatial-AI/TEMPO/releases/tag/Release_V4.1.1
[4.1.0]: https://github.com/THD-Spatial-AI/TEMPO/releases/tag/Release_V4.1.0
[4.0.1]: https://github.com/THD-Spatial-AI/TEMPO/releases/tag/Release_V4.0.1
[4.0.0]: https://github.com/THD-Spatial-AI/TEMPO/releases/tag/v4.0.0
[3.1.0]: https://github.com/THD-Spatial-AI/TEMPO/releases/tag/v3.1.0
[3.0.0]: https://github.com/THD-Spatial-AI/TEMPO/releases/tag/v3.0.0
[2.0.0]: https://github.com/THD-Spatial-AI/TEMPO/releases/tag/v2.0.0
[1.0.0]: https://github.com/THD-Spatial-AI/TEMPO/releases/tag/release
