import { t } from '@apache-superset/core/translation';
import { ChartProps, getColumnLabel, QueryFormColumn } from '@superset-ui/core';
import { controlChartProps, measureName } from '../shared/transform';
import { SpcChartProps } from '../types';

/** Chart props from the `spc_xmr` result; form data arrives camelCased here (xColumn, showMr). */
export default function transformProps(chartProps: ChartProps): SpcChartProps {
  const { xColumn, valueColumn, showMr } = chartProps.formData as {
    xColumn?: QueryFormColumn;
    valueColumn?: QueryFormColumn;
    showMr?: boolean;
  };
  const valueLabel = measureName(chartProps, valueColumn ? getColumnLabel(valueColumn) : '', false);
  const spec = {
    upper: { column: 'spc_x', name: valueLabel || t('X'), markExcluded: true, symbol: 'X' },
    // a moving range spans two points: it is part of the baseline only when both are
    lower: { column: 'spc_mr', name: t('Moving range'), pairedBaseline: true, symbol: 'mR' },
    sigmaHat: 'individuals' as const,
  };
  return controlChartProps(chartProps, spec, xColumn, showMr);
}
