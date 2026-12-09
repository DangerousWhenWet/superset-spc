import { buildQueryContext, getColumnLabel, QueryFormColumn } from '@superset-ui/core';
import {
  checkedRules,
  flagColumns,
  parseNumber,
  sharedOperationOptions,
  specColumns,
  uniqueColumns,
} from '../shared/options';
import { titleColumns } from '../shared/axisTitle';
import { tooltipColumns, tooltipFields } from '../shared/tooltip';
import { SPC_XMR_OPERATION, SpcXmrFormData, SpcXmrOperationOptions, toPostProcessingRule } from '../types';

/** The backend operation's options from the chart's controls (unset controls fall back to the backend defaults). */
export function operationOptions(
  formData: SpcXmrFormData,
  xColumn: QueryFormColumn,
  valueColumn: QueryFormColumn,
): SpcXmrOperationOptions {
  const center = parseNumber(formData.known_center);
  const sigma = parseNumber(formData.known_sigma);
  return {
    value: getColumnLabel(valueColumn),
    ...sharedOperationOptions(formData, xColumn),
    x_rules: checkedRules(formData, 'x'),
    mr_rules: checkedRules(formData, 'mr', [1]),
    ...(center !== undefined && { center }),
    ...(sigma !== undefined && { sigma }),
  };
}

/**
 * Raw-records query, newest first, limited to the latest `row_limit` points; the backend `spc_xmr` operation re-sorts
 * them by x and computes limits and signals. The spec and tooltip columns are selected too, and copied to the result.
 *
 * `metrics` is left undefined on purpose: an empty metrics list makes Superset GROUP BY every selected column, which
 * would silently merge identical readings.
 */
export default function buildQuery(formData: SpcXmrFormData) {
  const { x_column: xColumn, value_column: valueColumn } = formData;
  const tooltip = tooltipColumns(tooltipFields(formData, false, xColumn ? getColumnLabel(xColumn) : ''));
  return buildQueryContext(formData, baseQueryObject => [
    {
      ...baseQueryObject,
      columns: uniqueColumns([
        xColumn,
        valueColumn,
        ...flagColumns(formData),
        formData.phase_column,
        ...Object.values(specColumns(formData)),
        ...tooltip,
        ...titleColumns(formData),
      ]),
      metrics: undefined,
      orderby: xColumn ? [[xColumn, false]] : [],
      post_processing:
        xColumn && valueColumn
          ? [
              toPostProcessingRule({
                operation: SPC_XMR_OPERATION,
                options: operationOptions(formData, xColumn, valueColumn),
              }),
            ]
          : [],
    },
  ]);
}
