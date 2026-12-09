# Plan: usability for production use

Status: agreed, 2026-12-09. Details can change during the work.

## Goal

A control chart is useful only if the people on the line can act on it. When the chart shows a signal, a user must be
able to do these tasks quickly:

1. Find the physical units that the point represents.
2. Read the chart without help: what is measured, in which unit, against which limits.
3. Decide if the signal is real, and find its cause.
4. Keep the limits correct after the process changes.
5. Review many measurements without looking at each chart.

## Design rules

- All new controls are optional. The chart designer does not always have all the information, for example the spec
  limits.
- If an optional input is empty, the chart does not show the related feature. Example: without spec limits, the chart
  shows no spec lines and no capability. This is how LSL and USL work now.
- Defaults are the values that most users want, so a new chart needs few settings.
- The chart shows a warning only for a problem in the data that makes the chart wrong, for example two measurements
  mixed in one chart. An empty optional control never causes a warning.
- Saved charts continue to work after an update.

## Assumptions

- The production databases are PostgreSQL. Features that need SQL functions use the PostgreSQL functions, for example
  `STRING_AGG`. Other databases can need a custom SQL metric.
- The signal rules are the Western Electric rules 1 to 4.

Each item tells which parts change:

- Frontend: the chart plugin only.
- Backend: the `superset-spc` operations.
- spc-core: the calculations. A change in spc-core needs an spc-core release before the superset-spc release.

## 1. Find the units

### 1.1 Tooltip fields

Show identifying information for each point in the tooltip, for example the serial number, the work order, the
operator or the fixture.

- XmR: a control, "Tooltip columns", selects any columns. Each point is one row, so the tooltip shows the values of
  that row.
- X̄-R, X̄-S and p: each point is a subgroup of many rows. The database must reduce each column to one value for each
  subgroup. The same control, "Tooltip columns", selects the columns. The plugin then requests
  `STRING_AGG(DISTINCT CAST(<column> AS TEXT), ', ' ORDER BY ...)` for each column. The tooltip shows the distinct
  values, for example "Serials: SN-10431, SN-10432, SN-10433", or "Operator: J. Smith". If a list is long, the tooltip
  shows the first 10 values and the number of other values. Drill to detail (1.2) shows all rows.
- X̄-R, X̄-S and p, advanced: a control, "Tooltip metrics", accepts any Superset metric, for example
  `MIN(built_at)` and `MAX(built_at)` for the time span of the subgroup.
- Backend: a new shared option, `details`, names the columns to keep. The operations copy these columns to the
  result, as they do now for `x` and `groupby`.
- The CSV download then also contains these columns. Thus the download is a list of signals with the unit
  identifiers.

Changes: frontend, backend.

### 1.2 Drill to detail

Right-click a point, then select "Drill to detail". Superset shows the rows of the dataset for that point: one row
for an XmR point, or all rows of the subgroup for the other charts.

- The plugin declares the Superset behaviors `DrillToDetail` and `DrillBy`, and sends the filter for the point
  (`x == value`, with the time grain for time-based subgroups) through the `onContextMenu` hook. The Superset ECharts
  plugins do the same.
- Users need the Superset permission for drill to detail.

Changes: frontend.

## 2. Read the chart

### 2.1 Axis titles

Controls: "X-axis title", "Y-axis title" and "Lower panel title". If a control is empty, the chart uses the title
that it uses now.

"Y-axis title from column" selects a column, for example `measurement` in an EAV table:

- If the column has one value in the result, the title is that value. With a native filter on `measurement`, one
  chart serves all measurements, and the title follows the filter.
- If the column has more than one value, the chart shows a warning: "This chart mixes N values of `measurement`".
  Limits calculated from two different measurements together are wrong.

Changes: frontend.

### 2.2 Number format and unit

- A number format (d3 format, as in other Superset charts) for the axis, the tooltip and the limit labels. Example:
  `.3f` shows 3 decimals. Default: as now.
- A unit, for example "mm", shown after the values and in the axis title. Default: none.

Changes: frontend.

### 2.3 Rule numbers on points

Show the number of the rule next to each flagged point, for example "1" or "4". The color alone does not tell which
rule a point broke. Default: on.

Changes: frontend.

### 2.4 Y-axis range

- Optional fixed minimum and maximum, so that charts of the same measurement use the same scale.
- The range always includes the spec limits, if they are set.

Changes: frontend.

### 2.5 Limits summary

One line of text above the chart, for example:

```
X̄ 74.0012 [73.9885, 74.0139]   R 0.0220 [0, 0.0466]   σ̂ 0.0095   limits from samples 1–25   Cpk 1.42
```

- For each panel: the center line, then the LCL and the UCL in brackets.
- σ̂: the sigma estimate that the limits use.
- The points that the limits use: "all points", "samples 1–25", or "known values".
- If the subgroup sizes are different, the limits are different for each subgroup. Then the summary gives the limits
  of the most frequent size, for example "[73.9885, 74.0139] at n = 5".
- Capability (3.3), only if spec limits are set.
- The summary is hidden on narrow charts (as the end labels now), and a control can hide it. Default: shown.

The values are the values to copy into "Known values" to lock the limits.

Changes: frontend. Backend: add `spc_sigma` to the result.

## 3. Decide and find the cause

### 3.1 Phases

A phase column gives the state of the process for each row, for example the product revision. The chart draws a
vertical line where the value changes, and the value as a label. The phase column can come from the query:

- From a rule in SQL: `CASE WHEN serial < 50 THEN 'Legacy' ELSE 'Rev B' END`, or
  `CASE WHEN built_at >= '2026-10-31' THEN 'Rev B' ELSE 'Rev A' END`.
- From a join with a table of revisions or changes.

A phase column works with all types of x-axis: time, serial number, or batch.

Option "Calculate limits for each phase" gives each phase its own limits. This is item 4.1, stages.

Changes: frontend, backend (copy the column to the result).

### 3.2 Events from another dataset

Show events that are not a property of the rows, for example a tool change, maintenance, or a new material lot. Use
Superset annotation layers:

- Event annotations: a vertical line at a time.
- Interval annotations: a shaded range between two times.
- The source is a Superset annotation layer, or a chart on another dataset (for example a table of events). The
  tooltip shows the title and the description of the event.

Annotation layers place the events by time. Thus this item works only if the x-axis is a time. Investigate first:
how the plugin receives the annotation data in Superset 7.0, and if a source column that is not a time can work.

Changes: frontend.

### 3.3 Spec limits, target and capability

Spec limits come from the controls (as now) or from columns:

- "LSL column", "USL column" and "Target column". A column overrides a typed value.
- The query can give the spec limits of each row, as they were when the unit was made. The chart draws the values of
  each row as step lines. Thus a change of the spec does not change the past: an old unit is compared with the spec
  of its time. If the spec did not change, the lines are straight.
- Capability and the limits summary use the values of the latest row (the latest x), because they describe the
  process now.
- If a spec limit has no value, the chart does not draw it. A single spec limit (only LSL or only USL) is permitted.

The target is the nominal value of the design, for example 2.50 in "2.50 ± 0.05". The chart draws it as a line. The
target is often the middle of the spec limits, but not always. Default: no target line.

Capability compares the spec with the spread of the process. It is shown in the limits summary (2.5) if a spec limit
is set:

- Cp = (USL − LSL) / 6σ̂ and Cpk = min(USL − mean, mean − LSL) / 3σ̂, with σ̂ from the control chart (the
  variation within subgroups).
- Pp and Ppk: the same formulas, with the standard deviation of all points (the total variation).
- With only one spec limit, only Cpk and Ppk (one side).
- Not for the p chart.
- A warning if the points used for the limits have signals: capability is meaningful only for a process in control.

Changes: spc-core (a `capability` function, tested against qcc `process.capability`), backend, frontend.

## 4. Keep the limits correct

### 4.1 Stages

The control limits must not change the past. If the limits are calculated again after a process change, the old
points must keep the limits of their own phase. Otherwise, a correct old point can suddenly show as out of control.

Stages use the phase column (3.1). With the option "Calculate limits for each phase", each phase has its own center
line and limits, calculated from the points of that phase. The limits change in a step at each phase boundary.

Without stages, a process change (for example Rev A to Rev B) moves the center line of all points to the middle of
the two phases. The limits become too wide, and the signals do not tell the truth for either phase.

The limit options (all points, first N, x range, flag column, known values) apply in each phase. Example: first 20
points of each phase.

Changes: spc-core, backend, frontend.

### 4.2 Documentation

Add a user guide with these subjects:

- Each chart type: when to use it, and what the panels show.
- The rules, with an example of each.
- Lock the limits: calculate the limits from a good period, then copy the values from the limits summary into
  "Known values".
- Record causes: keep a table of special causes (time or unit, cause, action). Join it into a virtual dataset. Use its
  flag as the "Exclude from limits" column, and show the cause in the tooltip.
- An EAV table: a native filter on the measurement name, the title from a column, spec limits from columns.
- Capability: what Cp, Cpk, Pp and Ppk mean, and when they are valid.
- Get a list of signals: download the chart as CSV. The file contains the limits, the rule results and the tooltip
  columns.

Changes: documentation.

### 4.3 Rule sets (nice to have)

Nelson rules 5 to 8, other run lengths, and presets. Not planned until a user needs them.

## 5. Review many measurements

A test can report dozens of measurements, and many of them need SPC. A vertical stack of charts is slow to review.

### 5.1 SPC overview chart

A new chart type. The dataset has one row for each measured value, for example these columns: `measurement`,
`measured_at`, `value`, and optional `lsl` and `usl`. The chart makes an XmR chart for each measurement, and shows the
result as a table, one row for each measurement:

| Measurement | Status | Signals | Latest | Center | LCL | UCL | Cpk | Chart |
|---|---|---|---|---|---|---|---|---|
| thickness_refpoint_A | Signal: rule 1 | 2 in the latest 25 | 2.561 | 2.503 | 2.471 | 2.535 | 1.21 | (small chart) |
| width_B | In control | 0 | 10.02 | 10.01 | 9.95 | 10.07 | 1.88 | (small chart) |

- The rows with signals come first.
- "Chart" is a small control chart of the latest points, with the limits and the flagged points.
- Click a row to filter the dashboard to that measurement (cross-filter). A detail XmR chart on the same dashboard
  (with the title from the column, 2.1) then shows that measurement.
- The limit options apply to each measurement: all points, first N, x range, flag column, or known values from
  columns (for example a table of locked limits for each measurement).
- The CSV download of the overview is the report: one row for each measurement.
- A Superset report can send the dashboard by email on a schedule. Verify that the charts render in the report worker.
- Later: subgroup measurements (X̄-R).

Changes: frontend (new chart type), backend (a summary operation, based on `groupby`).

### 5.2 Alerts

Superset alerts run SQL only. The signals are calculated in Python after the query, so an alert cannot see them. An
alert on signals needs a separate service. Out of scope.

## Releases

| Release | Theme                         | Items                                                        |
|---------|-------------------------------|--------------------------------------------------------------|
| 0.2.0   | Find the units, read the chart | 1.1 tooltip fields, 1.2 drill to detail, 2.1 axis titles, 2.2 number format, 2.3 rule numbers, 2.4 Y-axis range |
| 0.3.0   | Review many measurements       | 5.1 overview chart, 2.5 limits summary, 4.2 documentation    |
| 0.4.0   | Spec and process changes       | 3.3 spec limits, target and capability, 3.1 phases, 4.1 stages, 3.2 events |
| Later   |                                | 4.3 rule sets, cross-filter from the control charts, small multiples |

Release 0.2.0 changes only superset-spc, so it needs no spc-core release.
