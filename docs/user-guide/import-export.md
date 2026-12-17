# Import & Export

TEMPO reads and writes the native formats of all five engines, so a model can move between TEMPO and other tools.

---

## Importing a model

Open **Models** and click **Import** on the **Calliope** card. Choose one of three ways in:

| Option | Use it for |
|---|---|
| **YAML Archive** | A Calliope 0.6.8 or 0.7 model: a ZIP, a folder, or loose YAML and CSV files |
| **CSV Wizard** | Building a model from spreadsheets of locations, links and time series |
| **Framework Archive (auto-detect)** | A PyPSA, OSeMOSYS or AdOpT-NET0 archive |

### Calliope YAML

The importer follows `import:` statements, reads locations, links, technologies, time series, scenarios and overrides, and records whether the model is Calliope 0.6 or 0.7. If a ZIP holds several models, it asks which one to import. Missing time series files are listed as warnings. Both the 0.7 development schema (`parameters`/`data`) and the 0.7.0 release schema (`inputs`/`table`) are accepted.

Importing a Calliope model also sets the model unit (the example models are in kW).

### CSV Wizard

Four steps: **Model Info**, **Required Files**, **Optional Files**, **Review**. The required files are the locations and links; optional files add demand, solar, wind and other profiles, technologies and scenarios. The review step shows how many locations, links and demand rows will be created.

### Framework archives

TEMPO detects the format from the files in the ZIP:

| Format | Recognised by |
|---|---|
| PyPSA | `model.nc` or `buses.csv` |
| OSeMOSYS (otoole) | `SpecifiedAnnualDemand.csv`, `TECHNOLOGY.csv` and `REGION.csv`, or a TEMPO `tempo_model.json` |
| AdOpT-NET0 | `Topology.json` and `ConfigModel.json` |
| Calliope | `model.yaml` (handed to the YAML importer) |

The translation runs in the engine's Python service, so the matching engine must be installed. A ZIP with several top-level folders (for example `base/`, `scenario_a/`) becomes one model per folder. A translation report lists anything that was approximated or dropped.

---

## Exporting a model

Open **Export** and keep the toggle on **Model**. Pick a format; the panel shows the structure of the ZIP it will write.

### Calliope 0.6.8

```
model/
  model.yaml                  root file, imports the rest
  model_config/
    locations/locations.yaml
    links/transmission_links.yaml
    techs/techs_*.yaml        supply, demand, storage, conversion, transmission
  scenarios/
    overrides.yaml
    scenarios.yaml
  timeseries_data/            the model's CSV files
```

Run it with `calliope run model.yaml`.

### Calliope 0.7 (experimental)

```
model/
  model.yaml                  config, techs, nodes and data_tables
  *.csv                       time series
```

0.6 parameter names are translated with `python/calliope07_mapping.json`.

### PyPSA

```
model/
  base/
    model.nc                  pypsa.Network as netCDF
    csv/                      buses, generators, lines, ...
  <scenario>/                 one folder per scenario
  report.txt
```

Load it with `pypsa.Network("base/model.nc")`.

### OSeMOSYS (otoole)

```
base/
  *.csv                       otoole CSV dataset
  osemosys.txt                model file, with TEMPO's storage extension
  osemosys.dat                GLPK data file
  tempo_model.json            lets TEMPO import the model back without loss
  README.txt
  results/
<scenario>/
report.txt
```

This is the same dataset the OSeMOSYS runner solves. Solve it with `glpsol -m osemosys.txt -d osemosys.dat`, or work with the CSVs in `otoole`. The storage extension is described in `python/osemosys/README.md`.

### AdOpT-NET0

```
model/
  base/
    Topology.json
    ConfigModel.json
    NodeLocations.csv
    period1/
      network_data/
      node_data/              one folder per location
  report.txt
```

The PyPSA, OSeMOSYS and AdOpT-NET0 exports need the matching engine installed, because the translation runs in its service.

### Scenarios in exports

Calliope exports keep scenarios and overrides as YAML; Calliope applies them itself. The other formats get one dataset per scenario next to `base/`, with the scenario already applied.

---

## Exporting results

Switch the toggle on **Export** to **Results**. See [Comparing & Exporting](comparing-exporting.md#exporting-results).

---

## Exporting model JSON

In **Models**, select one or more models and use the export button in the selection bar to save each as TEMPO's own JSON.
