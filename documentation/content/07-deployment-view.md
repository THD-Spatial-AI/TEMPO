# Deployment View

## Desktop Installation

The application is distributed through GitHub Releases:

- Windows: an NSIS installer (`TEMPO Setup x.y.z.exe`), per user, with a choice of folder.
- Linux: an AppImage and a Debian package.

The package contains the Electron app, the built frontend, the Go backend binary, the Python sources of every service, the OSM scripts, the GeoServer compose file and, on Windows, GLPK and CBC binaries. It does not contain Python environments.

On first start the setup screen creates the environments the user selects in the user-data folder (`%APPDATA%\TEMPO` on Windows, `~/.config/TEMPO` on Linux). If no suitable Python exists, TEMPO downloads one: 3.11 for Calliope 0.6.8 and 3.12 for the other engines. The same folder holds `calliope.db` and the encrypted Model Advisor keys.

## Runtime Topology

All processes run on the user's computer:

- Electron main process and one renderer.
- Go backend, default port 8082.
- One process per installed engine: Calliope 0.6.8 (5000), AdOpT-NET0 (5001), Calliope 0.7 (5002), PyPSA (5003), OSeMOSYS (5004).
- Tool services: renewables profiles (5005), demand estimation (5006).
- Optional Docker containers: PostGIS (5432) and GeoServer (8081).

The ports are defaults. Electron moves a service to a free port when its default is taken, and passes the real addresses to the renderer.

## Updates

The updater checks the latest GitHub release at startup and every 6 hours, downloads the asset for the install type, verifies its SHA-256 digest and installs it. On Windows the installer runs silently and keeps the install folder, the user data and the Python environments. `build/installer.nsh` defines what an update keeps and what an uninstall removes; on uninstall the user is asked whether to delete their data.

## Development

- `npm run dev:electron` starts Vite on port 5173 and Electron, which starts the backend and services as in production.
- `make web` and `make backend-run` run the frontend in a browser against a native backend.
- `make install-native` creates the engine environments in the repository (`.venv-*`); `make up-engines` runs the engines in Docker instead.

## Continuous Integration

- `.github/workflows/release.yml` builds the Windows and Linux packages on a `v*` tag and publishes the release.
- `.github/workflows/docs.yml` publishes the user documentation to GitHub Pages.
- `.github/workflows/security.yml` runs a secret scan.
- `.gitlab-ci.yml` builds this architecture document as a PDF.
