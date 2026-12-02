# Constraints

These constraints were fixed from outside the architecture and shaped it.

## Technical Constraints

- **Platforms.** The application is distributed for Windows 10/11 (x64) as an NSIS installer and for 64-bit Linux as an AppImage and a Debian package.
- **Calliope 0.6.8 is the reference engine.** It needs Python 3.9 to 3.11 with numpy 1.23.5, pandas 1.5.3 and scipy 1.10.1. These pins cannot coexist with the other engines' dependencies.
- **Incompatible engine stacks.** Calliope 0.7 (0.7.0.dev7, pyomo 6.8.2 exactly), PyPSA 0.35, OSeMOSYS (otoole and GLPK) and AdOpT-NET0 each need their own dependency set. Each therefore runs in its own Python virtual environment and its own process.
- **No administrator rights.** Installation and updates must work per user. Python environments live in the user-data folder.
- **Local persistence without a server.** Models and run history are stored in a single SQLite file.
- **Public data services.** Study areas depend on Nominatim and the public Overpass API, weather on Open-Meteo, and the technology catalogue on opentech-db. Their availability and rate limits are outside the project's control.

## Organizational Constraints

- The project is developed by the BigGeoData and Spatial AI group at DIT.
- Source code and releases are on GitHub (`THD-Spatial-AI/TEMPO`). The architecture PDF is built on the institute's GitLab.
- The engines are third-party open-source projects. Compatibility with their releases must be checked by the project, using the release gate.
