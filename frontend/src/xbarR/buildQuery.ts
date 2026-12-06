import {
  AdhocMetric,
  buildQueryContext,
  isPhysicalColumn,
  QueryFormColumn,
} from '@superset-ui/core';
import { checkedRules, flagColumns, parseNumber, sharedOperationOptions, uniqueColumns } from '../shared/options';
import { subgroupColumn } from '../shared/subgroup';
import {
  SigmaMethod,
  SPC_XBAR_R_OPERATION,
  SpcXbarRFormData,
  SpcXbarROperationOptions,
  toPostProcessingRule,
} from '../types';

/** Labels of the per-subgroup aggregates the query computes; `__` keeps them apart from the dataset's own columns. */
export const STATS = { n: '__spc_n', mean: '__spc_mean', min: '__spc_min', max: '__spc_max' };
const AGGREGATES = { n: 'COUNT', mean: 'AVG', min: 'MIN', max: 'MAX' } as const;

/** COUNT, AVG, MIN and MAX of the measured column, per subgroup (SQL metrics for a custom SQL column). */
export function statsMetrics(valueColumn: QueryFormColumn): AdhocMetric[] {
  return (Object.keys(STATS) as (keyof typeof STATS)[]).map(stat =>
    isPhysicalColumn(valueColumn)
      ? {
          expressionType: 'SIMPLE',
          column: { column_name: valueColumn },
          aggregate: AGGREGATES[stat],
          label: STATS[stat],
        }
      : {
          expressionType: 'SQL',
          sqlExpression: `${AGGREGATES[stat]}(${valueColumn.sqlExpression})`,
          label: STATS[stat],
        },
  ) as AdhocMetric[];
}

export function operationOptions(formData: SpcXbarRFormData, subgroup: QueryFormColumn): SpcXbarROperationOptions {
  const center = parseNumber(formData.known_center);
  const sigma = parseNumber(formData.known_sigma);
  const sigmaMethod: SigmaMethod = formData.sigma_method === 'uwave' ? 'uwave' : 'mvlue';
  return {
    stats: STATS,
    ...sharedOperationOptions(formData, subgroup),
    sigma_method: sigmaMethod,
    xbar_rules: checkedRules(formData, 'xbar'),
    r_rules: checkedRules(formData, 'r', [1]),
    ...(center !== undefined && { center }),
    ...(sigma !== undefined && { sigma }),
  };
}

/**
 * One row per subgroup, newest first, limited to the latest `row_limit` subgroups: the database computes each
 * subgroup's size, average, minimum and maximum, and the backend `spc_xbar_r` operation re-sorts the subgroups and
 * computes limits and signals.
 */
export default function buildQuery(formData: SpcXbarRFormData) {
  const { x_axis: xAxis, value_column: valueColumn } = formData;
  const subgroup = xAxis ? subgroupColumn(xAxis, formData.time_grain_sqla) : undefined;
  return buildQueryContext(formData, baseQueryObject => [
    {
      ...baseQueryObject,
      columns: uniqueColumns([subgroup, ...flagColumns(formData)]),
      metrics: valueColumn ? statsMetrics(valueColumn) : [],
      orderby: subgroup ? [[subgroup, false]] : [],
      post_processing:
        subgroup && valueColumn
          ? [toPostProcessingRule({ operation: SPC_XBAR_R_OPERATION, options: operationOptions(formData, subgroup) })]
          : [],
    },
  ]);
}
