# superset-spc

superset-spc adds statistical process control (SPC) charts to [Apache Superset](https://superset.apache.org/) 7.0.
The calculations use [spc-core](https://github.com/DangerousWhenWet/spc).

> Status: alpha. Requires Superset 7.0. Tested on Superset 7.0.0rc3.

The [user guide](docs/user-guide.md) tells how to select a chart, read the signals, lock the limits, record special
causes, and use a table with one row for each measured value.

## Charts

| Chart | Data                                                   | Plots                                     |
|-------|--------------------------------------------------------|-------------------------------------------|
| XmR   | One measurement in each row                            | Individual values and moving ranges       |
| X̄-R   | Measurements in subgroups                              | Subgroup averages and ranges              |
| X̄-S   | Measurements in subgroups of approximately 10 or more  | Subgroup averages and standard deviations |
| p     | Nonconforming and inspected counts for each subgroup   | Proportion nonconforming                  |

The SPC Overview chart reviews many measurements in one table. Refer to [SPC Overview](#spc-overview).

A subgroup is a set of rows with the same value in a column, for example a lot number or a sample number. A subgroup
can also be a time period, for example one hour or one day. On the subgroup charts, the control limits of each
subgroup change with the size of the subgroup.

All charts can do these tasks:

- Calculate the control limits from all points, the first N points, an x-axis range, or a flag column.
- Use known values instead of calculated values: the center line and sigma, or the proportion p on the p chart.
  On the XmR, X̄-R and X̄-S charts, the center line and sigma can also come from columns, for example from a table
  of locked limits for each measurement.
- Exclude points that have a known special cause from the limit calculation.
- Find signals with Western Electric rules 1 to 4.
- Show more columns in the tooltip of each point, for example serial numbers or an operator, to identify the parts
  behind a signal. On the subgroup charts, the tooltip lists the different values in the subgroup (the first 10), and
  you can also add metrics, for example the first time of the subgroup.
- Show the dataset rows of a point: on a dashboard, right-click the point, then select "Drill to detail by". For a
  subgroup chart, these are all rows of the subgroup. Users need the Superset permission for drill to detail.
- Show the numbers of the broken rules next to the flagged points, for example "1,3".
- Show a line above the chart with the limits, for example
  `X̄ 74.0012 [73.9885, 74.0139]   R 0.022 [0, 0.0466]   σ̂ 0.0095   limits from sample 1–25 (25 subgroups)`: the
  center line and the limits of each panel, the process sigma (σ̂) that the limits use, and the points that the limits
  come from. To lock the limits, copy the center line and σ̂ into "Known center" and "Known sigma". If the subgroup
  sizes are different, the line gives the limits of the most frequent size ("at n = 5").
- Mark process changes, for example product revisions: a phase column (for example a SQL CASE) gives the state of
  the process for each row, and the chart draws a labelled line where it changes. Optionally, each phase gets its
  own limits, so new limits do not change the past.
- Show events and intervals (tool changes, maintenance) from Superset annotation layers: a native layer, or a Table
  chart of events.
- Draw the spec limits and a target, as typed values or from columns. A column gives each point the spec of its time,
  so a spec change does not change the past. With a spec limit, the XmR, X̄-R and X̄-S charts show Cp, Cpk, Pp and
  Ppk in the line above the chart, and a warning if the points of the limits have signals.
- Set the axis titles, a number format and a unit. The Y-axis title can come from a column, for example `measurement`
  in a table with one row per measured value: with a filter on one measurement, the title is that measurement. If the
  chart shows more than one value of the column, it shows a warning, because limits from different measurements
  together are wrong.
- Set a fixed Y-axis range, so that charts of the same measurement use the same scale. The range grows when a point or
  a limit is outside it, so that no point is hidden.

## SPC Overview

The SPC Overview chart makes an XmR chart for each value of a series column, and shows one table row for each. Use
it for a dataset with one row for each measured value, for example these columns: `measurement`, `measured_at`,
`value`, and optionally `lsl` and `usl`.

Each row shows:

- The status: "Signal" and the broken rules, if one of the latest N points has a signal (default: 25 points). "In
  control" if not. "No limits" if the series has too few points for limits.
- The number of points with a signal among the latest N points.
- The latest value and its x value, the center line, and the control limits.
- Cpk, if you set an LSL column, a USL column, or both. Cpk uses the latest spec limits of the series and the sigma
  of its XmR chart. With only one spec limit, Cpk uses that side.
- A small chart of the latest points, with the limits and the points that have a signal.

The rows with signals come first. On a dashboard, click a row to filter the other charts to that series. For
example, add an XmR chart of the same dataset with the Y-axis title from the series column: a click on a row then
shows that measurement in detail. Before the click, the XmR chart shows all measurements together, with a warning,
or with an error if the limits come from the first N points or a flag column that the latest rows do not contain.
Right-click a row for "Drill to detail".

The limits of each series come from the same options as on the XmR chart: all points, the first N points, an x-axis
range, or a flag column. Known values can come from columns, for example from a table of locked limits for each
measurement. The CSV download of the chart has one row for each series.

The row limit applies to all series together (default: 50,000 rows). If it leaves out rows, the chart shows a note.

## Components

| Directory   | Contents |
|-------------|----------|
| `backend/`  | The `superset-spc` Python package. It contains the Superset post-processing operations `spc_xmr`, `spc_xbar_r`, `spc_xbar_s`, `spc_p` and `spc_overview`. These operations calculate the control limits and find the signals. Superset 7.0 runs them through the setting `EXTRA_PANDAS_POSTPROCESSING_OPS`. |
| `frontend/` | The chart plugin `@superset-ui/plugin-chart-spc`. It makes the query for each chart and draws the result. It does no calculations. Superset cannot load chart plugins at runtime, so you must compile the plugin into the Superset frontend. |
| `deploy/`   | A Docker image build and an example deployment. |
| `dev/`      | A local development environment. Refer to [dev/README.md](dev/README.md). |

## Install

You can install superset-spc in two ways:

- Method A: Build a Docker image that contains Superset and superset-spc.
- Method B: Add superset-spc to your own Superset build.

Both methods need this configuration in `superset_config.py`:

```python
from superset_spc import OPERATIONS as SPC_OPERATIONS

EXTRA_PANDAS_POSTPROCESSING_OPS = [*SPC_OPERATIONS]
```

Without this configuration, Superset rejects the data requests of the SPC charts. The error message says that the
`operation` "Must be one of" the built-in operations.

### Method A: Docker image

The script `deploy/build.sh` starts from the official `apache/superset` image. It does these steps:

1. It installs superset-spc and spc-core from PyPI into the Python environment of Superset.
2. It builds the Superset frontend from the source of the same Superset release, with the chart plugin added.
3. It replaces the frontend in the image with this build.

Build from a release tag. Then the frontend plugin and the backend package have the same version:

```bash
git checkout v0.5.0
deploy/build.sh                      # Makes the image superset-spc:7.0.0rc3-0.5.0.
```

To build on a different Superset release, set `SUPERSET_VERSION`. The frontend build can use up to 8 GB of memory.
The first build takes a long time.

On main, the version is a development version, for example 0.1.1.dev0. PyPI does not have development versions, so
the script installs the backend from the repository. The comments at the top of [deploy/build.sh](deploy/build.sh)
describe all options.

[deploy/superset_config.py](deploy/superset_config.py) is a minimal configuration.
[deploy/compose.yml](deploy/compose.yml) runs the image with a Postgres database:

```bash
export SUPERSET_SECRET_KEY=$(openssl rand -base64 42) ADMIN_PASSWORD=...   # Keep the secret key.
docker compose -f deploy/compose.yml up -d                                 # Open http://localhost:8088. User: admin.
```

### Method B: Your own Superset build

1. Install the backend into the Python environment of Superset: `pip install superset-spc`. This command also
   installs spc-core.
2. Add the configuration above to `superset_config.py`.
3. Copy `frontend/` to `superset-frontend/plugins/plugin-chart-spc` in your Superset source.
4. Register the plugin: `python3 deploy/register_plugins.py <path to superset-frontend>`.
5. Update the lockfile: `npm install --package-lock-only`.
6. Build the frontend: `npm ci && npm run build`.

[deploy/Dockerfile](deploy/Dockerfile) does the same steps.

## MCP tools

Superset's MCP service lets an AI assistant work with Superset. Its tool `generate_chart` cannot make SPC charts: a
chart that it saves has no query context, so the SPC operations do not run. superset-spc adds three tools to the MCP
service:

| Tool                   | Action |
|------------------------|--------|
| `create_spc_chart`     | Makes an XmR, X̄-R, X̄-S, p or SPC Overview chart on a dataset. |
| `update_spc_chart`     | Changes the controls or the title of an SPC chart, for example the baseline, the known values or the filters. Only the controls in the request change. |
| `get_spc_chart_schema` | Returns the controls of one chart type: names, types, defaults and descriptions. |

The tools save a chart in the same way as Explore: the form data, and the query context made from it. Before they
save, they check the controls and the dataset columns, and they run the query. They do not save a chart whose query
fails. The response contains the chart ID, the Explore URL and a summary of the chart: the number of points, the
latest control limits and the points with signals. The user needs the same permissions as for the tools
`generate_chart` and `update_chart`: write access to charts, access to the dataset, and, for a change, editor access
to the chart.

The tools are a Superset extension. To load it, add this to `superset_config.py`:

```python
from superset_spc.mcp import EXTENSION_DIR as SPC_EXTENSION

FEATURE_FLAGS = {'ENABLE_EXTENSIONS': True}  # if you set FEATURE_FLAGS already, add the flag there
LOCAL_EXTENSIONS = [SPC_EXTENSION]
```

The extension is in the `superset-spc` package, so it has the same version as the operations. The MCP service
(`superset mcp run`) must have this configuration too. The service needs `fastmcp`: the `apache/superset` image
contains it, and for a pip installation use `pip install "apache-superset[fastmcp]"`. Without `fastmcp`, the
extension loads but adds no tools.

The tool names start with `extensions.superset-spc.charts.`. By default, the MCP service shows an assistant only the
tools `search_tools` and `call_tool`. A search for "SPC chart" or "control chart" finds the SPC tools.

To get the data of an SPC chart with the tool `get_chart_data`, do not set `limit`. The limit replaces the row limit of
the chart, so the operations then calculate the control limits from fewer points.

## Databases

The X̄-S chart needs the standard deviation of each subgroup. The database calculates it with `STDDEV_SAMP`. For a
dataset column, Superset 7.0 supports `STDDEV_SAMP` on PostgreSQL, MySQL, DuckDB, Redshift and SingleStore. For other
databases, use a custom SQL column as the value. Superset then sends `STDDEV_SAMP(<expression>)` to the database
without changes.

The X̄-R chart uses only `COUNT`, `AVG`, `MIN` and `MAX`, which all databases support. The p chart uses the two
metrics that you select.

On the subgroup charts, the tooltip columns use `STRING_AGG`, in the PostgreSQL form. Thus they work only on PostgreSQL
and databases that accept the same SQL. A calculated column of the dataset cannot be a tooltip column on these charts;
use a custom SQL column with the same expression.

The Y-axis title from a column uses `MIN` and `MAX` of the column on the subgroup charts. Use a text column: PostgreSQL
has no `MIN` for a boolean column.

## Releases

The backend is on PyPI as [superset-spc](https://pypi.org/project/superset-spc/). The frontend plugin is not on PyPI
or npm, because you compile it into Superset from source.

- [CHANGELOG.md](CHANGELOG.md) lists the changes in each release.
- [RELEASING.md](RELEASING.md) gives the release procedure.
- [ROADMAP.md](ROADMAP.md) lists possible next steps.

## License

Apache-2.0. Refer to [LICENSE](LICENSE).
