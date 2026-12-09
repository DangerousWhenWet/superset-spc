import { GenericDataType } from '@apache-superset/core/common';
import { t } from '@apache-superset/core/translation';
import {
  ChartProps,
  createSmartDateDetailedFormatter,
  getColumnLabel,
  getNumberFormatter,
  QueryFormColumn,
} from '@superset-ui/core';
import { SharedFormData, SpcChartProps, SpcRow } from '../types';
import buildControlChartOption, { ChartPalette, ChartSpec, format, TooltipDetail } from './controlChartOption';
import { titleFromRows } from './axisTitle';
import { drillFilters } from './drill';
import { flagColumns, parseNumber } from './options';
import { LIST_SEPARATOR, MAX_LISTED, TooltipField, tooltipFields } from './tooltip';

/** Display controls as transformProps receives them (camelCased; absent on charts saved before a control existed). */
interface DisplayFormData {
  rowLimit?: number | string;
  timeGrainSqla?: string;
  xPanelShare?: number;
  shadeBaseline?: boolean;
  showZones?: boolean;
  showRuleNumbers?: boolean;
  showLimitsSummary?: boolean;
  lsl?: number | string | null;
  usl?: number | string | null;
  xAxisTitle?: string | null;
  yAxisTitle?: string | null;
  lowerAxisTitle?: string | null;
  numberFormat?: string | null;
  unit?: string | null;
  yAxisMin?: number | string | null;
  yAxisMax?: number | string | null;
}

function text(value: string | null | undefined): string | undefined {
  const trimmed = (value ?? '').trim();
  return trimmed === '' ? undefined : trimmed;
}

/** Which known values the limits use (the Known center, Known sigma and Known proportion controls). */
function knownValues(formData: SharedFormData & Record<string, unknown>) {
  return {
    center: parseNumber(formData.known_center) !== undefined,
    sigma: parseNumber(formData.known_sigma) !== undefined,
    p: parseNumber(formData.known_p) !== undefined,
  };
}

/**
 * The name of what the chart measures: the one value of the "Y-axis title from column" column in the result, else
 * `fallback` (the value column's name). The charts name their panels from it, e.g. "Average <name>".
 */
export function measureName(chartProps: ChartProps, fallback: string, subgroups: boolean): string {
  const rows = (chartProps.queriesData[0]?.data ?? []) as SpcRow[];
  return titleFromRows(chartProps.rawFormData as SharedFormData, rows, subgroups).value ?? fallback;
}

/** Chart colors from the Superset (Ant Design) theme tokens. */
export function paletteFromTheme(theme: ChartProps['theme']): ChartPalette {
  return {
    text: theme.colorText,
    textSecondary: theme.colorTextSecondary,
    background: theme.colorBgContainer,
    split: theme.colorSplit,
    limit: theme.colorError,
    signal: theme.colorWarning,
    baseline: theme.colorPrimaryBg,
    spec: theme.colorPrimary,
    zone: theme.colorBorder,
    fontFamily: theme.fontFamily,
  };
}

// Full dates (with the time when there is one) suit category labels and tooltips better than tick-style smart dates.
// Built directly rather than looked up by id, so it does not depend on the app having registered its formatters.
export const formatTime = createSmartDateDetailedFormatter();

/** Category labels for the x values; timestamps (epoch milliseconds in the response) as smart dates. */
function xLabels(rows: SpcRow[], xLabel: string, temporal: boolean): string[] {
  return rows.map(row => {
    const value = row[xLabel];
    if (value === null || value === undefined) return '';
    return temporal && typeof value === 'number' ? formatTime(new Date(value)) : String(value);
  });
}

/** How a tooltip field's value is shown: dates as dates, numbers as numbers, long lists shortened. */
export function detailFormatter(field: TooltipField, temporal: boolean): TooltipDetail['format'] {
  return value => {
    if (value === null || value === undefined || value === '') return '–';
    if (typeof value === 'number') return temporal ? formatTime(new Date(value)) : format(value);
    const text = String(value);
    if (!field.list) return text;
    const items = text.split(LIST_SEPARATOR);
    if (items.length <= MAX_LISTED) return text;
    return t('%s and %s more', items.slice(0, MAX_LISTED).join(LIST_SEPARATOR), items.length - MAX_LISTED);
  };
}

/**
 * Chart props for any SPC chart: rows from the operation's result, x labels, display settings from the controls, and
 * colors from the theme. `showLower` is the chart's own lower-panel toggle (absent counts as shown).
 */
export function controlChartProps(
  chartProps: ChartProps,
  spec: ChartSpec,
  xColumn: QueryFormColumn | undefined,
  showLower: boolean | undefined,
): SpcChartProps {
  const { width, height, formData, queriesData, theme, hooks } = chartProps;
  const display = formData as DisplayFormData;
  const query = queriesData[0] ?? {};
  const rows = (query.data ?? []) as SpcRow[];
  const xLabel = xColumn ? getColumnLabel(xColumn) : '';
  const colnames: string[] = query.colnames ?? [];
  const coltypes: GenericDataType[] = query.coltypes ?? [];
  const isTemporal = (label: string) => coltypes[colnames.indexOf(label)] === GenericDataType.Temporal;
  const temporal = isTemporal(xLabel);
  const rowLimit = parseNumber(display.rowLimit);
  // the tooltip fields as buildQuery made them, from the form data in its original (snake_case) form
  const rawFormData = chartProps.rawFormData as SharedFormData & Record<string, unknown>;
  const grouped = [xLabel, ...flagColumns(rawFormData).map(column => getColumnLabel(column))];
  const details = tooltipFields(rawFormData, Boolean(spec.subgroups), xLabel, grouped).map(field => ({
    key: field.key,
    label: field.key,
    format: detailFormatter(field, isTemporal(field.key)),
  }));

  const labels = xLabels(rows, xLabel, temporal);
  const numberFormat = text(display.numberFormat);
  // only the subgroup charts group by a time grain; the grain selects all rows of the point's time bucket
  const timeGrain = spec.subgroups && temporal ? display.timeGrainSqla : undefined;

  return {
    width,
    height,
    onContextMenu: hooks?.onContextMenu,
    pointFilters: index => drillFilters(xColumn, rows[index]?.[xLabel], labels[index] ?? '', timeGrain),
    echartOptions: buildControlChartOption({
      spec,
      rows,
      xLabels: labels,
      details,
      xAxisTitle: text(display.xAxisTitle) ?? xLabel,
      yAxisTitle: text(display.yAxisTitle),
      lowerAxisTitle: text(display.lowerAxisTitle),
      numberFormat: numberFormat ? getNumberFormatter(numberFormat) : undefined,
      unit: text(display.unit),
      warning: titleFromRows(rawFormData, rows, Boolean(spec.subgroups)).warning,
      known: knownValues(rawFormData),
      width,
      height,
      display: {
        showLower: showLower !== false,
        upperShare: display.xPanelShare ?? 60,
        shadeBaseline: display.shadeBaseline !== false,
        showZones: display.showZones === true,
        showRuleNumbers: display.showRuleNumbers !== false,
        showSummary: display.showLimitsSummary !== false,
        lsl: parseNumber(display.lsl),
        usl: parseNumber(display.usl),
        yMin: parseNumber(display.yAxisMin),
        yMax: parseNumber(display.yAxisMax),
      },
      palette: paletteFromTheme(theme),
      truncatedAt: rowLimit !== undefined && rows.length >= rowLimit ? rowLimit : undefined,
    }),
  };
}
