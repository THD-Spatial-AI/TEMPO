# Time Series

Time series are CSV files with hourly (or coarser) data: demand profiles, solar and wind capacity factors, inflows, prices. They are stored inside the model.

You can upload your own, or let TEMPO generate them:

- substation demand: [Substation Demand](demand-profiles.md)
- PV, wind and availability profiles: [Resource Profiles](tech-profiles.md)

---

## File format

- A header row with column names.
- A timestamp in the first column, ISO format (`2024-01-01 00:00` or `2024-01-01T00:00:00`).
- One numeric column per series, for example one per location.

```
datetime,city,wind_farm
2024-01-01 00:00,-4210,-1200
2024-01-01 01:00,-3980,-1150
```

Values by kind:

| Kind | Values |
|---|---|
| Demand | Power per time step in the model unit. Calliope 0.6 stores demand as **negative** numbers; the chart shows them as positive |
| Resource / capacity factor | A fraction from 0 to 1 per time step |

A file whose first column is not a date is imported as a **data table** (Calliope 0.7 `data_tables`) instead of a time series.

The series must cover the model's time window, up to the end of its last day. The model check warns when one doesn't. Gaps or `NaN` values inside the window make the engines fail, so clean the file first.

---

## Uploading

Open **TimeSeries** in the sidebar. Drop a CSV on the page, or click the upload button and pick a file. The file is parsed in the app and saved with the model.

---

## Looking at a series

Select a file in the list to chart it. The side panel lets you:

- tick the columns to show,
- narrow the date **Range**,
- change the display **Resolution** (hourly, daily or weekly); this only affects the chart.

The data-table view shows the raw values. Each file can be downloaded or deleted from the list.

---

## Using a series in the model

A technology's resource or a demand reads a column with Calliope's file syntax:

```
resource: file=solar_cf.csv:city
```

In the location editor, a constraint that accepts a series has an upload field next to its value. The demand card on a location lets you switch its source with **Replace…** (see [Locations](locations.md#demand-card)).

All engines read the same series. Saved models keep the CSV text, so a series stays usable after the model is closed and reopened.
