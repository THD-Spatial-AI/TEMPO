# Study Metadata (Scenario Bundles)

A scenario bundle describes the study behind a model in the format of the
[Open Energy Platform](https://openenergyplatform.org/scenario-bundles/main) (OEP): who made it, who
funded it, which sectors and technologies it covers (Open Energy Ontology terms), its scenarios with
regions and years, the datasets they use and produce, and the reports that publish it.

---

## Edit

Models, then Edit, then **Describe this study**. The dialog has five tabs: Study, Classification,
Scenarios, Reports and Publish.

TEMPO fills in the title, the framework, and one scenario for the base model plus one per model
scenario. Years come from the model's run window; if the model has no run window, no years are filled.
The region comes from the model's country.

Acronyms are made unique with a suffix (`HIGH-RE`, `HIGH-RE-2`). An empty acronym becomes `S1`, `S2`, and so on.

### Vocabulary

Pick lists come from the bundled Open Energy Ontology (OEO v2.15.0) and follow the OEP's own
validation rules (the OEKG shape, pinned at commit `839c58d`): 17 sector divisions, 153 sectors, 43
technologies, 121 energy carriers, 18 scenario types and 31 study descriptors. Labels come from the
ontology; the shape decides which terms are offered, so the OEP accepts every choice.

- A study descriptor, a sector division, a sector and a technology are required for the study, and
  every scenario needs at least one scenario type. The OEP refuses the bundle otherwise, so TEMPO
  flags each as a critical issue.
- A sector division can have no sectors of its own. When the chosen divisions have none, all sectors
  are offered.
- Technologies in your model are suggested. Demand and transmission technologies are skipped, and a
  suggestion needs a specific word match.

---

## Export and import

Every model export (Calliope 0.6.8, 0.7, PyPSA, OSeMOSYS, AdOpT-NET0) contains `scenario_bundle.json`.
Engine exports are re-zipped with DEFLATE. Importing an archive that has one restores the bundle. A
broken `scenario_bundle.json` is ignored on import, with a console warning.

---

## Replicating a run

Every run records a provenance stamp: TEMPO version, engine, solver and options, scenario, time window,
and a SHA-256 hash of the exact input sent to the engine. It is in the run's result (`provenance`), in
the results export (`provenance.json`) and in `scenario_bundle.json` (`tempo.runs`). Two runs with the
same hash solved the same input. The hash covers the solve input only: it ignores the model id,
timestamps and study metadata, so a model exported and re-imported elsewhere matches.

- Failed runs, override runs and Scenario Studio variant runs are not listed as a bundle scenario's runs.
- `calliopeVersion` is null for non-Calliope engines.
- A failed stamp never blocks a run.

---

## Publish

Settings, then **Open Energy Platform**: paste your OEP API token (OEP profile, Settings, Show Token).
Then use the bundle's Publish tab. The OEP needs a title, an acronym, at least one sector and one
technology. Publishing makes the metadata public; model data and results are never sent.

- Updates are guarded by the bundle's version: if someone changed it on the OEP, Pull first.
- Two reports with the same title are refused.
- Bundle ids must be UUIDs and tokens may only contain `A-Z a-z 0-9 _ -`. Error messages never echo the token.
- **Unlink from the OEP** (shown once a bundle is linked) makes TEMPO forget the published copy, so the next publish creates a new bundle. Use it for archives received from colleagues, whose link points at their bundle. Nothing on the OEP changes.
- Links read from an archive are checked: only a valid bundle id is kept, and the page address is rebuilt from it.
- A pull keeps each scenario's link to a model scenario by OEP id first, then by acronym.

Datasets are links to data already on the OEP (a table, a dataset entry, or a databus URL). TEMPO does
not upload data.

---

## Known limits

- Datasets are links only. A link to a table that does not exist is accepted by the OEP.
- Bundles first written in the OEP web editor often do not satisfy the OEP's shape. Replacing them can
  be refused with violations TEMPO did not cause; the messages are shown as the OEP returns them.
- Regions, organisations, funders and contacts are sent by label only, so the OEP matches or creates them.
- The provenance hash covers the payload TEMPO sends. It does not cover solver binaries or the engine's
  package versions, which follow the pinned requirements of that TEMPO version.
- OEP links open in an in-app window, not the system browser. This applies to the whole app.
- Pulling into a model with no OEP ids can show a scenario twice when the acronyms differ.
- Organisations, contacts, authors and regions created by a publish are shared OEP nodes: deleting the bundle
  on the OEP leaves them in place.
