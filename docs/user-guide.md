# User guide

This guide tells how to use the SPC charts in Superset. It does not tell how to install them. For the installation,
refer to the [README](../README.md#install).

- [Select a chart](#select-a-chart)
- [Read the signals](#read-the-signals)
- [Lock the limits](#lock-the-limits)
- [Record special causes](#record-special-causes)
- [A table with one row for each measured value](#a-table-with-one-row-for-each-measured-value)
- [Capability](#capability)
- [Get a list of signals](#get-a-list-of-signals)

## Select a chart

A control chart shows if a process is stable. The control limits come from the data. They show the variation that the
process makes when nothing changes. A point outside the limits, or a pattern of points, is a signal: something in the
process changed. Control limits are not specification limits. The specification limits tell what the customer
accepts. The control limits tell what the process does.

| Chart        | Use it when                                                                                        |
|--------------|----------------------------------------------------------------------------------------------------|
| XmR          | You have one measurement for each unit, batch or time, and no natural groups of measurements.      |
| X̄-R          | You measure 2 to 9 units at the same time and under the same conditions (a subgroup).              |
| X̄-S          | Your subgroups have approximately 10 or more units, or their sizes change much.                    |
| p            | You count the nonconforming units in each sample, and the samples can have different sizes.       |
| SPC Overview | You have many measurements and must find the measurements that have signals.                       |

### XmR

The upper panel shows the individual values. The lower panel shows the moving ranges: the difference between each
value and the value before it. The moving ranges show the short-term variation. The limits of both panels come from
the average moving range.

Use the XmR chart for slow processes, for tests that destroy the unit, and for values that are already averages, for
example the daily average of a laboratory result.

### X̄-R and X̄-S

The upper panel shows the average of each subgroup. The lower panel shows the spread in each subgroup: the range
(largest value minus smallest value) on the X̄-R chart, the standard deviation on the X̄-S chart.

A subgroup is a set of rows with the same value in the subgroup column, for example a sample number. A subgroup can
also be a time period, for example one hour. Put units into one subgroup only if they were made under the same
conditions. Then the spread in the subgroups shows the short-term variation, and the upper panel shows the changes
between subgroups.

If the subgroup sizes are different, the limits are different for each subgroup. A larger subgroup has narrower
limits on the upper panel.

### p

The chart shows the proportion of nonconforming units in each sample. You select two metrics: the number of
nonconforming units, and the number of inspected units. The limits are different for each sample size.

### SPC Overview

The overview makes an XmR chart for each measurement and shows one table row for each. The rows with signals come
first. Use it on a dashboard to find the measurements that need attention. Then click a row to show that measurement
in the other charts. Refer to
[A table with one row for each measured value](#a-table-with-one-row-for-each-measured-value).

## Read the signals

The charts use the Western Electric rules 1 to 4. The rules compare the points with the center line (CL) and with the
1, 2 and 3 sigma lines. The 3 sigma lines are the control limits (UCL and LCL). To see the 1 and 2 sigma lines on a
chart, select "Show 1 and 2 sigma zones" in the Display section.

The chart marks the point that completes the pattern of a rule. The numbers next to the point are the broken rules,
for example "1,3". The tooltip of the point also gives the rules.

### Rule 1: one point outside the control limits

![Rule 1](images/rule-1.png)

A large change, or one bad value. Examples: a tool broke, a different material was used, or the value was measured or
recorded incorrectly.

### Rule 2: two of three points beyond 2 sigma, on the same side

![Rule 2](images/rule-2.png)

The process average moved, or the variation increased.

### Rule 3: four of five points beyond 1 sigma, on the same side

![Rule 3](images/rule-3.png)

A small shift of the process average.

### Rule 4: eight points in a row on one side of the center line

![Rule 4](images/rule-4.png)

A small shift that continues, for example after a change of material lot or after maintenance.

### The lower panel

On the lower panel (moving range, range, or standard deviation), only rule 1 applies. A point above the upper limit
shows that the variation increased. The ranges are skewed, so rules 2 to 4 do not apply.

### False signals

A stable process also breaks a rule sometimes. With rule 1 only, a stable process gives approximately one false
signal in 370 points. With all four rules, it gives approximately one false signal in 90 points. On an overview of
50 measurements, some measurements thus show signals at all times. To find only large changes, clear rules 2 to 4 in
the Signals section.

## Lock the limits

By default, the limits come from all the points on the chart. When new points come in, the limits change. A slow
drift then moves the limits with it, and the chart does not show the drift. Lock the limits after the process is
stable:

1. Find a period in which the process was stable: no signals, and at least 20 to 25 points or subgroups.
2. In the Limits section, set "Compute limits from" to "An x-axis range" and type the first and last x values of the
   period. You can also use "A flag column": a column that is true for the rows of the period.
3. Read the limits summary: the line above the chart (shown by default; "Show the limits summary" in the Display
   section). For example:
   `X 33.9895 [32.8556, 35.1233]   mR 0.426471 [0, 1.39308]   σ̂ 0.37795   limits from batch 1–20 (19 points)`.
4. Type the center line (here 33.9895) into "Known center". Type σ̂ (here 0.37795) into "Known sigma".
5. Save the chart.

The limits summary now says "limits from known values". New data does not change the limits.

On the p chart, type the center line into "Known proportion" as a proportion: for 23.1%, type 0.231.

Calculate the limits again only after a known change of the process, for example new tooling. Do not calculate them
again because of a signal: the signal is the information that the chart gives.

### Known values from columns

Keep the locked limits in a table with one row for each measurement, and join it into a virtual dataset (refer to
[A table with one row for each measured value](#a-table-with-one-row-for-each-measured-value)). Then each row has the
locked center line and sigma of its measurement, for example in the columns `locked_center` and `locked_sigma`.

On the XmR, X̄-R and X̄-S charts, set "Known values" to "From columns". Then set "Known center column" to
`locked_center` and "Known sigma column" to `locked_sigma`. The SPC Overview chart has only the two column controls.

- The chart uses the latest value of each column. With "Calculate limits for each phase", it uses the latest value of
  each phase. Thus you can lock new limits for a new phase.
- Where a column is empty, the chart calculates that value from its points. The limits summary says "limits from
  known values" only when both values come from the columns.
- A chart whose measurement a dashboard filter selects gets the limits of that measurement. This is also true when the
  filter removes the points of the baseline, for example when it shows only new units.
- On the X̄-R and X̄-S charts, a subgroup gets the largest value of its rows.
- You cannot use a typed value and a column for the same value. The chart uses only the controls of the "Known values"
  choice.

## Record special causes

When you find the cause of a signal, record it. Keep a table of the causes, with the unit or time, the cause and the
action. Then join the table to the data in a virtual dataset. Example for the dev dataset `viscosity`:

```sql
SELECT v.batch, v.viscosity, c.cause, c.action, c.cause IS NOT NULL AS special_cause
FROM spc.viscosity AS v
LEFT JOIN spc.special_causes AS c ON c.batch = v.batch
```

To make a virtual dataset, run the query in SQL Lab, then save it as a dataset. Use the new dataset in the chart:

- In the Limits section, set "Exclude from limits" to "Rows flagged in a column", and select `special_cause`. The
  points with a known cause stay on the chart, but the limits do not use them.
- In the Tooltip section, add `cause` and `action` to "Tooltip columns". The tooltip of each point then shows the
  cause.

On the subgroup charts, the tooltip column shows all the different values in the subgroup.

## Mark process changes

A process change, for example a new product revision, a new tool or a new supplier, can move the process. To show the
changes on the chart, set "Phase column" in the Limits section. The chart draws a line where the value of the column
changes, with the new value above the plot. The tooltip shows the phase of each point.

The phase column can come from a rule in SQL. In the column picker, select "Custom SQL", for example:

```sql
CASE WHEN serial < 'SN00050' THEN 'Rev A' ELSE 'Rev B' END
CASE WHEN measured_at >= '2026-10-31' THEN 'Rev B' ELSE 'Rev A' END
```

Or join a table of changes in a virtual dataset, as for special causes. The phase works with all types of x-axis: a
time, a serial number or a batch. On the subgroup charts, a subgroup gets the largest value of its rows.

The phase only marks the changes. The limits still come from the points that the Limits section selects.

### Limits for each phase

After a process change, the old limits do not apply to the new process. If you calculate the limits again from all
points, the old points get the new limits, and a correct old point can show as out of control.

Select "Calculate limits for each phase" below the phase column. Each phase then gets its own center line and limits,
from its own points only. The limits change in a step at each phase line. The old points keep the limits of their
phase.

- The limit options apply in each phase. "First N points" uses the first N points of each phase. Thus a new phase gets
  its own limits from its first N points, and the old phases do not change.
- The rules restart at each phase: a run of points does not continue across a phase line. On the XmR chart, the
  first point of a phase has no moving range.
- The limits summary shows the limits of the last phase, for example "limits of phase Rev B from all points". The
  capability (Cp, Cpk, Pp, Ppk) is also that of the last phase.
- A phase must have enough points to calculate limits. Otherwise the chart shows an error that names the phase. Known
  values apply to all phases.

## Show events

Some events are not a property of the rows, for example a tool change, maintenance or a new material lot. Show them
from a Superset annotation layer, in the section "Annotations and Layers":

- An event layer draws a line before the first point at or after the time of each event.
- An interval layer shades the points from its start to its end. An interval between two points shows as a line.
- On the upper panel, each event or interval shows its title at the top of the plot. The tooltip of a point shows
  the events of that point, with their descriptions.

The source of a layer can be:

- A native annotation layer (Settings, Annotation layers). Its events have a start time and an end time. Use it when
  the x-axis is a time.
- A Table chart on another dataset, for example a table of tool changes. Select the column with the time of each
  event, and optionally the end column, the title column and the description columns. The column must contain the
  same kind of values as the x-axis: times for a time x-axis, or numbers for a batch or sample number. On a text
  x-axis, an event shows at the point with the same value.

Events outside the shown points are not shown. The layer options for color, line style, width and opacity apply.

## A table with one row for each measured value

A test stand often writes one row for each measured value, for example:

| measurement | serial  | measured_at      | value  | lsl   | usl   |
|-------------|---------|------------------|--------|-------|-------|
| thickness_A | SN00001 | 2026-01-01 00:00 | 2.4987 | 2.455 | 2.545 |
| width_A     | SN00001 | 2026-01-01 00:00 | 10.012 | 9.92  | 10.08 |

One control chart must show one measurement only. Limits from different measurements together are wrong.

### One measurement on a control chart

1. Make an XmR chart. Set "X-axis" to `measured_at` and "Value" to `value`.
2. In the Axes section, set "Y-axis title from column" to `measurement`. The chart then uses the name of the
   measurement as its title.
3. Add the chart to a dashboard.
4. On the dashboard, add a native filter of the type "Value" on the column `measurement`. Clear "Can select multiple
   values". Select "Filter value is required" and "Select first filter value by default".

The chart now always shows one measurement. If a chart shows more than one measurement, it shows a warning above the
plot.

For the spec limits of each unit, set "LSL column" to `lsl` and "USL column" to `usl` in the Specification section.
The chart then draws the spec limits and shows the capability in the limits summary.

### All measurements in an overview

1. Make an SPC Overview chart. Set "Series" to `measurement`, "X-axis" to `measured_at` and "Value" to `value`.
2. In the Overview section, set "LSL column" to `lsl` and "USL column" to `usl`. The chart then shows Cpk.
3. Add the chart to the dashboard, above the XmR chart.

Click a row of the overview: the XmR chart then shows that measurement. Click the row again to remove the filter.

The row limit of the overview applies to all measurements together (default: 50,000 rows). If the data has more rows,
increase the row limit, or filter the data to a shorter time.

## Specification limits and target

The Specification section of the XmR, X̄-R, X̄-S and p charts sets the spec limits (LSL, USL) and the target. Each is
optional: leave it empty to draw no line. One spec limit only is permitted, for example a maximum flatness.

- A typed value applies to all points.
- A column gives each point its own value: the spec of the time when the unit was made. If the spec changes, the
  line steps, and the old points keep the old spec. A typed value fills the points where the column is empty.
- On the X̄-R, X̄-S and p charts, a column gives the value of each subgroup. If the spec changes within a subgroup, the
  subgroup gets the narrower spec limits.
- The target is the nominal value of the design, for example 2.50 in "2.50 ± 0.05". It is often the middle of the
  spec limits, but not always.

Spec limits are not control limits. They have no effect on the signals.

## Capability

Capability compares the specification limits with the variation of the process. The values are valid only if the
process is stable: no signals in the points that the limits come from. For an unstable process, the values do not
predict the future output.

| Index | Formula                              | Meaning                                                                  |
|-------|--------------------------------------|--------------------------------------------------------------------------|
| Cp    | (USL − LSL) / 6σ̂                     | What the process can do if it is centered.                               |
| Cpk   | min(USL − CL, CL − LSL) / 3σ̂         | What the process does, with its real center.                             |
| Pp    | (USL − LSL) / 6s                     | As Cp, with the standard deviation of all points.                        |
| Ppk   | min(USL − x̄, x̄ − LSL) / 3s           | As Cpk, with the mean and the standard deviation of all points.          |

CL and σ̂ are the center line and the short-term sigma of the control chart: σ̂ comes from the moving ranges, the
ranges or the standard deviations of the subgroups. Thus the limit settings (baseline, known values) apply to Cp and
Cpk. x̄ and s are the mean and the standard deviation of all the measured values of the chart, and include the changes
between subgroups. If Ppk is much smaller than Cpk, the process average moves.

With only one specification limit, only the side that has a limit is calculated: Cpk = (USL − CL) / 3σ̂ or
(CL − LSL) / 3σ̂, and Ppk the same with x̄ and s. Cp and Pp are not calculated.

Many customers require Cpk of 1.33 or more. A value of 1 means that the process just fits in the specification. The
values assume that the data has an approximately normal distribution.

The XmR, X̄-R and X̄-S charts show Cp, Cpk, Pp and Ppk in the limits summary when a spec limit is set, for example:

```
X 10.0018 [9.94215, 10.0614]   mR 0.0224273 [0, 0.0732594]   σ̂ 0.0198757   Cp 1.17  Cpk 1.14  Pp 1.16  Ppk 1.14   …
```

They use the spec limits of the latest point: capability describes the process now. If the points that the limits
come from have signals, the chart shows the warning "Capability is not reliable". The p chart has no capability.

The SPC Overview chart shows Cpk of each measurement, with its latest spec limits and σ̂ of its XmR chart.

## Get a list of signals

Download a chart as a CSV file: in the chart menu, select "Download", then "Export to .CSV". The file has one row for
each point of the chart, with these columns:

| Column                                    | Contents                                                          |
|-------------------------------------------|-------------------------------------------------------------------|
| The x-axis column and the tooltip columns | As in the data                                                    |
| `spc_x`, `spc_xbar`, `spc_p`, …           | The plotted values of the upper panel                             |
| `spc_x_cl`, `spc_x_ucl`, `spc_x_lcl`, …   | The center line and the limits at each point                      |
| `spc_x_rule_1` … `spc_x_rule_4`           | True if the point completes a pattern of that rule                |
| `spc_mr`, `spc_r`, `spc_s`, …             | The lower panel, with its limits and rule 1                       |
| `spc_n`                                   | The size of the subgroup (subgroup charts)                        |
| `spc_baseline`                            | True if the limits use the point                                  |
| `spc_excluded`                            | True if "Exclude from limits" removes the point from the limits   |
| `spc_any_signal`                          | True if the point breaks one of the rules, on either panel        |
| `spc_lsl`, `spc_usl`, `spc_target`        | The spec limits and target of the point (if set)                  |
| `spc_cp`, `spc_cpk`, `spc_pp`, `spc_ppk`  | The capability, the same in each row (if a spec limit is set)     |

To get the list of signals, filter the file on `spc_any_signal`. The file contains only the points that the chart
shows: the "Latest N points" setting applies.

The CSV file of the SPC Overview chart has one row for each measurement: the status, the number of signals, the
broken rules, the latest value, the limits and Cpk.

## Send the charts by email

Superset can send a chart or a dashboard by email on a schedule: in the chart or dashboard menu, select "Set up an
email report" (Superset needs a Celery worker, a headless browser and a mail server for this; refer to the Superset
documentation on Alerts & Reports). The SPC charts appear in the email as on the screen, with the signals and the
limits summary.

For a daily check of many measurements, send the SPC Overview chart:

- As an image, the email shows the rows that fit: in a dashboard, the rows of the chart's tile; as a single chart,
  about 33 rows. The measurements with signals are first.
- As a CSV file, the email has all measurements. Refer to [Get a list of signals](#get-a-list-of-signals).
