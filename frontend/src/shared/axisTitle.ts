import { t } from '@apache-superset/core/translation';
import { AdhocMetric, getColumnLabel, isPhysicalColumn, QueryFormColumn } from '@superset-ui/core';
import { SharedFormData, SpcRow } from '../types';

/** Result columns of the subgroup charts' title metrics: the smallest and largest value of the column per subgroup. */
export const TITLE_MIN = '__title_min';
export const TITLE_MAX = '__title_max';

/**
 * The Y-axis title can come from a column, for example `measurement` in a table with one row per measured value: when
 * the result has one value of the column, that value is the title. The XmR chart reads the column itself; a subgroup
 * chart reads its smallest and largest value per subgroup (MIN and MAX work on text in all databases).
 */
function titleColumn(formData: SharedFormData): QueryFormColumn | undefined {
  return formData.y_axis_title_column ?? undefined;
}

/** Columns the XmR query must select for the title. */
export function titleColumns(formData: SharedFormData): QueryFormColumn[] {
  const column = titleColumn(formData);
  return column ? [column] : [];
}

/** Metrics a subgroup query must compute for the title. */
export function titleMetrics(formData: SharedFormData): AdhocMetric[] {
  const column = titleColumn(formData);
  if (!column) return [];
  return [
    ['MIN', TITLE_MIN],
    ['MAX', TITLE_MAX],
  ].map(([aggregate, label]) =>
    isPhysicalColumn(column)
      ? { expressionType: 'SIMPLE', column: { column_name: column }, aggregate, label }
      : { expressionType: 'SQL', sqlExpression: `${aggregate}(${column.sqlExpression})`, label },
  ) as AdhocMetric[];
}

/** Result columns the operation must copy for the title. */
export function titleDetails(formData: SharedFormData, subgroups: boolean): string[] {
  const column = titleColumn(formData);
  if (!column) return [];
  return subgroups ? [TITLE_MIN, TITLE_MAX] : [getColumnLabel(column)];
}

export interface TitleFromColumn {
  /** The one value of the column, when the result has exactly one. */
  value?: string;
  /** A warning when the result has more than one value. */
  warning?: string;
}

/** The title from the column's values in the result rows, or a warning when the chart mixes values. */
export function titleFromRows(formData: SharedFormData, rows: SpcRow[], subgroups: boolean): TitleFromColumn {
  const column = titleColumn(formData);
  if (!column) return {};
  const keys = titleDetails(formData, subgroups);
  const values = new Set<string>();
  rows.forEach(row =>
    keys.forEach(key => {
      const value = row[key];
      if (value !== null && value !== undefined && value !== '') values.add(String(value));
    }),
  );
  if (values.size === 1) return { value: [...values][0] };
  if (values.size === 0) return {};
  const label = getColumnLabel(column);
  return {
    warning: subgroups
      ? t('This chart mixes more than one value of %s. Filter it to one value.', label)
      : t('This chart mixes %s values of %s. Filter it to one value.', values.size, label),
  };
}
