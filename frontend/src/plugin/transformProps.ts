import { ChartProps, getColumnLabel, QueryFormColumn } from '@superset-ui/core';
import { SpcXmrChartProps, SpcXmrRow } from '../types';

/** Chart props from the `spc_xmr` result; form data arrives camelCased here (xColumn, rowLimit). */
export default function transformProps(chartProps: ChartProps): SpcXmrChartProps {
  const { width, height, formData, queriesData } = chartProps;
  const { xColumn, valueColumn, rowLimit } = formData as {
    xColumn?: QueryFormColumn;
    valueColumn?: QueryFormColumn;
    rowLimit?: number;
  };
  const rows = (queriesData[0]?.data ?? []) as SpcXmrRow[];
  return {
    width,
    height,
    rows,
    xLabel: xColumn ? getColumnLabel(xColumn) : '',
    valueLabel: valueColumn ? getColumnLabel(valueColumn) : '',
    rowLimit: rowLimit ? Number(rowLimit) : undefined,
  };
}
