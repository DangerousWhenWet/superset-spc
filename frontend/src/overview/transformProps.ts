import { GenericDataType } from '@apache-superset/core/common';
import { t } from '@apache-superset/core/translation';
import { ChartProps, DataMask, getColumnLabel, getNumberFormatter, QueryFormColumn } from '@superset-ui/core';
import { format } from '../shared/controlChartOption';
import { parseNumber } from '../shared/options';
import { formatTime, paletteFromTheme } from '../shared/transform';
import { SpcOverviewFormData } from '../types';
import { DEFAULT_RECENT } from './buildQuery';
import { OverviewRow, OverviewStatus, SpcOverviewProps } from './types';

type Cell = string | number | boolean | null | undefined | unknown[];
type ResultRow = Record<string, Cell>;

const num = (value: Cell): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const STATUSES: OverviewStatus[] = ['signal', 'in_control', 'no_limits'];

function overviewRow(row: ResultRow, seriesLabel: string, formatX: (value: Cell) => string): OverviewRow {
  const value = row[seriesLabel];
  const status = STATUSES.includes(row.spc_status as OverviewStatus) ? (row.spc_status as OverviewStatus) : 'no_limits';
  const list = <T,>(cell: Cell, item: (entry: unknown) => T): T[] => (Array.isArray(cell) ? cell.map(item) : []);
  return {
    value: Array.isArray(value) || value === undefined ? null : value,
    name: value === null || value === undefined ? t('(empty)') : String(value),
    status,
    signals: num(row.spc_signals) ?? 0,
    rules: typeof row.spc_rules === 'string' ? row.spc_rules : '',
    note: typeof row.spc_note === 'string' ? row.spc_note : '',
    points: num(row.spc_points) ?? 0,
    lastX: formatX(row.spc_last_x),
    latest: num(row.spc_latest),
    center: num(row.spc_center),
    lcl: num(row.spc_lcl),
    ucl: num(row.spc_ucl),
    cpk: num(row.spc_cpk),
    trend: list(row.spc_trend, entry => (typeof entry === 'number' ? entry : null)),
    trendSignal: list(row.spc_trend_signal, entry => entry === true),
    trendBaseline: list(row.spc_trend_baseline, entry => entry === true),
  };
}

/** Chart props from the `spc_overview` result: one row per series; form data arrives camelCased here. */
export default function transformProps(chartProps: ChartProps): SpcOverviewProps {
  const { width, height, queriesData, theme, hooks, filterState, emitCrossFilters } = chartProps;
  const formData = chartProps.rawFormData as SpcOverviewFormData;
  const query = queriesData[0] ?? {};
  const seriesColumn = formData.series_column as QueryFormColumn | undefined;
  const seriesLabel = seriesColumn ? getColumnLabel(seriesColumn) : '';
  const colnames: string[] = query.colnames ?? [];
  const coltypes: GenericDataType[] = query.coltypes ?? [];
  // the latest x is a timestamp (epoch milliseconds in the response) when the x column is temporal
  const temporal = coltypes[colnames.indexOf('spc_last_x')] === GenericDataType.Temporal;
  const formatX = (value: Cell) => {
    if (value === null || value === undefined || Array.isArray(value)) return '';
    return temporal && typeof value === 'number' ? formatTime(new Date(value)) : String(value);
  };
  const allRows = ((query.data ?? []) as ResultRow[]).map(row => overviewRow(row, seriesLabel, formatX));
  const rows = formData.only_signals ? allRows.filter(row => row.status === 'signal') : allRows;

  const numberFormat = (formData.number_format ?? '').trim();
  const formatter = numberFormat ? getNumberFormatter(numberFormat) : undefined;
  const rowLimit = parseNumber(formData.row_limit);
  const shown = allRows.reduce((sum, row) => sum + row.points, 0);
  const note =
    rowLimit !== undefined && shown >= rowLimit
      ? t('The row limit (%s) leaves out the oldest points.', rowLimit)
      : undefined;
  const recent = parseNumber(formData.recent_points);
  const selected = ((filterState?.selectedValues as OverviewRow['value'][] | undefined) ?? []).filter(
    value => value !== undefined,
  );

  const crossFilter = (row: OverviewRow): DataMask =>
    seriesColumn && !selected.includes(row.value)
      ? {
          extraFormData: {
            filters: [
              row.value === null
                ? { col: seriesColumn, op: 'IS NULL' }
                : { col: seriesColumn, op: 'IN', val: [row.value as string | number | boolean] },
            ],
          },
          filterState: { value: [row.value], selectedValues: [row.value], label: row.name },
        }
      : { extraFormData: { filters: [] }, filterState: { value: null, selectedValues: null } };

  return {
    width,
    height,
    rows,
    seriesLabel,
    recent: recent !== undefined && recent >= 1 ? Math.trunc(recent) : DEFAULT_RECENT,
    showCpk: Boolean(formData.lsl_column || formData.usl_column) && colnames.includes('spc_cpk'),
    note,
    formatValue: value => (value === null ? '–' : formatter ? formatter(value) : format(value)),
    palette: paletteFromTheme(theme),
    selected,
    crossFilter,
    setDataMask: emitCrossFilters ? hooks?.setDataMask : undefined,
    onContextMenu: hooks?.onContextMenu,
    drillFilters: row =>
      seriesColumn && row.value !== null
        ? [{ col: seriesColumn, op: '==', val: row.value, formattedVal: row.name }]
        : [],
  };
}
