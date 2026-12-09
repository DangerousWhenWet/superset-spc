import { t } from '@apache-superset/core/translation';
import { ChartProps, getColumnLabel, QueryFormColumn } from '@superset-ui/core';
import { controlChartProps } from '../shared/transform';
import { SpcChartProps } from '../types';

/** Chart props from the `spc_xbar_s` result; form data arrives camelCased here (xAxis, showS). */
export default function transformProps(chartProps: ChartProps): SpcChartProps {
  const { xAxis, valueColumn, showS } = chartProps.formData as {
    xAxis?: QueryFormColumn;
    valueColumn?: QueryFormColumn;
    showS?: boolean;
  };
  const valueLabel = valueColumn ? getColumnLabel(valueColumn) : '';
  const spec = {
    upper: { column: 'spc_xbar', name: valueLabel ? t('Average %s', valueLabel) : t('Average'), markExcluded: true },
    lower: { column: 'spc_s', name: t('Standard deviation'), markExcluded: true },
    showSize: true,
    subgroups: true,
    pointsWord: t('subgroups'),
  };
  return controlChartProps(chartProps, spec, xAxis, showS);
}
