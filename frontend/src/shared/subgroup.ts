import { t } from '@apache-superset/core/translation';
import { ControlPanelSectionConfig, ControlSetItem, sharedControls } from '@superset-ui/chart-controls';
import { AdhocColumn, AdhocMetric, getColumnLabel, isPhysicalColumn, QueryFormColumn } from '@superset-ui/core';
import { KnownFormData, SharedFormData } from '../types';
import {
  flagColumns,
  KNOWN_METRIC_LABELS,
  KnownName,
  knownColumns,
  PHASE_METRIC_LABEL,
  SPEC_METRIC_LABELS,
  SpecName,
  specColumns,
} from './options';
import { TooltipField, tooltipFields } from './tooltip';

/**
 * The subgroup column as the query must select it: the x-axis column with the chosen time grain applied (the same
 * shape Superset's normalizeTimeColumn gives it), so that a timestamp is grouped by hour, day, and so on. Using it in
 * `orderby` too makes the database order by the truncated value it groups by.
 */
export function subgroupColumn(xAxis: QueryFormColumn, timeGrain: string | undefined): AdhocColumn {
  if (isPhysicalColumn(xAxis)) {
    return {
      timeGrain,
      columnType: 'BASE_AXIS',
      sqlExpression: xAxis,
      label: xAxis,
      expressionType: 'SQL',
      isColumnReference: true,
    } as AdhocColumn;
  }
  return { timeGrain, columnType: 'BASE_AXIS', ...xAxis } as AdhocColumn;
}

/**
 * The Query section of a subgroup chart: the subgroup (x-axis, with a time grain when it is a timestamp), the
 * chart's own measure controls, filters and a limit on the number of subgroups.
 */
export function subgroupQuerySection(measureRows: ControlSetItem[][]): ControlPanelSectionConfig {
  return {
    label: t('Query'),
    expanded: true,
    controlSetRows: [
      ['x_axis'],
      ['time_grain_sqla'],
      ...measureRows,
      ['adhoc_filters'],
      [
        {
          name: 'row_limit',
          config: {
            ...sharedControls.row_limit,
            label: t('Latest N subgroups'),
            default: 500,
            description: t(
              'Show the most recent N subgroups. When older data falls outside this window, base the limits on a ' +
                'fixed period or on known values so they do not drift.',
            ),
          },
        },
      ],
    ],
  };
}

/** Override of the shared x-axis control: on subgroup charts it says which rows form a subgroup. */
export const SUBGROUP_CONTROL_OVERRIDES = {
  x_axis: {
    label: t('Subgroup'),
    description: t(
      'Rows sharing a value of this column form one subgroup, plotted as one point: e.g. a lot or sample number, or ' +
        'a timestamp grouped by the time grain below. Points are ordered by it.',
    ),
  },
};

export const SUBGROUP_WORDS = {
  plural: t('subgroups'),
  flagNote: t('It should not vary within a subgroup, or the subgroup is split in two.'),
};

/**
 * One metric per entry of `aggregates` (stat -> aggregate function) over the measured column, labelled by `labels`.
 * A dataset column is a SIMPLE metric, so Superset quotes it and uses the database's own function; a custom SQL column
 * is a SQL metric wrapping its expression.
 */
export function aggregateMetrics<K extends string>(
  valueColumn: QueryFormColumn,
  labels: Record<K, string>,
  aggregates: Record<K, string>,
): AdhocMetric[] {
  return (Object.keys(labels) as K[]).map(stat =>
    isPhysicalColumn(valueColumn)
      ? {
          expressionType: 'SIMPLE',
          column: { column_name: valueColumn },
          aggregate: aggregates[stat],
          label: labels[stat],
        }
      : {
          expressionType: 'SQL',
          sqlExpression: `${aggregates[stat]}(${valueColumn.sqlExpression})`,
          label: labels[stat],
        },
  ) as AdhocMetric[];
}

/**
 * The tooltip fields of a subgroup chart: columns the query groups by (the subgroup and the flag columns) keep their
 * value, and the other tooltip columns become lists of the subgroup's values.
 */
export function subgroupTooltipFields(formData: SharedFormData, subgroup: QueryFormColumn): TooltipField[] {
  const grouped = [subgroup, ...flagColumns(formData)].map(column => getColumnLabel(column));
  return tooltipFields(formData, true, getColumnLabel(subgroup), grouped);
}

/**
 * If the spec changes within a subgroup, the subgroup gets the narrower spec limits (the largest LSL, the smallest
 * USL) and the largest target.
 */
const SPEC_AGGREGATES: Record<SpecName, string> = { lsl: 'MAX', usl: 'MIN', target: 'MAX' };

/** One metric per spec column, with the spec value of each subgroup. */
export function specMetrics(formData: SharedFormData): AdhocMetric[] {
  return Object.entries(specColumns(formData)).flatMap(([name, column]) =>
    aggregateMetrics(
      column as QueryFormColumn,
      { [name]: SPEC_METRIC_LABELS[name as SpecName] },
      { [name]: SPEC_AGGREGATES[name as SpecName] },
    ),
  );
}

/** The phase of each subgroup: the largest value of its rows (MAX also works on text). */
export function phaseMetrics(formData: SharedFormData): AdhocMetric[] {
  return formData.phase_column
    ? aggregateMetrics(formData.phase_column, { phase: PHASE_METRIC_LABEL }, { phase: 'MAX' })
    : [];
}

/** The known values of each subgroup, from the known-value columns: the largest value of its rows. */
export function knownMetrics(formData: KnownFormData): AdhocMetric[] {
  return Object.entries(knownColumns(formData)).flatMap(([name, column]) =>
    aggregateMetrics(
      column as QueryFormColumn,
      { [name]: KNOWN_METRIC_LABELS[name as KnownName] },
      { [name]: 'MAX' },
    ),
  );
}
