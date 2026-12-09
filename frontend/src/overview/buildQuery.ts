import { buildQueryContext, getColumnLabel, QueryFormColumn } from '@superset-ui/core';
import { checkedRules, flagColumns, parseNumber, sharedOperationOptions, uniqueColumns } from '../shared/options';
import {
  SPC_OVERVIEW_OPERATION,
  SpcOverviewFormData,
  SpcOverviewOperationOptions,
  toPostProcessingRule,
} from '../types';

/** Default number of latest points that the status and the signal count look at. */
export const DEFAULT_RECENT = 25;
/** Default number of latest points in the small chart of each row. */
export const DEFAULT_TREND = 50;

const label = (column: QueryFormColumn | null | undefined) => (column ? getColumnLabel(column) : undefined);

/** The optional columns of the overview: known values and spec limits for each series. */
function optionalColumns(formData: SpcOverviewFormData) {
  return {
    center_column: formData.known_center_column,
    sigma_column: formData.known_sigma_column,
    lsl: formData.lsl_column,
    usl: formData.usl_column,
  };
}

/** The backend operation's options from the chart's controls (unset controls fall back to the backend defaults). */
export function operationOptions(
  formData: SpcOverviewFormData,
  seriesColumn: QueryFormColumn,
  xColumn: QueryFormColumn,
  valueColumn: QueryFormColumn,
): SpcOverviewOperationOptions {
  const { x, baseline, exclude } = sharedOperationOptions(formData, xColumn);
  const recent = parseNumber(formData.recent_points);
  const points = parseNumber(formData.trend_points);
  const columns = Object.fromEntries(
    Object.entries(optionalColumns(formData))
      .map(([option, column]) => [option, label(column)])
      .filter(([, column]) => column !== undefined),
  );
  return {
    series: getColumnLabel(seriesColumn),
    value: getColumnLabel(valueColumn),
    x: x!,
    ...(baseline && { baseline }),
    ...(exclude && { exclude }),
    ...columns,
    ...(recent !== undefined && recent >= 1 && { recent: Math.trunc(recent) }),
    ...(points !== undefined && points >= 2 && { points: Math.trunc(points) }),
    x_rules: checkedRules(formData, 'x'),
    mr_rules: checkedRules(formData, 'mr', [1]),
  };
}

/**
 * Raw-records query of all series, newest first, limited to the latest `row_limit` rows; the backend `spc_overview`
 * operation makes an XmR chart for each series and returns one row per series. `metrics` is left undefined on purpose:
 * an empty metrics list makes Superset GROUP BY every selected column, which would merge identical readings.
 */
export default function buildQuery(formData: SpcOverviewFormData) {
  const { series_column: seriesColumn, x_column: xColumn, value_column: valueColumn } = formData;
  return buildQueryContext(formData, baseQueryObject => [
    {
      ...baseQueryObject,
      columns: uniqueColumns([
        seriesColumn,
        xColumn,
        valueColumn,
        ...flagColumns(formData),
        ...Object.values(optionalColumns(formData)),
      ]),
      metrics: undefined,
      orderby: xColumn ? [[xColumn, false]] : [],
      post_processing:
        seriesColumn && xColumn && valueColumn
          ? [
              toPostProcessingRule({
                operation: SPC_OVERVIEW_OPERATION,
                options: operationOptions(formData, seriesColumn, xColumn, valueColumn),
              }),
            ]
          : [],
    },
  ]);
}
