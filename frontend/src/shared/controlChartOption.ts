import type { EChartsCoreOption } from 'echarts/core';
import type { BarSeriesOption, LineSeriesOption } from 'echarts/charts';
import { t } from '@apache-superset/core/translation';
import { SpcRow } from '../types';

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
  lsl?: number;
  usl?: number;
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

/** A line drawn from a per-row column (limits may vary from point to point), labelled at its right end. */
function limitLine(
  name: string,
  values: (number | null)[],
  axis: number,
  style: { color: string; dashed: boolean; labelled: boolean; percent?: boolean },
): LineSeriesOption {
  const { color, dashed, labelled, percent } = style;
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
    endLabel: labelled
      ? { show: true, formatter: ({ value }) => `${name} ${format(num(value as number), percent)}`, color, fontSize: 11 }
      : { show: false },
  };
}

function pointStyle(row: SpcRow, panel: PanelSpec, excluded: boolean, palette: ChartPalette) {
  const signals = signalsOf(row, panel);
  const beyond = signals.includes(1);
  const other = signals.some(rule => rule !== 1);
  const color = beyond ? palette.limit : other ? palette.signal : palette.text;
  return {
    symbolSize: beyond || other ? 9 : 5,
    itemStyle: excluded
      ? { color: palette.background, borderColor: color, borderWidth: 2 }
      : { color, borderColor: color, borderWidth: 1 },
  };
}

function dataSeries(panel: PanelSpec, axis: number, input: ChartOptionInput, markExcluded: boolean): LineSeriesOption {
  const { palette, rows } = input;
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
      ...pointStyle(row, panel, markExcluded && bool(row.spc_excluded), palette),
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

function specLines(input: ChartOptionInput, labelled: boolean): LineSeriesOption[] {
  const { lsl, usl } = input.display;
  const { percent } = input.spec.upper;
  return [
    [t('LSL'), lsl],
    [t('USL'), usl],
  ]
    .filter((spec): spec is [string, number] => typeof spec[1] === 'number')
    .map(([name, value]) =>
      limitLine(name, input.rows.map(() => value), 0, { color: input.palette.spec, dashed: true, labelled, percent }),
    )
    .map(series => ({ ...series, lineStyle: { ...series.lineStyle, type: [2, 3] } }));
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
    const value = (panel: PanelSpec, suffix = '') => format(num(row[`${panel.column}${suffix}`]), panel.percent);
    const lines = [
      `<b>${escapeHtml(input.xLabels[index])}</b>`,
      `${escapeHtml(upper.name)}: <b>${value(upper)}</b>`,
      `${t('CL')} ${value(upper, '_cl')} · ${t('UCL')} ${value(upper, '_ucl')} · ${t('LCL')} ${value(upper, '_lcl')}`,
    ];
    if (input.spec.showSize) lines.push(`${t('n')} = ${format(num(row.spc_n))}`);
    if (lower && showLower) lines.push(`${escapeHtml(lower.name)}: ${value(lower)} (${t('UCL')} ${value(lower, '_ucl')})`);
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
  const { percent } = panel;
  return [
    limitLine(t('UCL'), column('_ucl'), axis, { color: limit, dashed: true, labelled, percent }),
    limitLine(t('CL'), column('_cl'), axis, { color: textSecondary, dashed: false, labelled, percent }),
    limitLine(t('LCL'), column('_lcl'), axis, { color: limit, dashed: true, labelled, percent }),
  ];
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
          `${t('UCL')} ${format(lastValue(rows.map(row => num(row[`${panel.column}${suffix}`]))), panel.percent)}`,
      ),
    ),
    ...[display.lsl, display.usl]
      .filter((value): value is number => typeof value === 'number')
      .map(value => `${t('LSL')} ${format(value, spec.upper.percent)}`),
  ];
  const layout = margins(input, endLabels);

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
  const series: (LineSeriesOption | BarSeriesOption)[] = [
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
          ...(panel.percent && { formatter: (value: number) => format(value, true) }),
        },
        type: 'value',
        gridIndex: index,
        scale: index === 0,
        min: index === 0 ? undefined : 0,
        name: compact ? '' : panel.name,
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
    title: input.truncatedAt
      ? {
          text: '',
          subtext: t('Showing the latest %s %s', input.truncatedAt, spec.pointsWord ?? t('points')),
          right: 8,
          top: 0,
          subtextStyle: { color: palette.textSecondary, fontSize: 11 },
        }
      : undefined,
    series,
  };
}
