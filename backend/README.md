# superset-spc

superset-spc adds statistical process control (SPC) charts to [Apache Superset](https://superset.apache.org/) 7.0:
XmR, X̄-R, X̄-S and p charts. The charts show control limits and the signals of the Western Electric rules. The
calculations use [spc-core](https://pypi.org/project/spc-core/).

This package is the backend. It contains Superset post-processing operations. These operations calculate the control
limits and find the signals from the query result of a chart. The charts are a frontend plugin. Superset cannot load
chart plugins at runtime, so you must compile the plugin into the Superset frontend. The
[superset-spc repository](https://github.com/DangerousWhenWet/superset-spc) contains the backend, the frontend plugin,
and a Docker image build that includes both.

> Status: alpha. Requires Superset 7.0. Tested on Superset 7.0.0rc3.

## Install

1. Install the package into the Python environment of Superset:

   ```bash
   pip install superset-spc
   ```

2. Register the operations in `superset_config.py`:

   ```python
   from superset_spc import OPERATIONS as SPC_OPERATIONS

   EXTRA_PANDAS_POSTPROCESSING_OPS = [*SPC_OPERATIONS]
   ```

3. Add the chart plugin to the Superset frontend build. Refer to
   [Install](https://github.com/DangerousWhenWet/superset-spc#install) in the repository.

## Operations

| Operation      | Chart        | Rows in the query result                                                      |
|----------------|--------------|-------------------------------------------------------------------------------|
| `spc_xmr`      | XmR          | One row for each individual value                                             |
| `spc_xbar_r`   | X̄-R          | One row for each subgroup: `COUNT`, `AVG`, `MIN` and `MAX` of the measurement |
| `spc_xbar_s`   | X̄-S          | One row for each subgroup: `COUNT`, `AVG` and `STDDEV_SAMP` of the measurement |
| `spc_p`        | p            | One row for each subgroup: the nonconforming and inspected counts             |
| `spc_overview` | SPC Overview | One row for each individual value of all series                               |

All operations can do these tasks:

- Calculate the control limits from all points, the first N points, an x-axis range, or a flag column.
- Use known values instead of calculated values.
- Exclude points that have a known special cause from the limit calculation.
- Calculate separate limits for each series, when `groupby` columns split the data into series.
- Copy a phase column (the state of the process, for example the product revision) to the result (`phase`), and
  optionally calculate the limits for each phase (`stages`, spc-core `by_stage`).
- Add the spec limits and target of each row (`spec`: typed values or columns), and on the XmR, X̄-R and X̄-S charts
  Cp, Cpk, Pp and Ppk with the spec limits of the latest row. spc-core calculates them (`spc_core.capability`).

`spc_overview` makes an XmR chart for each value of its `series` column, and returns one row for each series: the
status, the signals among the latest points, the latest value, the limits, Cpk, and the latest points for a small
chart.

The docstrings of the functions describe all options.

## Charts made without a browser

Explore saves a query context with each chart. Superset's MCP `get_chart_data`, and other tools that run a chart
without a browser, need it: without one, Superset builds a query from the form data that does not use the SPC
operations. To make a chart with a script, build the query context from its form data:

```python
import json
from superset_spc.query_context import build

form_data = {'viz_type': 'spc_xmr', 'x_column': 'measured_at', 'value_column': 'value', 'row_limit': 500}
query_context = build(form_data, dataset_id=12)
# store json.dumps(form_data) as the chart's params and json.dumps(query_context) as its query_context
```

`build` gives the same query context as the chart plugin in Explore, for all five charts.

## MCP tools

`superset_spc.mcp` contains MCP tools that create and change SPC charts: `create_spc_chart`, `update_spc_chart` and
`get_spc_chart_schema`. Superset loads them as an extension. Add this to `superset_config.py`:

```python
from superset_spc.mcp import EXTENSION_DIR as SPC_EXTENSION

FEATURE_FLAGS = {'ENABLE_EXTENSIONS': True}
LOCAL_EXTENSIONS = [SPC_EXTENSION]
```

Refer to [MCP tools](https://github.com/DangerousWhenWet/superset-spc#mcp-tools) in the repository.

## License

Apache-2.0. Refer to [LICENSE](https://github.com/DangerousWhenWet/superset-spc/blob/main/LICENSE).
