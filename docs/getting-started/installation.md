# Installation

TEMPO runs on Windows 10/11 (x64) and on 64-bit Linux. You don't need to install Python, Calliope or a solver yourself: the setup screen does it on first start.

To run TEMPO from source instead, see [Development Setup](../development/setup.md).

---

## 1. Download

Get the installer for your system from the [latest release](https://github.com/THD-Spatial-AI/TEMPO/releases/latest):

| System | File |
|---|---|
| Windows | `TEMPO Setup x.y.z.exe` |
| Linux (any distribution) | `TEMPO-x.y.z.AppImage` |
| Debian / Ubuntu | `tempo_x.y.z_amd64.deb` |

On Windows, run the installer. You can choose the install folder. The installer is not code-signed, so Windows SmartScreen may ask you to confirm.

On Linux, make the AppImage executable (`chmod +x TEMPO-*.AppImage`) and run it, or install the `.deb` with `sudo apt install ./tempo_*.deb`.

---

## 2. First start: the setup screen

TEMPO checks which services are installed. If something is missing, the **Set up TEMPO** screen lists the components you can install:

| Group | Component | Notes |
|---|---|---|
| Required | TEMPO backend, Calliope 0.6.8, HiGHS | Always installed |
| Engines | Calliope 0.7, PyPSA, OSeMOSYS, AdOpT-NET0 | Optional. OSeMOSYS also installs GLPK |
| Solvers | CBC, GLPK | Optional |
| Tools | OSM region tools, Demand estimation, Renewables profiles | OSM region tools is ticked by default |
| Services | PostGIS + GeoServer | Optional, needs Docker |

Each row shows its download size. Pick what you need and start the install. You need an internet connection. If no suitable Python is on the system, TEMPO downloads one (Python 3.11 for Calliope 0.6.8, Python 3.12 for the other engines). No administrator rights are needed.

**Skip for now** opens the app without installing; you can install components later. If Docker is running, **Use Docker** starts the engines from containers instead.

When the install finishes, the screen says **All services running** and TEMPO opens.

---

## 3. Adding or removing components later

Open **Settings → Optimization Engines**. The **Components** list installs and removes engines, solvers and tools. Removing an engine stops its service and deletes its Python environment. Each engine panel also has a repair button for a damaged service layer.

---

## Where TEMPO keeps its data

Everything lives in the user-data folder:

| System | Folder |
|---|---|
| Windows | `%APPDATA%\TEMPO` |
| Linux | `~/.config/TEMPO` |

| Item | Location in that folder |
|---|---|
| Models and run history | `calliope.db` (SQLite) |
| Engine environments | `calliope-venv`, `calliope07-venv`, `pypsa-venv`, `osemosys-venv`, `adoptnet0-venv`, `osm-venv`, `demand-venv`, `renewables-venv` |
| Model Advisor API keys | `ai-keys.json` (encrypted) |

Updating TEMPO, from inside the app or with a new installer, keeps this folder.

---

## Updates

TEMPO checks GitHub for a new release at startup and every 6 hours. When one is available it downloads the installer for your install type, checks its SHA-256 digest and installs it. You can skip a version, turn automatic checks off in **Settings → General**, or check by hand in **Settings → About**.

---

## Uninstalling

On Windows, use **Settings → Apps** and remove **TEMPO**. The uninstaller asks whether to delete your TEMPO data as well. The default is **No**, which keeps your models, results and Python environments for a later reinstall.

On Linux, delete the AppImage or run `sudo apt remove tempo`. The user-data folder stays; delete `~/.config/TEMPO` by hand for a clean removal.

A fresh install over an old one (not an in-app update) shows the setup screen again and rebuilds the Calliope 0.6.8 environment.
