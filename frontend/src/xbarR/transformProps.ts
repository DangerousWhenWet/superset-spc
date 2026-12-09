import { t } from '@apache-superset/core/translation';
import { ChartProps, getColumnLabel, QueryFormColumn } from '@superset-ui/core';
import { controlChartProps } from '../shared/transform';
import { SpcChartProps } from '../types';

/** Chart props from the `spc_xbar_r` result; form data arrives camelCased here (xAxis, showR). */
export default function transformProps(chartProps: ChartProps): SpcChartProps {
  const { xAxis, valueColumn, showR } = chartProps.formData as {
    xAxis?: QueryFormColumn;
    valueColumn?: QueryFormColumn;
    showR?: boolean;
  };
  const valueLabel = valueColumn ? getColumnLabel(valueColumn) : '';
  const spec = {
    upper: { column: 'spc_xbar', name: valueLabel ? t('Average %s', valueLabel) : t('Average'), markExcluded: true },
    lower: { column: 'spc_r', name: t('Range'), markExcluded: true },
    showSize: true,
    subgroups: true,
    pointsWord: t('subgroups'),
  };
  return controlChartProps(chartProps, spec, xAxis, showR);
}
