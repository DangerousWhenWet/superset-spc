import { t } from '@apache-superset/core/translation';
import { ChartProps, QueryFormColumn } from '@superset-ui/core';
import { controlChartProps } from '../shared/transform';
import { SpcChartProps } from '../types';

/** Chart props from the `spc_p` result; form data arrives camelCased here (xAxis). */
export default function transformProps(chartProps: ChartProps): SpcChartProps {
  const { xAxis } = chartProps.formData as { xAxis?: QueryFormColumn };
  const spec = {
    upper: { column: 'spc_p', name: t('Proportion nonconforming'), percent: true, markExcluded: true, symbol: 'p̄' },
    showSize: true,
    subgroups: true,
    pointsWord: t('subgroups'),
  };
  return controlChartProps(chartProps, spec, xAxis, false);
}
