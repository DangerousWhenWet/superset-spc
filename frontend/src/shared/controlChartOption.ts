import type { EChartsCoreOption } from 'echarts/core';
import type { BarSeriesOption, CustomSeriesOption, LineSeriesOption } from 'echarts/charts';
import { t } from '@apache-superset/core/translation';
import { SpcRow } from '../types';
import { eventText, SpcEvent } from './annotations';

/** Colors for the chart, taken from the Superset theme so light and dark mode both work. */
export interface ChartPalette {
  text: string;
  textSecondary: string;
  background: string;
  split: string;
  limit: string;
  signal: string;
  baseline: string;
  spec: string;
  zone: string;
  fontFamily: string;
}

export interface ChartDisplay {
  /** Draw the lower (dispersion) panel, when the chart has one. */
  showLower: boolean;
  /** Share of the height, in percent, given to the upper panel when both are drawn. */
  upperShare: number;
  shadeBaseline: boolean;
  showZones: boolean;
  /** Write the numbers of the broken rules next to the flagged points (not on narrow charts). */
  showRuleNumbers?: boolean;
  /** A line above the plot with the center lines, limits and sigma (not on narrow charts). */
  showSummary?: boolean;
  /** Fixed range of the upper panel's Y axis; it grows to show every point and line. */
  yMin?: number;
  yMax?: number;
}

/** One panel of a control chart: which `spc_<column>` result columns it draws, and how. */
export interface PanelSpec {
  /** Result column prefix, e.g. 'spc_x' (with spc_x_cl, spc_x_ucl, ..., spc_x_rule_<k>). */
  column: string;
  /** Series and axis name. */
  name: string;
  /** Values are proportions, shown as percentages. */
  percent?: boolean;
  /** A point counts as baseline only if it and the previous point both do (moving ranges span two points). */
  pairedBaseline?: boolean;
  /** Draw points excluded from the limits hollow on this panel. */
  markExcluded?: boolean;
  /** Short name in the limits summary, e.g. 'X̄' or 'mR'. */
  symbol?: string;
}

export interface ChartSpec {
  upper: PanelSpec;
  lower?: PanelSpec;
  /** Each point is a subgroup (tooltip columns other than the grouped ones are lists of the subgroup's values). */
  subgroups?: boolean;
  /** Rows carry spc_n (subgroup size), shown in the tooltip. */
  showSize?: boolean;
  /** What the points are, for the note on truncated data: 'points' unless given. */
  pointsWord?: string;
  /**
   * How the limits summary finds the process sigma from the upper panel: individuals (UCL − CL) / 3, or averages
   * (UCL − CL) / 3 · √n. None for charts without one (p).
   */
  sigmaHat?: 'individuals' | 'averages';
}

/** Which known values ("standards given") the limits use instead of estimates. */
export interface KnownValues {
  center?: boolean;
  sigma?: boolean;
  p?: boolean;
}

/** A line of identifying information in the tooltip: a result column, its label, and how its value is shown. */
export interface TooltipDetail {
  key: string;
  label: string;
  format: (value: SpcRow[string] | undefined) => string;
}

export interface ChartOptionInput {
  spec: ChartSpec;
  rows: SpcRow[];
  /** Tooltip columns and metrics, shown below the chart values. */
  details?: TooltipDetail[];
  xLabels: string[];
  xAxisTitle: string;
  /** Axis titles of the upper and lower panels; the panel names when absent. */
  yAxisTitle?: string;
  lowerAxisTitle?: string;
  /** A d3 number format for the values (replaces the default 5 significant digits, and percent on the p chart). */
  numberFormat?: (value: number) => string;
  /** Unit written after the values. */
  unit?: string;
  /** A warning above the chart, for example that it mixes measurements. */
  warning?: string;
  /** Known values the limits use, for the limits summary. */
  known?: KnownValues;
  /** The result column with the phase of each point: the chart marks where it changes. */
  phaseKey?: string;
  /** Limits for each phase: the limits summary gives those of the last phase. */
  phaseLimits?: boolean;
  /** Events and intervals from annotation layers, placed on the points. */
  events?: SpcEvent[];
  width: number;
  height: number;
  display: ChartDisplay;
  palette: ChartPalette;
  truncatedAt?: number;
}

const RULE_NAMES: Record<number, string> = {
  1: t('Rule 1: beyond the control limits'),
  2: t('Rule 2: 2 of 3 beyond 2 sigma, same side'),
  3: t('Rule 3: 4 of 5 beyond 1 sigma, same side'),
  4: t('Rule 4: 8 in a row on one side of the center line'),
};

const LAYOUT = { top: 28, gap: 34, bottom: 64, left: 64, zoomHeight: 18 };
/** Height of a line of text above the plot (the warning, the limits summary). */
const LINE_HEIGHT = 18;

/** Below this width (e.g. a default dashboard tile, or edit mode) the chart drops labels, titles and the zoom slider. */
export const COMPACT_WIDTH = 420;
const COMPACT_LAYOUT = { top: 16, gap: 18, bottom: 28, left: 44, right: 12 };
/** Approximate width of one character of an 11px end label, for sizing the right margin to the labels. */
const LABEL_CHAR_WIDTH = 6.5;

function num(value: SpcRow[string]): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function bool(value: SpcRow[string]): boolean {
  return value === true;
}

function signalsOf(row: SpcRow, panel: PanelSpec): number[] {
  const prefix = `${panel.column}_rule_`;
  return Object.keys(row)
    .filter(key => key.startsWith(prefix) && row[key] === true)
    .map(key => Number(key.slice(prefix.length)));
}

/** Plain-language name of a signal, for tooltips. */
export function signalName(panel: PanelSpec, rule: number, upper: boolean): string {
  if (!upper && rule === 1) return t('%s above its upper limit', panel.name);
  return RULE_NAMES[rule] ?? t('Rule %s', rule);
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`);
}

/** Five significant digits without trailing zeros (0.85, not 0.85000); proportions as percentages. */
export function format(value: number | null, percent = false): string {
  if (value === null) return '–';
  if (percent) return `${Number((value * 100).toPrecision(4))}%`;
  return Math.abs(value) >= 1000 || Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(5)));
}

/** How the values of a panel are written: the chart's number format, or `format`; with the unit when asked. */
function valueFormatter(input: ChartOptionInput, panel: PanelSpec) {
  return (value: number | null, withUnit = false): string => {
    if (value === null) return '–';
    const text = input.numberFormat ? input.numberFormat(value) : format(value, panel.percent);
    return withUnit && input.unit ? `${text} ${input.unit}` : text;
  };
}

type ValueFormatter = ReturnType<typeof valueFormatter>;

/** A line drawn from a per-row column (limits may vary from point to point), labelled at its right end. */
function limitLine(
  name: string,
  values: (number | null)[],
  axis: number,
  style: { color: string; dashed: boolean; labelled: boolean; formatValue?: ValueFormatter },
): LineSeriesOption {
  const { color, dashed, labelled, formatValue } = style;
  return {
    type: 'line',
    name,
    xAxisIndex: axis,
    yAxisIndex: axis,
    data: values,
    step: 'middle',
    symbol: 'none',
    silent: true,
    connectNulls: true,
    z: 2,
    lineStyle: { color, width: 1.5, type: dashed ? [6, 4] : 'solid' },
    emphasis: { disabled: true },
    tooltip: { show: false },
    // end labels of lines close together (e.g. the center line and the target) move apart instead of overlapping
    labelLayout: { moveOverlap: 'shiftY' },
    endLabel: labelled
      ? {
          show: true,
          formatter: ({ value }) => `${name} ${formatValue ? formatValue(num(value as number), true) : ''}`,
          color,
          fontSize: 11,
        }
      : { show: false },
  };
}

function pointStyle(row: SpcRow, panel: PanelSpec, excluded: boolean, palette: ChartPalette, ruleNumbers: boolean) {
  const signals = signalsOf(row, panel).sort((a, b) => a - b);
  const beyond = signals.includes(1);
  const other = signals.some(rule => rule !== 1);
  const color = beyond ? palette.limit : other ? palette.signal : palette.text;
  return {
    symbolSize: beyond || other ? 9 : 5,
    ...(ruleNumbers &&
      signals.length > 0 && {
        label: { show: true, position: 'top' as const, distance: 4, formatter: signals.join(','), color, fontSize: 10 },
      }),
    itemStyle: excluded
      ? { color: palette.background, borderColor: color, borderWidth: 2 }
      : { color, borderColor: color, borderWidth: 1 },
  };
}

/** The phase of a row as text, or undefined when it has none. */
function phaseOf(row: SpcRow | undefined, key: string | undefined): string | undefined {
  const value = key && row ? row[key] : undefined;
  return value === null || value === undefined || value === '' ? undefined : String(value);
}

/**
 * Where the phase changes: the index of the first point of each phase, with its name. The first phase starts at 0.
 * Points without a phase continue the phase before them.
 */
export function phaseChanges(rows: SpcRow[], key: string | undefined): { index: number; name: string }[] {
  if (!key) return [];
  const changes: { index: number; name: string }[] = [];
  rows.forEach((row, index) => {
    const name = phaseOf(row, key);
    if (name !== undefined && name !== changes[changes.length - 1]?.name) changes.push({ index, name });
  });
  return changes;
}

type CustomRenderParams = Parameters<NonNullable<CustomSeriesOption['renderItem']>>;

/**
 * A vertical line between the last point of a phase and the first point of the next, on each panel; on the upper panel
 * the name of the phase above the plot, right of the line. The first phase gets its name at the left, without a line.
 * A custom series, because a line on a category axis can only go through a point: this one goes to the left edge of
 * the band of the phase's first point, and still follows the zoom.
 */
function phaseSeries(input: ChartOptionInput, axis: number): CustomSeriesOption | undefined {
  const changes = phaseChanges(input.rows, input.phaseKey);
  if (changes.length === 0) return undefined;
  const labelled = axis === 0 && input.width >= COMPACT_WIDTH;
  const color = input.palette.textSecondary;
  return {
    type: 'custom',
    name: 'phase',
    xAxisIndex: axis,
    yAxisIndex: axis,
    silent: true,
    clip: false,
    z: 1,
    tooltip: { show: false },
    encode: { x: 0 },
    data: changes.map(({ index }) => [index]),
    renderItem: (params: CustomRenderParams[0], api: CustomRenderParams[1]) => {
      const index = Number(api.value(0));
      const { name } = changes[params.dataIndex];
      const grid = params.coordSys as unknown as { y: number; height: number };
      const [center] = api.coord([index, 0]);
      const band = (api.size?.([1, 0]) as number[] | undefined)?.[0] ?? 0;
      const x = center - band / 2;
      const children = [
        ...(index > 0
          ? [{
              type: 'line' as const,
              shape: { x1: x, y1: grid.y, x2: x, y2: grid.y + grid.height },
              style: { stroke: color, lineWidth: 1 },
            }]
          : []),
        ...(labelled
          ? [{
              type: 'text' as const,
              x: x + 4,
              y: grid.y - 2,
              style: { text: name, fill: color, fontSize: 11, align: 'left' as const, verticalAlign: 'bottom' as const },
            }]
          : []),
      ];
      return { type: 'group', children };
    },
  };
}

/**
 * The events and intervals of the annotation layers, on each panel: an event is a line before the first point at or
 * after its time; an interval shades the bands of its points. On the upper panel each gets its title at the top of
 * the plot, right of the line or the left edge of the interval. A custom series, as for the phases.
 */
function eventSeries(input: ChartOptionInput, axis: number): CustomSeriesOption | undefined {
  const events = input.events ?? [];
  if (events.length === 0) return undefined;
  const labelled = axis === 0 && input.width >= COMPACT_WIDTH;
  const { textSecondary } = input.palette;
  return {
    type: 'custom',
    name: 'events',
    xAxisIndex: axis,
    yAxisIndex: axis,
    silent: true,
    clip: true,
    z: 1,
    tooltip: { show: false },
    encode: { x: [0, 1] },
    data: events.map(({ start, end }) => [start, end]),
    renderItem: (params: CustomRenderParams[0], api: CustomRenderParams[1]) => {
      const event = events[params.dataIndex];
      const grid = params.coordSys as unknown as { y: number; height: number };
      const band = (api.size?.([1, 0]) as number[] | undefined)?.[0] ?? 0;
      const left = api.coord([Number(api.value(0)), 0])[0] - band / 2;
      const right = api.coord([Number(api.value(1)), 0])[0] + band / 2;
      const color = event.color ?? textSecondary;
      const mark = event.interval
        ? {
            type: 'rect' as const,
            shape: { x: left, y: grid.y, width: right - left, height: grid.height },
            style: { fill: color, opacity: event.opacity },
          }
        : {
            type: 'line' as const,
            shape: { x1: left, y1: grid.y, x2: left, y2: grid.y + grid.height },
            style: { stroke: color, lineWidth: event.width, lineDash: event.lineType, opacity: event.opacity },
          };
      const label = event.title || event.layer;
      return {
        type: 'group',
        children: [
          mark,
          ...(labelled && event.showLabel
            ? [{
                type: 'text' as const,
                x: left + 4,
                y: grid.y + 2,
                style: { text: label, fill: color, fontSize: 10, align: 'left' as const, verticalAlign: 'top' as const },
              }]
            : []),
        ],
      };
    },
  };
}

function dataSeries(panel: PanelSpec, axis: number, input: ChartOptionInput, markExcluded: boolean): LineSeriesOption {
  const { palette, rows } = input;
  const ruleNumbers = input.display.showRuleNumbers === true && input.width >= COMPACT_WIDTH;
  return {
    type: 'line',
    name: panel.name,
    xAxisIndex: axis,
    yAxisIndex: axis,
    z: 3,
    showAllSymbol: true,
    symbol: 'circle',
    connectNulls: false,
    lineStyle: { color: palette.text, width: 1.5 },
    data: rows.map(row => ({
      value: num(row[panel.column]),
      ...pointStyle(row, panel, markExcluded && bool(row.spc_excluded), palette, ruleNumbers),
    })),
  };
}

/**
 * Shading behind the baseline points: a full-width bar per point on a hidden 0-1 axis, so each shaded point is covered
 * across its whole category band (a single-point segment included), unlike an area between point centers.
 */
function baselineBand(flags: boolean[], axis: number, bandAxis: number, color: string): BarSeriesOption {
  return {
    type: 'bar',
    name: 'baseline',
    xAxisIndex: axis,
    yAxisIndex: bandAxis,
    data: flags.map(flag => (flag ? 1 : null)),
    barWidth: '100%',
    barGap: '-100%',
    // a border in the fill color closes the anti-aliasing seams between neighbouring bars
    itemStyle: { color, borderColor: color, borderWidth: 1 },
    silent: true,
    z: 0,
    emphasis: { disabled: true },
    tooltip: { show: false },
  };
}

/** The spec lines of the result: the column of each, its name, and whether it is a limit (dotted) or the target. */
const SPEC_LINES = [
  { column: 'spc_lsl', name: t('LSL'), limit: true },
  { column: 'spc_usl', name: t('USL'), limit: true },
  { column: 'spc_target', name: t('Target'), limit: false },
];

/** The spec lines that the rows have a value for. */
function specColumnsIn(rows: SpcRow[]) {
  return SPEC_LINES.filter(({ column }) => rows.some(row => num(row[column]) !== null));
}

/**
 * The spec limits (dotted) and the target (solid, thin), from the values of each row: if the spec changed, the line
 * steps, and each point is compared with the spec of its time.
 */
function specLines(input: ChartOptionInput, labelled: boolean): LineSeriesOption[] {
  const formatValue = valueFormatter(input, input.spec.upper);
  return specColumnsIn(input.rows).map(({ column, name, limit }) => {
    const series = limitLine(name, input.rows.map(row => num(row[column])), 0, {
      color: input.palette.spec,
      dashed: true,
      labelled,
      formatValue,
    });
    return { ...series, lineStyle: { ...series.lineStyle, type: limit ? [2, 3] : 'solid', width: limit ? 1.5 : 1 } };
  });
}

function zoneLines(input: ChartOptionInput): LineSeriesOption[] {
  if (!input.display.showZones) return [];
  const { column } = input.spec.upper;
  return [1, 2].flatMap(k =>
    [1, -1].map(sign =>
      limitLine(
        `${sign > 0 ? '+' : '−'}${k}σ`,
        input.rows.map(row => {
          const cl = num(row[`${column}_cl`]);
          const ucl = num(row[`${column}_ucl`]);
          return cl === null || ucl === null ? null : cl + (sign * k * (ucl - cl)) / 3;
        }),
        0,
        { color: input.palette.zone, dashed: true, labelled: false },
      ),
    ),
  );
}

function tooltipFormatter(input: ChartOptionInput, showLower: boolean) {
  const { upper, lower } = input.spec;
  return (params: unknown) => {
    const first = (Array.isArray(params) ? params[0] : params) as { dataIndex?: number } | undefined;
    const index = first?.dataIndex;
    const row = index === undefined ? undefined : input.rows[index];
    if (index === undefined || !row) return '';
    const value = (panel: PanelSpec, suffix = '', withUnit = false) =>
      escapeHtml(valueFormatter(input, panel)(num(row[`${panel.column}${suffix}`]), withUnit));
    const unit = input.unit ? ` ${escapeHtml(input.unit)}` : '';
    const lines = [
      `<b>${escapeHtml(input.xLabels[index])}</b>`,
      `${escapeHtml(upper.name)}: <b>${value(upper, '', true)}</b>`,
      `${t('CL')} ${value(upper, '_cl')} · ${t('UCL')} ${value(upper, '_ucl')} · ${t('LCL')} ${value(upper, '_lcl')}${unit}`,
    ];
    const spec = specColumnsIn([row]).map(
      ({ column, name }) => `${name} ${escapeHtml(valueFormatter(input, upper)(num(row[column])))}`,
    );
    if (spec.length > 0) lines.push(spec.join(' · ') + unit);
    const phase = phaseOf(row, input.phaseKey);
    if (phase !== undefined) lines.push(`${t('Phase')}: ${escapeHtml(phase)}`);
    (input.events ?? [])
      .filter(event => (event.interval ? event.start <= index && index <= event.end : event.start === index))
      .forEach(event => lines.push(escapeHtml(eventText(event))));
    if (input.spec.showSize) lines.push(`${t('n')} = ${format(num(row.spc_n))}`);
    if (lower && showLower) {
      lines.push(`${escapeHtml(lower.name)}: ${value(lower, '', true)} (${t('UCL')} ${value(lower, '_ucl', true)})`);
    }
    (input.details ?? []).forEach(detail =>
      lines.push(`${escapeHtml(detail.label)}: ${escapeHtml(detail.format(row[detail.key]))}`),
    );
    if (bool(row.spc_excluded)) lines.push(`<i>${t('Excluded from the limit calculation')}</i>`);
    const signals = [
      ...signalsOf(row, upper).map(rule => signalName(upper, rule, true)),
      ...(lower ? signalsOf(row, lower).map(rule => signalName(lower, rule, false)) : []),
    ];
    signals.forEach(name => lines.push(`<span style="color:${input.palette.limit}">● ${escapeHtml(name)}</span>`));
    return lines.join('<br/>');
  };
}

function lastValue(values: (number | null)[]): number | null {
  for (let index = values.length - 1; index >= 0; index -= 1) {
    if (values[index] !== null) return values[index];
  }
  return null;
}

/** Panel margins: compact on narrow charts, otherwise with room on the right for the longest end label. */
function margins(input: ChartOptionInput, endLabels: string[]) {
  if (input.width < COMPACT_WIDTH) return COMPACT_LAYOUT;
  const longest = Math.max(0, ...endLabels.map(label => label.length));
  return { ...LAYOUT, right: Math.ceil(16 + longest * LABEL_CHAR_WIDTH) };
}

function panelLines(panel: PanelSpec, axis: number, input: ChartOptionInput, labelled: boolean): LineSeriesOption[] {
  const column = (suffix: string) => input.rows.map(row => num(row[`${panel.column}${suffix}`]));
  const { limit, textSecondary } = input.palette;
  const formatValue = valueFormatter(input, panel);
  return [
    limitLine(t('UCL'), column('_ucl'), axis, { color: limit, dashed: true, labelled, formatValue }),
    limitLine(t('CL'), column('_cl'), axis, { color: textSecondary, dashed: false, labelled, formatValue }),
    limitLine(t('LCL'), column('_lcl'), axis, { color: limit, dashed: true, labelled, formatValue }),
  ];
}

/** The Y-axis title of a panel: the title given, or the panel name; with the unit. */
function axisTitle(input: ChartOptionInput, panel: PanelSpec, title: string | undefined): string {
  const name = title || panel.name;
  return input.unit ? `${name} (${input.unit})` : name;
}

/** A fixed Y range that grows to the data: ECharts passes the extent of all series on the axis. */
function yRange(display: ChartDisplay) {
  const { yMin, yMax } = display;
  return {
    ...(yMin !== undefined && { min: ({ min }: { min: number }) => Math.min(yMin, min) }),
    ...(yMax !== undefined && { max: ({ max }: { max: number }) => Math.max(yMax, max) }),
  };
}

/**
 * Notes above the chart: a warning (left, first line), the limits summary (left, next line), and the note on truncated
 * data (right of the first line; at the end of the summary when there is one, so that the two cannot overlap).
 */
function titles(input: ChartOptionInput, summary: string | undefined) {
  const { palette } = input;
  const notes = [];
  const truncated = input.truncatedAt
    ? t('Showing the latest %s %s', input.truncatedAt, input.spec.pointsWord ?? t('points'))
    : undefined;
  if (truncated && !summary) {
    notes.push({
      text: '',
      subtext: truncated,
      right: 8,
      top: 0,
      subtextStyle: { color: palette.textSecondary, fontSize: 11 },
    });
  }
  if (input.warning) {
    notes.push({
      text: `⚠ ${input.warning}`,
      left: 8,
      top: 0,
      textStyle: { color: palette.limit, fontSize: 12, fontWeight: 'bold' as const },
    });
  }
  if (summary) {
    notes.push({
      text: truncated ? `${summary}   ·   ${truncated}` : summary,
      left: 8,
      top: input.warning ? LINE_HEIGHT : 0,
      textStyle: { color: palette.textSecondary, fontSize: 11, fontWeight: 'normal' as const },
    });
  }
  return notes.length > 0 ? notes : undefined;
}

/** Six significant digits (more than the labels, to copy into the known values); proportions as percentages. */
function summaryNumber(input: ChartOptionInput, panel: PanelSpec, value: number | null): string {
  if (value === null) return '–';
  if (input.numberFormat) return input.numberFormat(value);
  if (panel.percent) return `${Number((value * 100).toPrecision(5))}%`;
  return String(Number(value.toPrecision(6)));
}

/**
 * The rows the limits summary is about: with limits for each phase, those of the last phase (the current limits), with
 * its name; otherwise all rows.
 */
function summaryRows(input: ChartOptionInput): { rows: SpcRow[]; xLabels: string[]; phase?: string } {
  const changes = input.phaseLimits ? phaseChanges(input.rows, input.phaseKey) : [];
  const last = changes[changes.length - 1];
  if (!last) return { rows: input.rows, xLabels: input.xLabels };
  return { rows: input.rows.slice(last.index), xLabels: input.xLabels.slice(last.index), phase: last.name };
}

/** The row whose limits the summary gives: the last one of the most frequent subgroup size (ties: the larger size). */
function summaryRow(input: ChartOptionInput): { row?: SpcRow; n?: number; sizesVary: boolean } {
  const { spec } = input;
  const { rows } = summaryRows(input);
  const withLimits = rows.filter(row => num(row[`${spec.upper.column}_cl`]) !== null);
  if (!spec.showSize) return { row: withLimits[withLimits.length - 1], sizesVary: false };
  const counts = new Map<number, number>();
  withLimits.forEach(row => {
    const n = num(row.spc_n);
    if (n !== null) counts.set(n, (counts.get(n) ?? 0) + 1);
  });
  const [n] = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0] ?? [];
  if (n === undefined) return { sizesVary: false };
  const matching = withLimits.filter(row => num(row.spc_n) === n);
  return { row: matching[matching.length - 1], n, sizesVary: counts.size > 1 };
}

/**
 * Where the limits come from: known values, all points, or the range of x values of the baseline. Known values are
 * typed (`input.known`) or come from columns, which the backend marks in the rows whose limits use them.
 */
function limitsSource(input: ChartOptionInput): string {
  const { row: limitsRow } = summaryRow(input);
  const known = {
    ...input.known,
    center: Boolean(input.known?.center) || limitsRow?.spc_known_center === true,
    sigma: Boolean(input.known?.sigma) || limitsRow?.spc_known_sigma === true,
  };
  const { rows, xLabels, phase } = summaryRows(input);
  const word = input.spec.pointsWord ?? t('points');
  const limits = phase !== undefined ? t('limits of phase %s', phase) : t('limits');
  if (known.p || (known.center && known.sigma)) return `${limits} ${t('from known values')}`;
  const used = rows.map((row, index) => (bool(row.spc_baseline) ? index : -1)).filter(index => index >= 0);
  let from = '';
  if (used.length === rows.length) from = t('from all %s', word);
  else if (used.length > 0) {
    const first = xLabels[used[0]];
    const last = xLabels[used[used.length - 1]];
    const span = first === last ? first : `${first}–${last}`;
    from = t('from %s %s (%s %s)', input.xAxisTitle, span, used.length, word);
  }
  const source = from ? `${limits} ${from}` : phase !== undefined ? limits : '';
  const knownParts = [known.center ? t('known center') : '', known.sigma ? t('known σ') : ''].filter(Boolean);
  return [source, ...knownParts].filter(Boolean).join(', ');
}

/** The capability indices of the result (the same in each row of a series), e.g. "Cp 1.40  Cpk 1.36  Pp 1.15  Ppk 1.12". */
function capabilitySummary(input: ChartOptionInput): string | undefined {
  const row = input.rows[input.rows.length - 1];
  if (!row) return undefined;
  const indices = [
    [t('Cp'), num(row.spc_cp)],
    [t('Cpk'), num(row.spc_cpk)],
    [t('Pp'), num(row.spc_pp)],
    [t('Ppk'), num(row.spc_ppk)],
  ].filter((index): index is [string, number] => index[1] !== null);
  return indices.length > 0 ? indices.map(([name, value]) => `${name} ${value.toFixed(2)}`).join('  ') : undefined;
}

/**
 * One line with the limits: for each drawn panel the center line, then the LCL and UCL in brackets; the process sigma
 * the limits use; the capability, with a spec limit; and where the limits come from. With different subgroup sizes the limits differ by subgroup: the
 * line gives those of the most frequent size.
 */
function limitsSummary(input: ChartOptionInput, lower: PanelSpec | undefined): string | undefined {
  const { spec } = input;
  const { row, n, sizesVary } = summaryRow(input);
  if (!row) return undefined;
  // a panel without limits in that row (e.g. the first moving range) is left out
  const panels = (lower ? [spec.upper, lower] : [spec.upper]).filter(
    panel => num(row[`${panel.column}_cl`]) !== null,
  );
  const parts = panels.map(panel => {
    const value = (suffix: string) => summaryNumber(input, panel, num(row[`${panel.column}${suffix}`]));
    return `${panel.symbol ?? panel.name} ${value('_cl')} [${value('_lcl')}, ${value('_ucl')}]`;
  });
  if (sizesVary && n !== undefined) parts[parts.length - 1] += ` ${t('at n = %s', n)}`;
  const cl = num(row[`${spec.upper.column}_cl`]);
  const ucl = num(row[`${spec.upper.column}_ucl`]);
  if (spec.sigmaHat && cl !== null && ucl !== null) {
    const sigma = ((ucl - cl) / 3) * (spec.sigmaHat === 'averages' ? Math.sqrt(n ?? 1) : 1);
    parts.push(`σ̂ ${summaryNumber(input, spec.upper, sigma)}`);
  }
  const capability = capabilitySummary(input);
  if (capability) parts.push(capability);
  const source = limitsSource(input);
  if (source) parts.push(source);
  return parts.join('   ');
}

/**
 * The complete ECharts option for a control chart: the upper panel (individual values, subgroup averages or
 * proportions) and, when the chart has one and it is shown, the lower dispersion panel (moving ranges or ranges) below
 * it, sharing x positions, tooltip and zoom.
 */
export default function buildControlChartOption(input: ChartOptionInput): EChartsCoreOption {
  const { rows, palette, display, spec } = input;
  const lower = display.showLower ? spec.lower : undefined;
  const compact = input.width < COMPACT_WIDTH;
  const panels = lower ? [spec.upper, lower] : [spec.upper];
  const endLabels = [
    ...panels.flatMap(panel =>
      ['_ucl', '_cl', '_lcl'].map(
        suffix =>
          `${t('UCL')} ${valueFormatter(input, panel)(lastValue(rows.map(row => num(row[`${panel.column}${suffix}`]))), true)}`,
      ),
    ),
    ...specColumnsIn(rows).map(
      ({ column, name }) => `${name} ${valueFormatter(input, spec.upper)(lastValue(rows.map(row => num(row[column]))), true)}`,
    ),
  ];
  const margin = margins(input, endLabels);
  const summary = compact || !display.showSummary ? undefined : limitsSummary(input, lower);
  // the warning and the limits summary each get a line above the plot
  const lines = (input.warning ? 1 : 0) + (summary ? 1 : 0);
  const layout = { ...margin, top: margin.top + lines * LINE_HEIGHT };

  const usable = Math.max(input.height - layout.top - layout.bottom - (lower ? layout.gap : 0), 60);
  const upperHeight = lower ? Math.round((usable * display.upperShare) / 100) : usable;
  const grids = [{ top: layout.top, height: upperHeight, left: layout.left, right: layout.right }];
  if (lower) {
    grids.push({ top: layout.top + upperHeight + layout.gap, height: usable - upperHeight, left: layout.left, right: layout.right });
  }
  const axes = grids.map((_, index) => index);
  const lastAxis = axes.length - 1;
  const axisCommon = {
    axisLine: { lineStyle: { color: palette.split } },
    axisLabel: { color: palette.textSecondary },
    splitLine: { lineStyle: { color: palette.split } },
  };

  const baseline = rows.map(row => bool(row.spc_baseline));
  const lowerBaseline = lower?.pairedBaseline
    ? baseline.map((flag, index) => index > 0 && flag && baseline[index - 1])
    : baseline;

  // hidden 0-1 axes for the baseline bands come after the value axes, one per panel; the bands are listed after the
  // data series (z keeps them behind) because the zoom slider previews the first series on its axis
  const bandAxis = (index: number) => grids.length + index;
  const phases = [
    phaseSeries(input, 0),
    eventSeries(input, 0),
    ...(lower ? [phaseSeries(input, 1), eventSeries(input, 1)] : []),
  ].filter(
    (phase): phase is CustomSeriesOption => phase !== undefined,
  );
  const series: (LineSeriesOption | BarSeriesOption | CustomSeriesOption)[] = [
    dataSeries(spec.upper, 0, input, true),
    ...panelLines(spec.upper, 0, input, !compact),
    ...zoneLines(input),
    ...specLines(input, !compact),
  ];
  if (display.shadeBaseline) series.push(baselineBand(baseline, 0, bandAxis(0), palette.baseline));
  if (lower) {
    series.push(dataSeries(lower, 1, input, Boolean(lower.markExcluded)), ...panelLines(lower, 1, input, !compact));
    if (display.shadeBaseline) series.push(baselineBand(lowerBaseline, 1, bandAxis(1), palette.baseline));
  }

  return {
    animation: false,
    textStyle: { color: palette.text, fontFamily: palette.fontFamily },
    grid: grids,
    xAxis: axes.map(index => ({
      ...axisCommon,
      type: 'category',
      gridIndex: index,
      data: input.xLabels,
      boundaryGap: true,
      axisLabel: { ...axisCommon.axisLabel, show: index === lastAxis, hideOverlap: true },
      axisTick: { show: index === lastAxis, alignWithLabel: true },
      name: index === lastAxis && !compact ? input.xAxisTitle : '',
      nameLocation: 'middle',
      nameGap: 28,
      nameTextStyle: { color: palette.textSecondary },
    })),
    yAxis: [
      ...panels.map((panel, index) => ({
        ...axisCommon,
        axisLabel: {
          ...axisCommon.axisLabel,
          // a fixed range that grew to the data ends on an uneven value, close to the last regular tick
          hideOverlap: true,
          ...((panel.percent || input.numberFormat) && {
            formatter: (value: number) => valueFormatter(input, panel)(value),
          }),
        },
        type: 'value',
        gridIndex: index,
        scale: index === 0,
        ...(index === 0 ? yRange(display) : { min: 0 }),
        name: compact ? '' : axisTitle(input, panel, index === 0 ? input.yAxisTitle : input.lowerAxisTitle),
        nameLocation: 'middle',
        nameGap: 48,
        nameTextStyle: { color: palette.textSecondary },
      })),
      ...axes.map(index => ({ type: 'value', gridIndex: index, min: 0, max: 1, show: false })),
    ],
    axisPointer: { link: [{ xAxisIndex: 'all' }], lineStyle: { color: palette.textSecondary } },
    tooltip: {
      trigger: 'axis',
      backgroundColor: palette.background,
      borderColor: palette.split,
      textStyle: { color: palette.text },
      // long lists of a subgroup's values wrap instead of widening the tooltip past the chart
      extraCssText: 'max-width: 480px; white-space: normal; overflow-wrap: anywhere;',
      formatter: tooltipFormatter(input, Boolean(lower)),
    },
    dataZoom: [
      { type: 'inside', xAxisIndex: axes },
      ...(compact
        ? []
        : [{ type: 'slider', xAxisIndex: axes, height: LAYOUT.zoomHeight, bottom: 6, textStyle: { color: palette.textSecondary } }]),
    ],
    title: titles(input, summary),
    series: [...series, ...phases],
  };
}
