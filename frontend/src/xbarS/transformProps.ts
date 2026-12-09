import { t } from '@apache-superset/core/translation';
import { ChartProps, getColumnLabel, QueryFormColumn } from '@superset-ui/core';
import { controlChartProps, measureName } from '../shared/transform';
import { SpcChartProps } from '../types';

/** Chart props from the `spc_xbar_s` result; form data arrives camelCased here (xAxis, showS). */
export default function transformProps(chartProps: ChartProps): SpcChartProps {
  const { xAxis, valueColumn, showS } = chartProps.formData as {
    xAxis?: QueryFormColumn;
    valueColumn?: QueryFormColumn;
    showS?: boolean;
  };
  const valueLabel = measureName(chartProps, valueColumn ? getColumnLabel(valueColumn) : '', true);
  const spec = {
    upper: {
      column: 'spc_xbar',
      name: valueLabel ? t('Average %s', valueLabel) : t('Average'),
      markExcluded: true,
      symbol: 'X̄',
    },
    lower: { column: 'spc_s', name: t('Standard deviation'), markExcluded: true, symbol: 's' },
    showSize: true,
    subgroups: true,
    pointsWord: t('subgroups'),
    sigmaHat: 'averages' as const,
  };
  return controlChartProps(chartProps, spec, xAxis, showS);
}
