import { t } from '@apache-superset/core/translation';
import { ChartProps, getColumnLabel, QueryFormColumn } from '@superset-ui/core';
import { controlChartProps } from '../shared/transform';
import { SpcChartProps } from '../types';

/** Chart props from the `spc_xmr` result; form data arrives camelCased here (xColumn, showMr). */
export default function transformProps(chartProps: ChartProps): SpcChartProps {
  const { xColumn, valueColumn, showMr } = chartProps.formData as {
    xColumn?: QueryFormColumn;
    valueColumn?: QueryFormColumn;
    showMr?: boolean;
  };
  const valueLabel = valueColumn ? getColumnLabel(valueColumn) : '';
  const spec = {
    upper: { column: 'spc_x', name: valueLabel || t('X'), markExcluded: true },
    // a moving range spans two points: it is part of the baseline only when both are
    lower: { column: 'spc_mr', name: t('Moving range'), pairedBaseline: true },
  };
  return controlChartProps(chartProps, spec, xColumn, showMr);
}
