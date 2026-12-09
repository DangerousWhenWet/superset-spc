import { AdhocMetric, buildQueryContext, QueryFormColumn } from '@superset-ui/core';
import {
  checkedRules,
  flagColumns,
  hasSpecLimit,
  parseNumber,
  sharedOperationOptions,
  uniqueColumns,
  uniqueMetrics,
} from '../shared/options';
import { aggregateMetrics, phaseMetrics, specMetrics, subgroupColumn, subgroupTooltipFields } from '../shared/subgroup';
import { tooltipMetrics } from '../shared/tooltip';
import { titleMetrics } from '../shared/axisTitle';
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
/** With a spec limit, the standard deviation of each subgroup too: the backend needs it for Pp and Ppk. */
export const STATS_WITH_STD = { ...STATS, std: '__spc_std' };
const AGGREGATES_WITH_STD = { ...AGGREGATES, std: 'STDDEV_SAMP' } as const;

/**
 * COUNT, AVG, MIN and MAX of the measured column, per subgroup (SQL metrics for a custom SQL column); with `withStd`
 * also STDDEV_SAMP.
 */
export function statsMetrics(valueColumn: QueryFormColumn, withStd = false): AdhocMetric[] {
  return withStd
    ? aggregateMetrics(valueColumn, STATS_WITH_STD, AGGREGATES_WITH_STD)
    : aggregateMetrics(valueColumn, STATS, AGGREGATES);
}

export function operationOptions(formData: SpcXbarRFormData, subgroup: QueryFormColumn): SpcXbarROperationOptions {
  const center = parseNumber(formData.known_center);
  const sigma = parseNumber(formData.known_sigma);
  const sigmaMethod: SigmaMethod = formData.sigma_method === 'uwave' ? 'uwave' : 'mvlue';
  return {
    stats: hasSpecLimit(formData) ? STATS_WITH_STD : STATS,
    ...sharedOperationOptions(formData, subgroup, true),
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
      metrics: valueColumn
        ? uniqueMetrics([
            ...statsMetrics(valueColumn, hasSpecLimit(formData)),
            ...specMetrics(formData),
            ...phaseMetrics(formData),
            ...(subgroup ? [...tooltipMetrics(subgroupTooltipFields(formData, subgroup)), ...titleMetrics(formData)] : []),
          ])
        : [],
      orderby: subgroup ? [[subgroup, false]] : [],
      post_processing:
        subgroup && valueColumn
          ? [toPostProcessingRule({ operation: SPC_XBAR_R_OPERATION, options: operationOptions(formData, subgroup) })]
          : [],
    },
  ]);
}
