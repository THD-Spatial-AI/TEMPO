# Glossary

**AdOpT-NET0**
An open-source optimisation framework for multi-energy systems and net-zero pathways. TEMPO runs it as a pure linear program.

**Calliope**
An open-source energy system modelling framework in Python. Models are written in YAML and CSV. TEMPO uses version 0.6.8 as its reference engine and 0.7 (pre-release) as an optional engine.

**Carrier**
A form of energy that flows between technologies, such as electricity, heat or hydrogen.

**Deck.gl**
A WebGL framework for large geospatial layers. TEMPO draws the model and OSM layers with it.

**Electron**
A framework for desktop applications built from Node.js (main process) and Chromium (renderer).

**FastAPI**
A Python web framework. Every engine and tool service in TEMPO is a FastAPI application.

**GeoServer, PostGIS**
A geospatial server and a spatial database. Optional in TEMPO, for a local OpenStreetMap snapshot.

**HiGHS**
An open-source linear and mixed-integer solver. The default solver for every engine except OSeMOSYS.

**GLPK**
The GNU Linear Programming Kit. Used by the OSeMOSYS engine.

**Link**
A transmission connection between two locations. Energy can flow both ways.

**Location**
A node of the model with coordinates and the technologies placed there.

**MapLibre GL**
An open-source WebGL map library that renders TEMPO's base map.

**MEME**
A remote execution server that solves TEMPO models on another machine.

**Model check**
TEMPO's checks of a model before a run, graded critical, error or warning.

**Model Advisor**
The Results tab that asks a user-chosen LLM to explain a run.

**Nominatim, Overpass API**
OpenStreetMap's geocoder and query API. TEMPO uses them to find study-area boundaries and the power grid inside them.

**OSeMOSYS**
The Open Source Energy Modelling System. TEMPO writes it through otoole-compatible CSVs and solves it with GLPK.

**Override, scenario**
Calliope concepts: an override is a named set of changes to a model, a scenario a named list of overrides.

**PyPSA**
Python for Power System Analysis, an open-source power and energy system framework.

**Release gate**
The check required before an engine-related release: an input audit and objective equivalence with Calliope 0.6.8.

**Result contract**
The JSON structure every runner returns, so results views work for every engine.

**Scenario Studio**
TEMPO's board for building year-by-year scenarios and running them as a batch.

**SPORES**
Spatially explicit Practically Optimal REsultS: a method that finds alternative systems that cost slightly more than the optimum but look different.

**SQLite**
A file-based database. TEMPO stores models and run history in `calliope.db`.

**Study Area**
TEMPO's tool that builds a zonal model from a place name and OpenStreetMap data.

**Translator**
The code that turns TEMPO's internal model into an engine's own model.
