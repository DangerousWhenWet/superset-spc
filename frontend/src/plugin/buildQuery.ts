import {
  buildQueryContext,
  getColumnLabel,
  QueryFormColumn,
} from '@superset-ui/core';
import { SPC_XMR_OPERATION, SpcXmrFormData, toPostProcessingRule } from '../types';

/**
 * Raw-records query of the x and value columns, newest first, limited to the latest `row_limit` points; the backend
 * `spc_xmr` operation re-sorts them by x and computes limits and signals.
 *
 * `metrics` is left undefined on purpose: an empty metrics list makes Superset GROUP BY every selected column, which
 * would silently merge identical readings.
 */
export default function buildQuery(formData: SpcXmrFormData) {
  const { x_column: xColumn, value_column: valueColumn } = formData;
  return buildQueryContext(formData, baseQueryObject => {
    const columns = [xColumn, valueColumn].filter(
      (column): column is QueryFormColumn =>
        column !== undefined && column !== null,
    );
    return [
      {
        ...baseQueryObject,
        columns,
        metrics: undefined,
        orderby: xColumn ? [[xColumn, false]] : [],
        post_processing:
          xColumn && valueColumn
            ? [
                toPostProcessingRule({
                  operation: SPC_XMR_OPERATION,
                  options: {
                    value: getColumnLabel(valueColumn),
                    x: getColumnLabel(xColumn),
                  },
                }),
              ]
            : [],
      },
    ];
  });
}
