import { AdhocMetric, buildQueryContext, QueryFormColumn } from '@superset-ui/core';
import {
  checkedRules,
  flagColumns,
  parseNumber,
  sharedOperationOptions,
  uniqueColumns,
  uniqueMetrics,
} from '../shared/options';
import { aggregateMetrics, phaseMetrics, specMetrics, subgroupColumn, subgroupTooltipFields } from '../shared/subgroup';
import { tooltipMetrics } from '../shared/tooltip';
import { titleMetrics } from '../shared/axisTitle';
import {
  SPC_XBAR_S_OPERATION,
  SpcXbarSFormData,
  SpcXbarSOperationOptions,
  SSigmaMethod,
  toPostProcessingRule,
} from '../types';

/** Labels of the per-subgroup aggregates the query computes; `__` keeps them apart from the dataset's own columns. */
export const STATS = { n: '__spc_n', mean: '__spc_mean', std: '__spc_std' };
const AGGREGATES = { n: 'COUNT', mean: 'AVG', std: 'STDDEV_SAMP' };
const SIGMA_METHODS: SSigmaMethod[] = ['mvlue', 'uwave', 'rmsdf'];

/**
 * COUNT, AVG and STDDEV_SAMP (sample standard deviation) of the measured column, per subgroup. Superset supports
 * STDDEV_SAMP on a dataset column only for the databases it has verified it on (PostgreSQL, MySQL, DuckDB and a few
 * more); on others, a custom SQL column sends STDDEV_SAMP(expression) to the database as written.
 */
export function statsMetrics(valueColumn: QueryFormColumn): AdhocMetric[] {
  return aggregateMetrics(valueColumn, STATS, AGGREGATES);
}

export function operationOptions(formData: SpcXbarSFormData, subgroup: QueryFormColumn): SpcXbarSOperationOptions {
  const center = parseNumber(formData.known_center);
  const sigma = parseNumber(formData.known_sigma);
  const sigmaMethod = SIGMA_METHODS.find(method => method === formData.sigma_method) ?? 'mvlue';
  return {
    stats: STATS,
    ...sharedOperationOptions(formData, subgroup, true),
    sigma_method: sigmaMethod,
    xbar_rules: checkedRules(formData, 'xbar'),
    s_rules: checkedRules(formData, 's', [1]),
    ...(center !== undefined && { center }),
    ...(sigma !== undefined && { sigma }),
  };
}

/**
 * One row per subgroup, newest first, limited to the latest `row_limit` subgroups: the database computes each
 * subgroup's size, average and standard deviation, and the backend `spc_xbar_s` operation re-sorts the subgroups and
 * computes limits and signals.
 */
export default function buildQuery(formData: SpcXbarSFormData) {
  const { x_axis: xAxis, value_column: valueColumn } = formData;
  const subgroup = xAxis ? subgroupColumn(xAxis, formData.time_grain_sqla) : undefined;
  return buildQueryContext(formData, baseQueryObject => [
    {
      ...baseQueryObject,
      columns: uniqueColumns([subgroup, ...flagColumns(formData)]),
      metrics: valueColumn
        ? uniqueMetrics([
            ...statsMetrics(valueColumn),
            ...specMetrics(formData),
            ...phaseMetrics(formData),
            ...(subgroup ? [...tooltipMetrics(subgroupTooltipFields(formData, subgroup)), ...titleMetrics(formData)] : []),
          ])
        : [],
      orderby: subgroup ? [[subgroup, false]] : [],
      post_processing:
        subgroup && valueColumn
          ? [toPostProcessingRule({ operation: SPC_XBAR_S_OPERATION, options: operationOptions(formData, subgroup) })]
          : [],
    },
  ]);
}
