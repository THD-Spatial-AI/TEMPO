# Risks & Technical Debt

## Risk 1: Engine Dependency Drift

**Description**: The engines and their dependencies change upstream. Unpinned installs have already broken TEMPO: pandas 3 made PyPSA 0.35 build a wrong objective, and tsam 4 broke AdOpT-NET0 imports.

**Likelihood**: High.

**Impact**: High. A run may fail, or worse, solve a different problem.

**Mitigation**: Every environment installs a tested, pinned stack and is corrected at service start. Changes to pins must pass the release gate.

## Risk 2: Calliope 0.7 Is a Pre-Release

**Description**: TEMPO uses Calliope 0.7.0.dev7. The 0.7.0 release changed parts of the schema (for example the data table keys).

**Likelihood**: Certain over time.

**Impact**: Medium. Import accepts both schemas, but the runner and exporter target dev7.

**Mitigation**: Keep 0.7 labelled experimental. Move to the 0.7 release only with a full pass of the release gate.

## Risk 3: Public Data Services

**Description**: Study areas, weather and the technology catalogue rely on public services (Nominatim, Overpass, Open-Meteo, opentech-db) that can be slow, rate-limited or unavailable.

**Likelihood**: Medium.

**Impact**: Medium. The affected feature stops working; existing models are unaffected.

**Mitigation**: Several Overpass mirrors, backend caching, a built-in technology list as fallback, and the optional local PostGIS/GeoServer pipeline.

## Risk 4: Unauthenticated Local Backend

**Description**: The Go backend has no authentication and binds to all network interfaces.

**Likelihood**: Low on personal machines, higher on shared networks.

**Impact**: Medium. Another machine on the network could read or change models.

**Mitigation**: Close the port in the firewall. Binding the backend to the loopback interface would remove the risk.

## Technical Debt 1: Calliope YAML Built in Two Places

The renderer builds Calliope 0.6.8 YAML for export, and the Python runner builds it for runs. The two can drift. The 0.7 path already shares one rename table; the 0.6.8 export could be moved to the service the same way the other engines' exports were.

## Technical Debt 2: Unused Legacy Code

The backend run routes (`/api/models/:id/run`, `/api/jobs/*`), the legacy region selector and GIS download panel in the renderer, and the old Parameters, Overrides and Scenarios screens are no longer reachable from the interface. They should be removed or brought back deliberately.

## Technical Debt 3: No Go Test Suite

JavaScript and Python have unit tests and the engines have cross-engine verification, but the Go backend has none. Storage and the model round trip are the first candidates.

## Technical Debt 4: Large Components

`Creation.jsx` is about 2,800 lines and holds the map editor, the Study Area wizard and the save flow. Large views like this are hard to review and test and should be split along their sub-features.
