# Building the Desktop App

TEMPO is packaged with `electron-builder`: an NSIS installer for Windows, and an AppImage and a `.deb` for Linux. The configuration is the `build` block in `package.json`.

---

## Building locally

```powershell
npm run dist            # Windows installer
npm run dist:linux      # AppImage and .deb (run on Linux, or use dist:linux:wsl from Windows)
npm run dist:all        # both, from a machine that can build both
npm run dist:dir        # unpacked Windows app only, for a quick check
```

`npm run dist` first runs `predist`, which builds the frontend into `dist/` and the Go backend into `backend-go/backend.exe`. The Linux build also cross-compiles `backend-go/backend-linux`.

Everything is written to `release/`:

| Platform | File |
|---|---|
| Windows | `release/TEMPO Setup x.y.z.exe` |
| Linux | `release/TEMPO-x.y.z.AppImage`, `release/tempo_x.y.z_amd64.deb` |
| Unpacked Windows app | `release/win-unpacked/` |

---

## What goes into the package

ASAR is off (`"asar": false`), so the app files stay readable on disk.

| Source | Packaged as |
|---|---|
| `dist/` (minus `dist/data`, `dist/templates`), `electron/` | The app itself |
| `python/` | `app.asar.unpacked/python`: every engine and tool service |
| `osm_processing/`, `docker-compose.geoserver.yml` | OSM scripts and the GeoServer stack |
| `backend-go/backend.exe` or `backend-linux` | The Go backend |
| `solvers/windows/` | Solver binaries (GLPK, CBC), Windows only |

Python environments are not packaged. The setup screen creates them in the user-data folder on first start.

The Windows installer is a guided install (not one-click), lets the user change the folder, creates desktop and Start-menu shortcuts, and runs `build/installer.nsh`. That script decides what an update keeps and what an uninstall deletes. It is version-controlled because the 4.2.2 installer was built from an untracked copy that most likely emptied users' model stores on update.

---

## Releasing

Pushing a tag that starts with `v` runs `.github/workflows/release.yml`. It builds on Windows and Linux runners and publishes the installers to a GitHub release. It can also be started by hand (`workflow_dispatch`).

Installed copies check the latest release at startup and every 6 hours (`electron/updater.cjs`). For an update to reach them:

1. **Version.** `package.json` `version` must be higher than the installed one. Bump it for a new release; don't bump it again for fixes to a release that hasn't shipped yet.
2. **Tag or title** contains the version as `x.y.z`, e.g. `Release_V4.2.4` or `TEMPO V4.2.4`.
3. **Full release.** Not a draft or pre-release. Only the release marked *Latest* is offered.
4. **Assets keep their default names:**

    | Platform | Asset | How it is applied |
    |---|---|---|
    | Windows | `TEMPO Setup x.y.z.exe` | Installer runs silently, keeps the install folder and data, restarts TEMPO |
    | Linux AppImage | `TEMPO-x.y.z.AppImage` | File is replaced, TEMPO restarts |
    | Linux Debian | `tempo_x.y.z_amd64.deb` | Installed with `pkexec dpkg -i`, TEMPO restarts |

5. **Release notes** use `## Added` / `## Fixed` style headings with bullets. The first bullets appear in the update dialog, and **What's new** in the app shows the full notes.

The updater checks every download against the SHA-256 digest GitHub stores for the asset.

Before a release that touches an engine runner or translator, run the release gate and put the week objectives in the release notes. See [Development Setup](setup.md#checking-the-engines).

### Testing the updater

Run a dev build that pretends to be older. The real latest release is downloaded and verified, but not installed; its folder opens instead.

```bash
TEMPO_UPDATE_TEST_VERSION=3.0.0 make dev
```

The variable is ignored in packaged builds.

!!! note "Code signing"
    The Windows installer is not signed, so SmartScreen may warn when it runs. Signing the NSIS installer removes the warning.

---

## Other pipelines

| Workflow | Does |
|---|---|
| `.github/workflows/docs.yml` | Builds this MkDocs site and deploys it to GitHub Pages on pushes to `main` |
| `.github/workflows/landing.yml` | Deploys the landing page |
| `.github/workflows/security.yml` | Secret scan (Gitleaks) |
| `.gitlab-ci.yml` | Builds the arc42 PDF in `documentation/` on the institute's GitLab |
