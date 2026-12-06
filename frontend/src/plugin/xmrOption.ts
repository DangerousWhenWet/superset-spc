import type { EChartsCoreOption } from 'echarts/core';
import type { BarSeriesOption, LineSeriesOption } from 'echarts/charts';
import { t } from '@apache-superset/core/translation';
import { SpcXmrRow } from '../types';

/** Colors for the chart, taken from the Superset theme so light and dark mode both work. */
export interface XmrPalette {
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

export interface XmrDisplay {
  showMr: boolean;
  xPanelShare: number;
  shadeBaseline: boolean;
  showZones: boolean;
  lsl?: number;
  usl?: number;
}

export interface XmrOptionInput {
  rows: SpcXmrRow[];
  xLabels: string[];
  valueLabel: string;
  xAxisTitle: string;
  height: number;
  display: XmrDisplay;
  palette: XmrPalette;
  truncatedAt?: number;
}

/** Plain-language names of the signals, for tooltips. */
export const SIGNAL_NAMES: Record<string, string> = {
  spc_x_rule_1: t('Rule 1: beyond the control limits'),
  spc_x_rule_2: t('Rule 2: 2 of 3 beyond 2 sigma, same side'),
  spc_x_rule_3: t('Rule 3: 4 of 5 beyond 1 sigma, same side'),
  spc_x_rule_4: t('Rule 4: 8 in a row on one side of the center line'),
  spc_mr_rule_1: t('Moving range above its upper limit'),
};

const LAYOUT = { top: 28, gap: 34, bottom: 64, left: 64, right: 96, zoomHeight: 18 };

function num(value: SpcXmrRow[string]): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function bool(value: SpcXmrRow[string]): boolean {
  return value === true;
}

function signalsOf(row: SpcXmrRow, prefix: 'spc_x_rule_' | 'spc_mr_rule_'): string[] {
  return Object.keys(row).filter(key => key.startsWith(prefix) && row[key] === true);
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`);
}

function format(value: number | null): string {
  if (value === null) return '–';
  // five significant digits, without trailing zeros (0.85, not 0.85000)
  return Math.abs(value) >= 1000 || Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(5)));
}

/** A line drawn from a per-row column (limits may vary from point to point), labelled at its right end. */
function limitLine(
  name: string,
  values: (number | null)[],
  axis: number,
  color: string,
  dashed: boolean,
  labelled = true,
): LineSeriesOption {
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
      ? { show: true, formatter: ({ value }) => `${name} ${format(num(value as number))}`, color, fontSize: 11 }
      : { show: false },
  };
}

function pointStyle(row: SpcXmrRow, prefix: 'spc_x_rule_' | 'spc_mr_rule_', excluded: boolean, palette: XmrPalette) {
  const beyond = bool(row[`${prefix}1`]);
  const other = signalsOf(row, prefix).some(key => !key.endsWith('_1'));
  const color = beyond ? palette.limit : other ? palette.signal : palette.text;
  return {
    symbolSize: beyond || other ? 9 : 5,
    itemStyle: excluded
      ? { color: palette.background, borderColor: color, borderWidth: 2 }
      : { color, borderColor: color, borderWidth: 1 },
  };
}

function dataSeries(
  name: string,
  rows: SpcXmrRow[],
  column: 'spc_x' | 'spc_mr',
  axis: number,
  input: XmrOptionInput,
): LineSeriesOption {
  const { palette } = input;
  const prefix = column === 'spc_x' ? 'spc_x_rule_' : 'spc_mr_rule_';
  return {
    type: 'line',
    name,
    xAxisIndex: axis,
    yAxisIndex: axis,
    z: 3,
    showAllSymbol: true,
    symbol: 'circle',
    connectNulls: false,
    lineStyle: { color: palette.text, width: 1.5 },
    data: rows.map(row => ({
      value: num(row[column]),
      ...pointStyle(row, prefix, column === 'spc_x' && bool(row.spc_excluded), palette),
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

function specLines(input: XmrOptionInput): LineSeriesOption[] {
  const { lsl, usl } = input.display;
  const specs = [
    [t('LSL'), lsl],
    [t('USL'), usl],
  ].filter((spec): spec is [string, number] => typeof spec[1] === 'number');
  return specs.map(([name, value]) =>
    limitLine(name, input.rows.map(() => value), 0, input.palette.spec, true),
  ).map(series => ({ ...series, lineStyle: { ...series.lineStyle, type: [2, 3] } }));
}

function zoneLines(input: XmrOptionInput): LineSeriesOption[] {
  if (!input.display.showZones) return [];
  return [1, 2].flatMap(k =>
    [1, -1].map(sign =>
      limitLine(
        `${sign > 0 ? '+' : '−'}${k}σ`,
        input.rows.map(row => {
          const cl = num(row.spc_x_cl);
          const ucl = num(row.spc_x_ucl);
          return cl === null || ucl === null ? null : cl + (sign * k * (ucl - cl)) / 3;
        }),
        0,
        input.palette.zone,
        true,
        false,
      ),
    ),
  );
}

function tooltipFormatter(input: XmrOptionInput) {
  return (params: unknown) => {
    const first = (Array.isArray(params) ? params[0] : params) as { dataIndex?: number } | undefined;
    const index = first?.dataIndex;
    const row = index === undefined ? undefined : input.rows[index];
    if (index === undefined || !row) return '';
    const lines = [
      `<b>${escapeHtml(input.xLabels[index])}</b>`,
      `${escapeHtml(input.valueLabel)}: <b>${format(num(row.spc_x))}</b>`,
      `${t('CL')} ${format(num(row.spc_x_cl))} · ${t('UCL')} ${format(num(row.spc_x_ucl))} · ${t('LCL')} ${format(num(row.spc_x_lcl))}`,
    ];
    if (input.display.showMr) {
      lines.push(`${t('Moving range')}: ${format(num(row.spc_mr))} (${t('UCL')} ${format(num(row.spc_mr_ucl))})`);
    }
    if (bool(row.spc_excluded)) lines.push(`<i>${t('Excluded from the limit calculation')}</i>`);
    const signals = [...signalsOf(row, 'spc_x_rule_'), ...signalsOf(row, 'spc_mr_rule_')];
    signals.forEach(key => lines.push(`<span style="color:${input.palette.limit}">● ${SIGNAL_NAMES[key] ?? key}</span>`));
    return lines.join('<br/>');
  };
}

/** The complete ECharts option for an XmR chart: X panel on top, optional mR panel below, sharing x positions. */
export default function buildXmrOption(input: XmrOptionInput): EChartsCoreOption {
  const { rows, palette, display } = input;
  const { showMr } = display;
  const usable = Math.max(input.height - LAYOUT.top - LAYOUT.bottom - (showMr ? LAYOUT.gap : 0), 60);
  const xHeight = showMr ? Math.round((usable * display.xPanelShare) / 100) : usable;
  const grids = [{ top: LAYOUT.top, height: xHeight, left: LAYOUT.left, right: LAYOUT.right }];
  if (showMr) {
    grids.push({ top: LAYOUT.top + xHeight + LAYOUT.gap, height: usable - xHeight, left: LAYOUT.left, right: LAYOUT.right });
  }
  const axes = grids.map((_, index) => index);
  const lastAxis = axes.length - 1;
  const axisCommon = {
    axisLine: { lineStyle: { color: palette.split } },
    axisLabel: { color: palette.textSecondary },
    splitLine: { lineStyle: { color: palette.split } },
  };

  const baseline = rows.map(row => bool(row.spc_baseline));
  const mrBaseline = baseline.map((flag, index) => index > 0 && flag && baseline[index - 1]);
  const column = (name: string) => rows.map(row => num(row[name]));

  // hidden 0-1 axes for the baseline bands come after the value axes, one per panel; the bands are listed after the
  // data series (z keeps them behind) because the zoom slider previews the first series on its axis
  const bandAxis = (index: number) => grids.length + index;
  const series: (LineSeriesOption | BarSeriesOption)[] = [
    dataSeries(input.valueLabel || t('X'), rows, 'spc_x', 0, input),
    limitLine(t('UCL'), column('spc_x_ucl'), 0, palette.limit, true),
    limitLine(t('CL'), column('spc_x_cl'), 0, palette.textSecondary, false),
    limitLine(t('LCL'), column('spc_x_lcl'), 0, palette.limit, true),
    ...zoneLines(input),
    ...specLines(input),
  ];
  if (display.shadeBaseline) series.push(baselineBand(baseline, 0, bandAxis(0), palette.baseline));
  if (showMr) {
    series.push(
      dataSeries(t('Moving range'), rows, 'spc_mr', 1, input),
      limitLine(t('UCL'), column('spc_mr_ucl'), 1, palette.limit, true),
      limitLine(t('CL'), column('spc_mr_cl'), 1, palette.textSecondary, false),
      limitLine(t('LCL'), column('spc_mr_lcl'), 1, palette.limit, true),
    );
    if (display.shadeBaseline) series.push(baselineBand(mrBaseline, 1, bandAxis(1), palette.baseline));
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
      name: index === lastAxis ? input.xAxisTitle : '',
      nameLocation: 'middle',
      nameGap: 28,
      nameTextStyle: { color: palette.textSecondary },
    })),
    yAxis: [
      ...axes.map(index => ({
        ...axisCommon,
        type: 'value',
        gridIndex: index,
        scale: index === 0,
        min: index === 0 ? undefined : 0,
        name: index === 0 ? input.valueLabel : t('Moving range'),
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
      formatter: tooltipFormatter(input),
    },
    dataZoom: [
      { type: 'inside', xAxisIndex: axes },
      { type: 'slider', xAxisIndex: axes, height: LAYOUT.zoomHeight, bottom: 6, textStyle: { color: palette.textSecondary } },
    ],
    title: input.truncatedAt
      ? {
          text: '',
          subtext: t('Showing the latest %s points', input.truncatedAt),
          right: 8,
          top: 0,
          subtextStyle: { color: palette.textSecondary, fontSize: 11 },
        }
      : undefined,
    series,
  };
}
