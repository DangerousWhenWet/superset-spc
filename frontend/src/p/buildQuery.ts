import { buildQueryContext, getMetricLabel, QueryFormColumn, QueryFormMetric } from '@superset-ui/core';
import { checkedRules, flagColumns, parseNumber, sharedOperationOptions, uniqueColumns } from '../shared/options';
import { subgroupColumn } from '../shared/subgroup';
import { SPC_P_OPERATION, SpcPFormData, SpcPOperationOptions, toPostProcessingRule } from '../types';

export function operationOptions(
  formData: SpcPFormData,
  subgroup: QueryFormColumn,
  nonconforming: QueryFormMetric,
  inspected: QueryFormMetric,
): SpcPOperationOptions {
  const p = parseNumber(formData.known_p);
  return {
    nonconforming: getMetricLabel(nonconforming),
    inspected: getMetricLabel(inspected),
    ...sharedOperationOptions(formData, subgroup),
    rules: checkedRules(formData, 'p'),
    ...(p !== undefined && { p }),
  };
}

/**
 * One row per subgroup, newest first, limited to the latest `row_limit` subgroups: the database counts the
 * nonconforming and inspected items per subgroup (the two metrics), and the backend `spc_p` operation re-sorts the
 * subgroups and computes the proportions, limits and signals.
 */
export default function buildQuery(formData: SpcPFormData) {
  const { x_axis: xAxis, nonconforming_metric: nonconforming, inspected_metric: inspected } = formData;
  const subgroup = xAxis ? subgroupColumn(xAxis, formData.time_grain_sqla) : undefined;
  return buildQueryContext(formData, baseQueryObject => [
    {
      ...baseQueryObject,
      columns: uniqueColumns([subgroup, ...flagColumns(formData)]),
      metrics: [nonconforming, inspected].filter((metric): metric is QueryFormMetric => Boolean(metric)),
      orderby: subgroup ? [[subgroup, false]] : [],
      post_processing:
        subgroup && nonconforming && inspected
          ? [
              toPostProcessingRule({
                operation: SPC_P_OPERATION,
                options: operationOptions(formData, subgroup, nonconforming, inspected),
              }),
            ]
          : [],
    },
  ]);
}
