import { t } from '@apache-superset/core/translation';
import { ChartProps, getColumnLabel, QueryFormColumn } from '@superset-ui/core';
import { controlChartProps, measureName } from '../shared/transform';
import { SpcChartProps } from '../types';

/** Chart props from the `spc_xbar_r` result; form data arrives camelCased here (xAxis, showR). */
export default function transformProps(chartProps: ChartProps): SpcChartProps {
  const { xAxis, valueColumn, showR } = chartProps.formData as {
    xAxis?: QueryFormColumn;
    valueColumn?: QueryFormColumn;
    showR?: boolean;
  };
  const valueLabel = measureName(chartProps, valueColumn ? getColumnLabel(valueColumn) : '', true);
  const spec = {
    upper: {
      column: 'spc_xbar',
      name: valueLabel ? t('Average %s', valueLabel) : t('Average'),
      markExcluded: true,
      symbol: 'X̄',
    },
    lower: { column: 'spc_r', name: t('Range'), markExcluded: true, symbol: 'R' },
    showSize: true,
    subgroups: true,
    pointsWord: t('subgroups'),
    sigmaHat: 'averages' as const,
  };
  return controlChartProps(chartProps, spec, xAxis, showR);
}
