import { t } from '@apache-superset/core/translation';
import { ControlPanelSectionConfig, ControlSetItem, sharedControls } from '@superset-ui/chart-controls';
import { AdhocColumn, isPhysicalColumn, QueryFormColumn } from '@superset-ui/core';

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
