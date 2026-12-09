import { t } from '@apache-superset/core/translation';
import { ControlPanelSectionConfig, ControlSetItem, sharedControls } from '@superset-ui/chart-controls';
import {
  AdhocMetricSQL,
  ensureIsArray,
  getColumnLabel,
  getMetricLabel,
  isPhysicalColumn,
  QueryFormColumn,
  QueryFormMetric,
} from '@superset-ui/core';
import { SharedFormData } from '../types';
import { DRILL_METRICS_CONTROL } from './drill';

/** A list of a subgroup's values shows this many values in the tooltip, then how many more there are. */
export const MAX_LISTED = 10;
/** Separator of the values in a subgroup's list; the tooltip splits on it to shorten long lists. */
export const LIST_SEPARATOR = ', ';

/**
 * One line of identifying information in a point's tooltip (the `details` option of the backend operation).
 * `key` is the result column, and also the label shown.
 */
export interface TooltipField {
  key: string;
  /** A tooltip column (absent for a tooltip metric). */
  column?: QueryFormColumn;
  /** A tooltip metric (subgroup charts only). */
  metric?: QueryFormMetric;
  /** The value is a list of the distinct values of a subgroup's rows, made by the database. */
  list: boolean;
}

interface ColumnOption {
  column_name: string;
  expression?: string | null;
}

/**
 * Validator of the tooltip columns of a subgroup chart. A list is made in SQL from the column itself, which a
 * dataset's calculated column is not, so those are rejected with the way around it.
 */
export function noCalculatedColumns(value: unknown, state?: unknown): string | false {
  // the control's state carries the dataset's columns as `options` (from the column control's mapStateToProps)
  const options = (state as { options?: ColumnOption[] } | undefined)?.options ?? [];
  const calculated = new Set(options.filter(option => option.expression).map(option => option.column_name));
  const names = ensureIsArray(value).filter(
    (column): column is string => typeof column === 'string' && calculated.has(column),
  );
  return names.length > 0
    ? t(
        '%s: a calculated column cannot be listed for each subgroup. Add it as Custom SQL with its expression, or ' +
          'use a tooltip metric.',
        names.join(', '),
      )
    : false;
}

/** The Tooltip section: columns for every chart, and metrics for the subgroup charts. */
export function tooltipSection(subgroups: boolean): ControlPanelSectionConfig {
  const rows: ControlSetItem[][] = [
    [
      {
        name: 'tooltip_columns',
        config: {
          ...sharedControls.groupby,
          label: t('Tooltip columns'),
          description: subgroups
            ? t(
                'Columns shown in the tooltip of each point, to identify the units of a subgroup: for example the ' +
                  'serial number or the operator. The tooltip lists the distinct values of the subgroup (made ' +
                  'with the PostgreSQL function STRING_AGG; on other databases, use tooltip metrics).',
              )
            : t(
                'Columns shown in the tooltip of each point, to identify the unit: for example the serial number, ' +
                  'the work order or the operator.',
              ),
          ...(subgroups && { validators: [noCalculatedColumns] }),
        },
      },
    ],
  ];
  if (subgroups) {
    rows.push([
      {
        name: 'tooltip_metrics',
        config: {
          ...sharedControls.metrics,
          label: t('Tooltip metrics'),
          default: [],
          validators: [],
          description: t(
            'Values for each subgroup shown in the tooltip, for example MIN(built_at) and MAX(built_at) for the ' +
              'time span of the subgroup.',
          ),
        },
      },
    ]);
  }
  // not shown: it makes "Drill to detail by" available on the points (see drill.ts)
  rows.push([DRILL_METRICS_CONTROL]);
  return { label: t('Tooltip'), expanded: true, controlSetRows: rows };
}

/**
 * The tooltip fields of a chart, in the order the tooltip shows them: the tooltip columns, then (subgroup charts
 * only) the tooltip metrics. The x column is left out (it is the tooltip's title), and so is a repeated label.
 * On a subgroup chart, a column that is not among `grouped` (the query's GROUP BY columns) becomes a list.
 */
export function tooltipFields(
  formData: SharedFormData,
  subgroups: boolean,
  xLabel: string,
  grouped: string[] = [],
): TooltipField[] {
  const seen = new Set([xLabel]);
  const fields: TooltipField[] = [];
  ensureIsArray(formData.tooltip_columns).forEach(column => {
    const key = getColumnLabel(column);
    if (seen.has(key)) return;
    seen.add(key);
    fields.push({ key, column, list: subgroups && !grouped.includes(key) });
  });
  if (subgroups) {
    ensureIsArray(formData.tooltip_metrics).forEach(metric => {
      const key = getMetricLabel(metric);
      if (seen.has(key)) return;
      seen.add(key);
      fields.push({ key, metric, list: false });
    });
  }
  return fields;
}

function columnSql(column: QueryFormColumn): string {
  return isPhysicalColumn(column) ? `"${column.replace(/"/g, '""')}"` : `(${column.sqlExpression})`;
}

/** The distinct values of a column in each subgroup, sorted, as one text (PostgreSQL STRING_AGG). */
export function listMetric(column: QueryFormColumn): AdhocMetricSQL {
  const text = `CAST(${columnSql(column)} AS TEXT)`;
  return {
    expressionType: 'SQL',
    sqlExpression: `STRING_AGG(DISTINCT ${text}, '${LIST_SEPARATOR}' ORDER BY ${text})`,
    label: getColumnLabel(column),
  };
}

/** The metrics a subgroup chart's query adds for its tooltip fields (lists and tooltip metrics). */
export function tooltipMetrics(fields: TooltipField[]): QueryFormMetric[] {
  return fields.flatMap(field => {
    if (field.metric) return [field.metric];
    return field.list && field.column ? [listMetric(field.column)] : [];
  });
}

/** The columns an XmR query adds for its tooltip fields. */
export function tooltipColumns(fields: TooltipField[]): QueryFormColumn[] {
  return fields.flatMap(field => (field.column ? [field.column] : []));
}
