import { GenericDataType } from '@apache-superset/core/common';
import {
  ChartProps,
  createSmartDateDetailedFormatter,
  getColumnLabel,
  QueryFormColumn,
} from '@superset-ui/core';
import { SpcXmrChartProps, SpcXmrRow } from '../types';
import { parseNumber } from './buildQuery';
import buildXmrOption, { XmrPalette } from './xmrOption';

/** Display settings as transformProps receives them (camelCased; absent on charts saved before a control existed). */
interface XmrDisplayFormData {
  xColumn?: QueryFormColumn;
  valueColumn?: QueryFormColumn;
  rowLimit?: number | string;
  showMr?: boolean;
  xPanelShare?: number;
  shadeBaseline?: boolean;
  showZones?: boolean;
  lsl?: number | string | null;
  usl?: number | string | null;
}

/** Chart colors from the Superset (Ant Design) theme tokens. */
export function paletteFromTheme(theme: ChartProps['theme']): XmrPalette {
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
const formatTime = createSmartDateDetailedFormatter();

/** Category labels for the x values; timestamps (epoch milliseconds in the response) as smart dates. */
function xLabels(rows: SpcXmrRow[], xLabel: string, temporal: boolean): string[] {
  return rows.map(row => {
    const value = row[xLabel];
    if (value === null || value === undefined) return '';
    return temporal && typeof value === 'number' ? formatTime(new Date(value)) : String(value);
  });
}

export default function transformProps(chartProps: ChartProps): SpcXmrChartProps {
  const { width, height, formData, queriesData, theme } = chartProps;
  const display = formData as XmrDisplayFormData;
  const query = queriesData[0] ?? {};
  const rows = (query.data ?? []) as SpcXmrRow[];
  const xLabel = display.xColumn ? getColumnLabel(display.xColumn) : '';
  const valueLabel = display.valueColumn ? getColumnLabel(display.valueColumn) : '';
  const colnames: string[] = query.colnames ?? [];
  const coltypes: GenericDataType[] = query.coltypes ?? [];
  const temporal = coltypes[colnames.indexOf(xLabel)] === GenericDataType.Temporal;
  const rowLimit = parseNumber(display.rowLimit);

  return {
    width,
    height,
    echartOptions: buildXmrOption({
      rows,
      xLabels: xLabels(rows, xLabel, temporal),
      valueLabel,
      xAxisTitle: xLabel,
      width,
      height,
      display: {
        showMr: display.showMr !== false,
        xPanelShare: display.xPanelShare ?? 60,
        shadeBaseline: display.shadeBaseline !== false,
        showZones: display.showZones === true,
        lsl: parseNumber(display.lsl),
        usl: parseNumber(display.usl),
      },
      palette: paletteFromTheme(theme),
      truncatedAt: rowLimit !== undefined && rows.length >= rowLimit ? rowLimit : undefined,
    }),
  };
}
