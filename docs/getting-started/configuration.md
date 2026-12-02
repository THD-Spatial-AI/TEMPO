# Configuration

TEMPO works without configuration. The settings below live in **Settings**, which you open from the bottom of the sidebar.

---

## General

| Setting | What it does |
|---|---|
| **Default view** | The page TEMPO opens on: Dashboard, Models, Creation, Map View, Run or Results. Takes effect at the next start |
| **Auto-save** | Saves model changes 1.5 s after you stop editing. When off, save with `Ctrl+S`; TEMPO still asks before you leave unsaved changes |
| **Check for updates automatically** | Asks GitHub for a newer release at startup and every 6 hours |

---

## Optimization Engines

One panel per engine (Calliope 0.6.8, Calliope 0.7, PyPSA, OSeMOSYS, AdOpT-NET0). Each panel shows whether the engine's Python environment and service are working, and lets you install, repair or remove it.

The **Components** list in the same section installs and removes engines, solvers (CBC, GLPK) and tools (OSM region tools, Demand estimation, Renewables profiles, PostGIS + GeoServer). See [Installation](installation.md#2-first-start-the-setup-screen).

---

## Remote Execution

Connects TEMPO to a MEME server, so runs can be solved on another machine. See [Remote Runs](../user-guide/remote-runs.md).

---

## Model Advisor

Chooses the LLM provider, model and API key for the Model Advisor tab in Results. See [Model Advisor](../user-guide/model-advisor.md).

---

## Privacy & Data

TEMPO stores model data on this computer only. It contacts GitHub to look for updates and sends no model data there. Model Advisor and remote runs are the only features that send model data elsewhere, and only when you use them.

**Clear all data** deletes every model, export and the privacy consent record. It cannot be undone.

---

## About

Shows the TEMPO version and the installed engines, and has a **Check for updates** button.

---

## Ports

Every service has a default port. If the port is taken at startup, for example by another Docker project, TEMPO picks the next free one and tells the renderer where each service is. You never need to set a port by hand.

| Service | Default port |
|---|---|
| Go backend | 8082 |
| Calliope 0.6.8 | 5000 |
| AdOpT-NET0 | 5001 |
| Calliope 0.7 | 5002 |
| PyPSA | 5003 |
| OSeMOSYS | 5004 |
| Renewables profiles | 5005 |
| Demand estimation | 5006 |
| GeoServer | 8081 |
| PostGIS | 5432 |

---

## Technology catalogue

The Tech Library reads technologies from the public [opentech-db](https://otdb.th-deg.de) catalogue through the Go backend. To use another instance, set the environment variable `TEMPO_TECH_UPSTREAM_URL` before starting TEMPO. When the catalogue cannot be reached, TEMPO falls back to its built-in list.
