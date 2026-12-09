import { t } from '@apache-superset/core/translation';
import { ControlSetItem } from '@superset-ui/chart-controls';
import { AdhocMetricSQL, BinaryQueryObjectFilterClause, QueryFormColumn, TimeGranularity } from '@superset-ui/core';

const COUNT_ROWS: AdhocMetricSQL = { expressionType: 'SQL', sqlExpression: 'COUNT(*)', label: 'COUNT(*)' };

/**
 * Superset enables "Drill to detail by" a clicked value only for a chart with metrics in its form data. The SPC charts
 * make the metrics of their queries in buildQuery (XmR has none), so this hidden control gives the form data a
 * COUNT(*) metric. No query uses it: each buildQuery sets the metrics of its query. Dashboards add the default to
 * charts saved before the control existed.
 */
export const DRILL_METRICS_CONTROL: ControlSetItem = {
  name: 'metrics',
  config: {
    type: 'HiddenControl',
    label: t('Metrics for drill to detail'),
    default: [COUNT_ROWS],
    renderTrigger: true,
  },
};

/**
 * The drill-to-detail filter of one point: the rows whose x value is the point's. For a subgroup of a time grain, the
 * x value is the start of the time bucket, and the filter selects the whole bucket. A point without an x value has no
 * filter.
 */
export function drillFilters(
  xColumn: QueryFormColumn | undefined,
  value: string | number | boolean | null | undefined,
  formattedValue: string,
  timeGrain?: string,
): BinaryQueryObjectFilterClause[] {
  if (!xColumn || value === null || value === undefined) return [];
  return [
    {
      col: xColumn,
      op: '==',
      val: value,
      formattedVal: formattedValue,
      ...(timeGrain ? { grain: timeGrain as TimeGranularity } : {}),
    },
  ];
}
