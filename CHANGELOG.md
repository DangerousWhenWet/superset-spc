# Changelog

All notable changes to superset-spc: the `superset-spc` Python package on PyPI (backend/) and the chart plugin
(frontend/), which are versioned together. While the version is 0.x, a minor release (0.2, 0.3, ...) may change
options or chart settings.

## 0.5.0 (2026-12-17)

- MCP tools (#50): `create_spc_chart`, `update_spc_chart` and `get_spc_chart_schema` for Superset's MCP service,
  as a Superset extension in the package (`superset_spc.mcp.EXTENSION_DIR` in `LOCAL_EXTENSIONS`). The tools check the
  controls (pydantic models of the control panels) and the dataset columns, run the query, and save the chart with its
  query context, as Explore does. They answer with the chart ID, the Explore URL and the latest limits and signals.
  The dev environment has an MCP server (`--profile mcp`) and end-to-end tests through it.
- dev/check_dist.sh stops when there is no wheel and sdist to test (Docker created the missing directory as root).
- Query context from form data in Python (#49): `superset_spc.query_context.build(form_data, dataset_id)` gives the
  query context that Explore saves with an SPC chart, so that a chart made by a script or a tool can run without a
  browser (MCP `get_chart_data` fails with MissingQueryContext without one). Shared fixtures keep the port and the
  plugin's buildQuery the same: jest and pytest check both against them.
- dev/check_frontend.sh runs the checks in a one-off container when the frontend container is stopped, without the
  memory of webpack's dev server.
- Known values from columns (#47): on the XmR, X̄-R and X̄-S charts, "Known values" chooses "Typed" (as before) or
  "From columns": "Known center column" and "Known sigma column", for example from a table of locked limits. The
  chart uses the latest value of each column (with limits for each phase, of each phase); where a column is empty,
  that value is calculated. A chart whose measurement a dashboard filter selects thus gets the locked limits of that
  measurement, also when the filter removes its baseline points. The subgroup charts take the largest value of each
  subgroup. Backend options `center_column` and `sigma_column` on `spc_xmr`, `spc_xbar_r` and `spc_xbar_s`; a typed
  value and a column for the same value are rejected. With a column, the result has `spc_known_center` /
  `spc_known_sigma`: whether the limits of each point use a value of the column.

## 0.4.0 (2026-12-09)

This release also contains the work of the 0.2.0 and 0.3.0 milestones; they were not released separately.

- Events from annotation layers (#25): the XmR, X̄-R, X̄-S and p charts accept event and interval layers ("Annotations
  and Layers"), from native layers or Table charts. An event is a line before the first point at or after its time;
  an interval shades its points. Works with a time x-axis, and with a number or text x-axis from a Table chart
  source. The tooltip shows the events of the point.
- Limits for each phase (#24): "Calculate limits for each phase" below the phase column. Each phase gets its own limits
  from its own points; the limit options apply in each phase (first N of each phase); the rules restart at each phase.
  The limits summary and the capability are those of the last phase. Backend option `stages` (spc-core `by_stage`).
- Phases (#23): "Phase column" in the Limits section (XmR, X̄-R, X̄-S, p). The chart draws a line between the points
  where the value changes, with the new value above the plot, and the tooltip shows the phase. A subgroup gets the
  largest value of its rows. Backend option `phase` (the column is copied to the result).
- Spec limits and target from columns (#22): the Specification section (XmR, X̄-R, X̄-S, p) has LSL, USL and target,
  typed or from columns. A column gives each point the spec of its time; the lines step where the spec changed. The
  tooltip shows the spec of the point. The spec limits are no longer in the Display section, and the query reads them.
- Capability: with a spec limit, the limits summary of the XmR, X̄-R and X̄-S charts shows Cp, Cpk, Pp and Ppk (from
  the latest point's spec limits), and a warning if the points of the limits have signals. Backend option `spec`,
  output columns `spc_lsl`, `spc_usl`, `spc_target`, `spc_cp`, `spc_cpk`, `spc_pp`, `spc_ppk`,
  `spc_capability_signals`. Needs spc-core 0.1.1 (`spc_core.capability`); the SPC Overview's Cpk uses it too.
- End labels of lines close together (for example the center line and the target) no longer overlap.
- Scheduled reports: checked with a Superset report worker (chart and dashboard images, CSV). The SPC Overview chart
  no longer covers its title in a dashboard report. User guide section "Send the charts by email". The dev
  environment has an optional `reports` profile with a worker, a scheduler and a mail sink (`dev/README.md`).
- User guide (`docs/user-guide.md`): the chart types, the rules with an example of each, locking the limits, special
  causes, tables with one row for each measured value, capability, and the list of signals from the CSV download.
- SPC Overview chart: an XmR chart for each value of a series column (for example each measurement), as one table
  row each, with the status, the signals among the latest points, the latest value, the limits, Cpk and a small chart.
  Rows with signals come first. Click a row to cross-filter the dashboard. Backend operation `spc_overview`.
- Limits summary: a line above the chart with the center line and limits of each panel, σ̂ and the points that the
  limits come from (Display setting, on by default).
- Axes settings: X-axis, Y-axis and lower panel titles; the Y-axis title from a column, with a warning when the chart
  mixes values of the column; a number format and a unit; a fixed Y-axis range that grows to the data.
- Rule numbers next to the flagged points (Display setting, on by default).
- Drill to detail: on a dashboard, right-click a point to see its dataset rows (for a subgroup chart, all rows of the
  subgroup; for a time grain, all rows of the time period).
- Tooltip settings: columns to show in the tooltip of each point (all charts), and metrics (subgroup charts). On a
  subgroup chart, a tooltip column shows the different values in the subgroup. The operations accept a `details` option:
  columns to copy to the result.
- `deploy/build.sh` refuses to start with less than 9 GiB of memory available (`SPC_SKIP_MEMORY_CHECK=1` skips the
  check). Running out of memory during the frontend build can freeze the machine.
- The Docker image build installs superset-spc and spc-core from PyPI for a release checkout, and builds the backend
  from the checkout for a development version; an spc-core checkout is no longer needed (`SPC_CORE_DIR` is optional).

## 0.1.0 (2026-12-06)

First release, for Superset 7.0.

- Charts: XmR, X̄-R, X̄-S and p, each with control limits and Western Electric rules 1-4, as Superset post-processing
  operations (`spc_xmr`, `spc_xbar_r`, `spc_xbar_s`, `spc_p`) and chart plugins.
- Subgroup charts form subgroups by a column (lot, sample) or a timestamp with a time grain; the database aggregates
  each subgroup, and limits follow each subgroup's size.
- Limits from all points, the first N, an x-axis range or a flag column, or from known values; points with a known
  special cause can be left out of the limits.
- A Docker image build on the official `apache/superset` image, and an example deployment with Postgres.
