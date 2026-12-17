import { Link } from 'react-router-dom'
import Footer from '../components/Footer'
import model from '../public/img/app/map-view.webp'
import InteractiveQGIS from '../public/img/app/study-area.webp'
import Results from '../public/img/app/results.webp'
import ScreenTimeseries from '../public/img/app/timeseries.webp'
import ScreenRun from '../public/img/app/run.webp'

export default function Features() {
  const workflowSteps = [
    {
      num: '01',
      title: 'Ingest',
      desc: 'Search for a region by name and pull its grid from OpenStreetMap, load timeseries from CSV, or open an existing Calliope, PyPSA or OSeMOSYS model.',
    },
    {
      num: '02',
      title: 'Architect',
      desc: 'Click the map to place nodes, draw transmission links and assign technologies from the catalog. CAPEX and OPEX estimates update as you go.',
    },
    {
      num: '03',
      title: 'Parametrize',
      desc: 'Edit timeseries on the chart, give each substation a demand profile, and lay out scenarios year by year in Scenario Studio.',
    },
    {
      num: '04',
      title: 'Solve',
      desc: 'Run on Calliope 0.6.8 or 0.7, PyPSA, OSeMOSYS or AdOpT-NET0 on your machine, or send the job to a MEME server. Choose Plan, Operate or SPORES mode and watch the log while it runs.',
    },
    {
      num: '05',
      title: 'Analyze',
      desc: 'Dispatch charts, capacity maps with transmission lines, costs, shadow prices and SPORES alternatives. Compare runs side by side, export the figures, or ask Model Advisor what changed.',
    },
  ]

  return (
    <div className="text-primary selection:bg-primary selection:text-surface-container-lowest">
      <main className="pt-16">

        {/* Hero */}
        <section className="px-8 py-24 bg-surface">
          <div className="max-w-7xl mx-auto">
            <p className="font-bold text-[0.6875rem] uppercase tracking-[0.2em] text-outline mb-4">
              Features
            </p>
            <h1 className="text-[3.5rem] md:text-[5rem] font-bold tracking-[-0.03em] leading-tight mb-12">
              WHAT TEMPO<br />DOES
            </h1>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-12 items-end">
              <p className="font-medium text-[1.125rem] leading-[1.6] text-on-surface-variant max-w-xl">
                TEMPO is a desktop app for building and solving energy system models. You do the
                modelling on a map and in forms; TEMPO writes the input files, runs the engine and
                reads the results back.
              </p>
              <div className="flex flex-col border-l border-outline-variant/30 pl-8 space-y-2">
                <span className="text-[0.6875rem] font-bold uppercase tracking-widest text-outline">
                  v4.3.0 Stable
                </span>
                <span className="text-[0.6875rem] font-bold uppercase tracking-widest text-outline">
                  Architecture: x64
                </span>
                <span className="text-[0.6875rem] font-bold uppercase tracking-widest text-outline">
                  Engines: Calliope 0.6.8 / 0.7 · PyPSA · OSeMOSYS · AdOpT-NET0 · MEME (remote)
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* What's New in 4.3 */}
        <section className="py-32 px-8 bg-surface">
          <div className="max-w-7xl mx-auto">
            <div className="flex flex-col md:flex-row justify-between items-end mb-16 gap-8">
              <div>
                <span className="text-[0.6875rem] font-bold uppercase tracking-[0.3em] text-outline mb-4 block">
                  Release 4.3.0
                </span>
                <h2 className="text-[2.75rem] md:text-[3.5rem] font-bold tracking-tighter leading-none">
                  WHAT&rsquo;S NEW IN 4.3
                </h2>
              </div>
              <p className="max-w-md text-on-surface-variant font-medium">
                A dark theme, a way to describe your study for the Open Energy Platform, and a
                stamp on every run that lets you replicate it.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {[
                {
                  icon: 'dark_mode',
                  tag: 'Appearance',
                  title: 'A dark theme',
                  desc: 'Pick Light, Dark or System in Settings. The app, dialogs, tour, maps, charts and result overlays follow it, and so does the window. Chart and figure exports stay light.',
                },
                {
                  icon: 'description',
                  tag: 'Study metadata',
                  title: 'Describe the study',
                  desc: 'Authors, funders, sectors, technologies, scenarios with regions and years, datasets and reports, in the Open Energy Platform scenario bundle format with Open Energy Ontology terms. TEMPO fills in what it knows, and every model export carries scenario_bundle.json.',
                },
                {
                  icon: 'publish',
                  tag: 'Publish',
                  title: 'Share it on the OEP',
                  desc: 'Paste your OEP API token in Settings, then publish, update or pull the bundle. Only study metadata is sent, never model data or results.',
                },
                {
                  icon: 'fingerprint',
                  tag: 'Provenance',
                  title: 'Every run is stamped',
                  desc: 'The TEMPO version, engine, solver options, scenario, time window and a SHA-256 hash of the input sent to the engine. Two runs with the same hash solved the same input.',
                },
                {
                  icon: 'menu_book',
                  tag: 'Docs',
                  title: 'Docs match the app',
                  desc: 'The user guide, README, development setup and architecture pages were rewritten against the current screens and code.',
                },
              ].map((item) => (
                <div key={item.title} className="bg-surface-container-low border border-outline-variant/30 p-10 flex flex-col justify-between min-h-[260px]">
                  <div className="flex items-center justify-between">
                    <span className="material-symbols-outlined text-3xl">{item.icon}</span>
                    <span className="text-[0.6875rem] font-bold uppercase tracking-widest text-outline">{item.tag}</span>
                  </div>
                  <div>
                    <h3 className="text-xl font-bold uppercase mt-8 mb-3">{item.title}</h3>
                    <p className="text-on-surface-variant text-sm leading-relaxed">{item.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* What's New in 4.2 */}
        <section className="py-32 px-8 bg-black text-white">
          <div className="max-w-7xl mx-auto">
            <div className="flex flex-col md:flex-row justify-between items-end mb-16 gap-8">
              <div>
                <span className="text-[0.6875rem] font-bold uppercase tracking-[0.3em] text-white/60 mb-4 block">
                  Releases 4.2.0 to 4.2.4
                </span>
                <h2 className="text-[2.75rem] md:text-[3.5rem] font-bold tracking-tighter leading-none">
                  WHAT&rsquo;S NEW IN 4.2
                </h2>
              </div>
              <p className="max-w-md text-white/70 font-medium">
                Each problem in a model now sits next to the thing to fix. You can edit a model's
                own scenarios, draw the SPORES figures for any run, and solve at 3-hour steps.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[
                {
                  icon: 'fact_check',
                  tag: 'Model Check',
                  title: 'Problems point to the fix',
                  desc: 'Issues are critical, error or warning, and only critical ones stop a run. Every item has a Fix link that opens the exact row, field or technology, or flies to the location on the map. Locations and links with issues carry a marker, and you can ignore a warning for one model.',
                },
                {
                  icon: 'science',
                  tag: 'Scenarios',
                  title: 'Edit a model’s own scenarios',
                  desc: 'The scenarios and overrides that come with an imported model show up in Scenario Studio as cards. Change a value, add a setting or duplicate an override, using a builder that checks the technology, location, parameter and value as you go.',
                },
                {
                  icon: 'insights',
                  tag: 'SPORES',
                  title: 'The SPORES paper figures',
                  desc: 'Figures 1 to 6 and Tables 1, S1 and 2 of Lombardi et al. (2020), computed with the paper’s definitions for any SPORES run. A multi-panel figure exports as PNG, SVG and CSV, and Import result loads a result file as a run.',
                },
                {
                  icon: 'bolt',
                  tag: 'Demand',
                  title: 'A demand card on every location',
                  desc: 'See where a location’s demand comes from, its yearly GWh, average and peak, and the first week. Rescale it to a new average and keep the shape, or replace the source with a constant or another series.',
                },
                {
                  icon: 'date_range',
                  tag: 'Run',
                  title: 'One time window per model',
                  desc: 'The start and end date are saved with the model. The Run page, Scenario Studio, Export, MEME and the model check all use the same window, so a batch no longer runs a full year by accident.',
                },
                {
                  icon: 'sync_alt',
                  tag: 'Engines',
                  title: 'Calliope scenarios fixed',
                  desc: 'Calliope 0.6.8 runs used to ignore the scenario or override and solve the baseline. They now apply it, and the five engines return their issues with every run. If you compare old scenario results, run them again.',
                  link: { to: '/interoperability', label: 'How the translation works' },
                },
                {
                  icon: 'timer',
                  tag: 'Time',
                  title: '3-hour steps on three engines',
                  desc: 'A coarser time resolution, such as the res_3H override, now runs on Calliope 0.6.8, Calliope 0.7 and PyPSA. Calliope 0.7 also applies the reserve margin.',
                },
                {
                  icon: 'balance',
                  tag: 'Engines',
                  title: 'Same objective on three engines',
                  desc: 'On Calliope-Italy’s 2050_eff,no_old_techs,res_3H, Calliope 0.7 and PyPSA now match Calliope 0.6.8 to within 4e-7, with the same new capacities. Link costs, storage ratios, fixed resources and system-wide caps are translated, and anything that is not is listed in the run’s limitations. The HiGHS options from the Run page reach both engines, and PyPSA applies scenarios and overrides.',
                },
                {
                  icon: 'receipt_long',
                  tag: 'Results',
                  title: 'Revenues, consumption and units',
                  desc: 'Costs by technology include export and market revenues, so they add up to the objective. Demands, exports and curtailment sit in a consumption block, storage energy capacity is reported, and every result says what its fields hold.',
                },
                {
                  icon: 'system_update',
                  tag: 'Updates',
                  title: 'Silent updates on Windows',
                  desc: 'Updating from inside TEMPO keeps your data and Python environments, restarts the app and skips the setup wizard.',
                },
              ].map((item) => (
                <div key={item.title} className="bg-paper/5 border border-white/10 p-10 flex flex-col justify-between min-h-[260px]">
                  <div className="flex items-center justify-between">
                    <span className="material-symbols-outlined text-3xl">{item.icon}</span>
                    <span className="text-[0.6875rem] font-bold uppercase tracking-widest text-white/60">{item.tag}</span>
                  </div>
                  <div>
                    <h3 className="text-xl font-bold uppercase mt-8 mb-3">{item.title}</h3>
                    <p className="text-white/60 text-sm leading-relaxed">{item.desc}</p>
                    {item.link && (
                      <Link to={item.link.to} className="inline-block mt-4 text-sm font-bold text-white underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
                        {item.link.label}
                      </Link>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Model Builder: Node Interface */}
        <section className="bg-surface-container-lowest py-32 px-8 ghost-border">
          <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-16">
            {/* Left: copy */}
            <div className="lg:col-span-4">
              <div className="sticky top-32">
                <span className="material-symbols-outlined text-primary text-4xl mb-6 block">
                  account_tree
                </span>
                <h2 className="text-[2.75rem] font-bold tracking-tight leading-none mb-6">
                  MODEL BUILDER
                </h2>
                <p className="text-on-surface-variant mb-8 leading-relaxed">
                  You build the model topology on a map. Click to place location nodes, draw
                  transmission links and assign technologies. Each node becomes a Calliope <code className="text-xs bg-black/5 px-1">locations.yaml</code> entry.
                </p>
                <ul className="space-y-4">
                  {['Click-to-place node & link authoring', 'Drag a location to move it', 'Calliope YAML export without data loss', 'Templates: Italy, UK & Cambridge'].map(
                    (item) => (
                      <li
                        key={item}
                        className="flex items-center gap-3 text-[0.6875rem] font-bold uppercase tracking-widest"
                      >
                        <span className="material-symbols-outlined text-[1rem]">check_circle</span>
                        {item}
                      </li>
                    )
                  )}
                </ul>
              </div>
            </div>

            {/* Right: node UI mockup */}
            <div className="lg:col-span-8">
              <div className="bg-surface ghost-border overflow-hidden">
                <img
                  className="block w-full h-auto"
                  width="1600"
                  height="1000"
                  alt="Map View of an Italy model with 29 locations joined by links, the location list on the left and a technology legend on the right."
                  src={model}
                />
              </div>
            </div>
          </div>
        </section>

        {/* Interactive GIS */}
        <section className="py-32 px-8 bg-surface">
          <div className="max-w-7xl mx-auto">
            <div className="flex flex-col md:flex-row justify-between items-end mb-16 gap-8">
              <div>
                <span className="material-symbols-outlined text-primary text-4xl mb-6 block">map</span>
                <h2 className="text-[2.75rem] font-bold tracking-tight">INTERACTIVE GIS</h2>
              </div>
              <p className="max-w-md text-on-surface-variant font-medium">
                Search for a place by name and TEMPO fetches its power lines, substations and
                plants from OpenStreetMap, filtered by voltage if you like. For larger areas you can
                load a Geofabrik extract into PostGIS instead. Either way, the network becomes model
                locations and links in one step.
              </p>
            </div>

            <div className="ghost-border overflow-hidden">
              <img
                className="block w-full h-auto"
                width="1600"
                height="1000"
                loading="lazy"
                alt="Study area of Lower Bavaria: OpenStreetMap power lines, substations and plants on the map, with 1117 lines, 3717 substations and 3763 plants counted in the side panel."
                src={InteractiveQGIS}
              />
            </div>
            <p className="mt-4 text-[0.6875rem] text-outline">
              Map data ©{' '}
              <a
                href="https://www.openstreetmap.org/copyright"
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:text-primary"
              >
                OpenStreetMap contributors
              </a>
              , available under the{' '}
              <a
                href="https://opendatacommons.org/licenses/odbl/"
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:text-primary"
              >
                Open Database Licence (ODbL)
              </a>
              . Geocoding via{' '}
              <a
                href="https://nominatim.openstreetmap.org"
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:text-primary"
              >
                Nominatim
              </a>
              {' '}under the{' '}
              <a
                href="https://operations.osmfoundation.org/policies/nominatim/"
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:text-primary"
              >
                Nominatim Usage Policy
              </a>
              .
            </p>
          </div>
        </section>

        {/* Result Analysis */}
        <section className="bg-surface-container-lowest py-32 px-8 ghost-border">
          <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-16 items-start">
            {/* Left: full-width screenshot */}
            <div className="lg:col-span-8">
              <div className="bg-surface ghost-border overflow-hidden">
                <img
                  className="w-full h-auto"
                  alt="Results dashboard for a one-week Calliope run of the Italy model: a map with installed capacity per location and a bar chart of capacity by technology."
                  src={Results}
                />
              </div>
            </div>

            {/* Right: sticky copy */}
            <div className="lg:col-span-4">
              <div className="sticky top-32">
                <span className="material-symbols-outlined text-primary text-4xl mb-6 block">
                  data_exploration
                </span>
                <h2 className="text-[2.75rem] font-bold tracking-tight leading-none mb-6">
                  RESULT ANALYSIS
                </h2>
                <p className="text-on-surface-variant mb-8 leading-relaxed">
                  When the solver finishes, the results open in a dashboard with one tab per topic:
                  installed capacity, hourly dispatch, costs, transmission flows, shadow prices and
                  LCOE. All five engines fill the same tabs.
                </p>
                <ul className="space-y-4">
                  {['Energy dispatch by technology', 'Installed capacity breakdown', 'Levelized cost of electricity (LCOE)', 'Filterable by tech group & time window', 'SPORES alternative plans grid', 'Multi-scenario comparison dashboard', 'Transmission links on the results map', 'Shadow prices', 'AI-written run report'].map(
                    (item) => (
                      <li
                        key={item}
                        className="flex items-center gap-3 text-[0.6875rem] font-bold uppercase tracking-widest"
                      >
                        <span className="material-symbols-outlined text-[1rem]">check_circle</span>
                        {item}
                      </li>
                    )
                  )}
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* Timeseries Editor */}
        <section className="py-32 px-8 bg-surface">
          <div className="max-w-7xl mx-auto">
            <div className="flex flex-col md:flex-row justify-between items-end mb-16 gap-8">
              <div>
                <span className="material-symbols-outlined text-primary text-4xl mb-6 block">ssid_chart</span>
                <h2 className="text-[2.75rem] font-bold tracking-tight">TIMESERIES EDITOR</h2>
              </div>
              <p className="max-w-md text-on-surface-variant font-medium">
                Edit CSV timeseries one column at a time. Drag points on the chart to reshape a demand
                curve or resource profile, and switch between line, bar and scatter views by season,
                month or a window you pick.
              </p>
            </div>
            <div className="ghost-border overflow-hidden">
              <img
                className="block w-full h-auto"
                width="1600"
                height="1000"
                loading="lazy"
                alt="Time Series editor showing two weeks of hourly regional demand for five Italian zones, with range, resolution and column controls."
                src={ScreenTimeseries}
              />
            </div>
          </div>
        </section>

        {/* Complete Feature Set */}
        <section className="py-32 px-8 bg-surface-container-lowest">
          <div className="max-w-7xl mx-auto">
            <h2 className="text-[2.75rem] font-bold tracking-tight mb-4 uppercase">
              Complete Feature Set
            </h2>
            <p className="text-on-surface-variant max-w-2xl mb-16">
              The rest of what TEMPO can do, in one place.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 auto-rows-[280px]">

              {/* Multi-Format Export — wide */}
              <div className="md:col-span-8 bg-black p-10 flex flex-col justify-between text-white">
                <span className="material-symbols-outlined text-3xl">output</span>
                <div>
                  <h3 className="text-2xl font-bold uppercase">Multi-Framework Export</h3>
                  <p className="text-neutral-300 mt-3 max-w-md">
                    Export a model as a Calliope ZIP archive or in the input format of PyPSA,
                    OSeMOSYS or AdOpT-NET0, so you can keep working on it outside TEMPO.
                  </p>
                </div>
              </div>

              {/* YAML Model Import — narrow */}
              <div className="md:col-span-4 bg-surface p-10 flex flex-col justify-center items-start">
                <span className="material-symbols-outlined text-4xl mb-4">upload_file</span>
                <h3 className="text-lg font-bold uppercase">Model Import</h3>
                <p className="text-[0.75rem] mt-2 text-on-surface-variant">
                  Open Calliope 0.6 or 0.7 YAML, PyPSA netCDF or CSV, or an OSeMOSYS otoole
                  dataset. TEMPO detects the format from the files in the archive.
                </p>
              </div>

              {/* SPORES — wide */}
              <div className="md:col-span-8 bg-surface p-10 flex flex-col justify-between">
                <div>
                  <span className="text-[0.6875rem] font-bold uppercase tracking-widest text-outline">Near-optimal Diversity</span>
                  <h3 className="text-2xl font-bold uppercase mt-2">SPORES Mode</h3>
                </div>
                <div>
                  <p className="text-on-surface-variant mb-6">
                    Ask for N near-optimal alternatives that stay within a cost margin you set
                    but differ as much as possible in where things get built. A single optimum
                    hides these options; SPORES lists them.
                  </p>
                  <div className="flex gap-3 flex-wrap">
                    <span className="text-[0.6875rem] font-bold uppercase tracking-widest border border-black px-3 py-1">Cost Slack %</span>
                    <span className="text-[0.6875rem] font-bold uppercase tracking-widest border border-black px-3 py-1">N Alternatives</span>
                    <span className="text-[0.6875rem] font-bold uppercase tracking-widest border border-black px-3 py-1">0.6.8 local · 0.7 via MEME</span>
                  </div>
                </div>
              </div>

              {/* Scenario Comparison — narrow */}
              <div className="md:col-span-4 bg-surface p-10 flex flex-col justify-center items-start">
                <span className="material-symbols-outlined text-4xl mb-4">compare</span>
                <h3 className="text-lg font-bold uppercase">Scenario Comparison</h3>
                <p className="text-[0.75rem] mt-2 text-on-surface-variant">
                  Pick any finished runs and compare their KPIs, capacity mixes and dispatch
                  profiles side by side.
                </p>
              </div>

              {/* Override & Scenario Engine — wide */}
              <div className="md:col-span-8 bg-surface p-10 flex flex-col justify-between">
                <div>
                  <span className="text-[0.6875rem] font-bold uppercase tracking-widest text-outline">Scenarios</span>
                  <h3 className="text-2xl font-bold uppercase mt-2">Overrides &amp; Scenario Studio</h3>
                </div>
                <div>
                  <p className="text-on-surface-variant mb-6">
                    Group changes to any technology constraint under a name and switch them on per
                    run. For whole studies, Scenario Studio builds the changes from cards laid out
                    by year and runs every variant as one batch.
                  </p>
                  <div className="flex gap-3 flex-wrap">
                    <span className="text-[0.6875rem] font-bold uppercase tracking-widest border border-black px-3 py-1">Cost Overrides</span>
                    <span className="text-[0.6875rem] font-bold uppercase tracking-widest border border-black px-3 py-1">CO₂ Limits</span>
                    <span className="text-[0.6875rem] font-bold uppercase tracking-widest border border-black px-3 py-1">Policy Runs</span>
                  </div>
                </div>
              </div>

              {/* Offline-First — narrow */}
              <div className="md:col-span-4 bg-surface p-10 flex flex-col justify-center items-start">
                <span className="material-symbols-outlined text-4xl mb-4">laptop_mac</span>
                <h3 className="text-lg font-bold uppercase">Local First</h3>
                <p className="text-[0.75rem] mt-2 text-on-surface-variant">
                  Models live in a local database and solve on your machine. You only need a
                  connection for map data, AI analysis and remote runs.
                </p>
              </div>

            </div>
          </div>
        </section>

        {/* Engineering Workflow Deep Dive */}
        <section className="py-32 px-8 bg-black text-white">
          <div className="max-w-7xl mx-auto">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-24 items-center">
              <div>
                <h2 className="text-[3.5rem] font-bold tracking-tighter leading-none mb-12">
                  THE WORKFLOW
                </h2>
                <div className="space-y-12">
                  {workflowSteps.map((step) => (
                    <div key={step.num} className="flex gap-8 group">
                      <div className="text-[1.5rem] font-black text-outline opacity-30 group-hover:opacity-100 transition-opacity">
                        {step.num}
                      </div>
                      <div>
                        <h4 className="text-xl font-bold uppercase mb-2">{step.title}</h4>
                        <p className="text-on-tertiary text-sm leading-relaxed">{step.desc}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Solver visual */}
              <div className="relative bg-paper/5 p-12 border border-white/10 aspect-square flex flex-col justify-center items-center">
                <div className="border border-white/20 absolute inset-0 m-12"></div>
                <span
                  className="material-symbols-outlined text-white/20"
                  style={{ fontSize: '8rem' }}
                >
                  settings_input_component
                </span>
                <div className="mt-8 text-center">
                  <div className="text-[0.6875rem] font-bold tracking-[0.3em] uppercase opacity-50 mb-2">
                    Optimization Engine
                  </div>
                  <div className="text-2xl font-bold">5 ENGINES + MEME</div>
                  <div className="text-xs text-white/40 mt-1 font-medium tracking-widest uppercase">Calliope 0.6.8 · 0.7 · PyPSA · OSeMOSYS · AdOpT-NET0</div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Live Runner & SSE Streaming */}
        <section className="py-32 px-8 bg-surface">
          <div className="max-w-7xl mx-auto flex flex-col items-center">
            <span
              className="material-symbols-outlined text-error text-4xl mb-6"
              style={{ fontVariationSettings: "'FILL' 1" }}
            >
              sensors
            </span>
            <h2 className="text-[2.75rem] font-bold tracking-tight text-center mb-6">
              LIVE RUNNER
            </h2>
            <p className="text-center max-w-2xl text-on-surface-variant mb-16">
              The solver log streams into the app while the model runs, so you can see whether it
              is still building, solving or has stopped on an error. Remote MEME runs show the same
              log, refreshed every couple of seconds.
            </p>

            <div className="w-full max-w-5xl ghost-border overflow-hidden">
              <img
                className="block w-full h-auto"
                width="1600"
                height="1000"
                loading="lazy"
                alt="Run page during a Calliope run of the Italy model: time horizon and solver options on the left, and on the right the active run with elapsed time, CPU, memory and the solver log."
                src={ScreenRun}
              />
            </div>
          </div>
        </section>

      </main>
      <Footer dark />
    </div>
  )
}
