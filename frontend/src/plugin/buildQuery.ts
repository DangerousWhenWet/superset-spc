import {
  buildQueryContext,
  getColumnLabel,
  QueryFormColumn,
} from '@superset-ui/core';
import {
  SPC_XMR_OPERATION,
  SpcXmrBaseline,
  SpcXmrExclude,
  SpcXmrFormData,
  SpcXmrOperationOptions,
  toPostProcessingRule,
  WecoRule,
} from '../types';

const WECO_RULES: WecoRule[] = [1, 2, 3, 4];

/** A finite number from a text control, or undefined when it is empty or not a number. */
export function parseNumber(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function text(value: unknown): string | null {
  const trimmed = value === null || value === undefined ? '' : String(value).trim();
  return trimmed === '' ? null : trimmed;
}

function baselineOption(formData: SpcXmrFormData): SpcXmrBaseline | undefined {
  switch (formData.baseline_mode) {
    case 'first_n': {
      const n = parseNumber(formData.baseline_n);
      return n === undefined ? undefined : { mode: 'first_n', n: Math.trunc(n) };
    }
    case 'x_range': {
      const start = text(formData.baseline_start);
      const end = text(formData.baseline_end);
      return start === null && end === null ? undefined : { mode: 'x_range', start, end };
    }
    case 'column':
      return formData.baseline_column
        ? { mode: 'column', column: getColumnLabel(formData.baseline_column) }
        : undefined;
    default:
      return undefined;
  }
}

function excludeOption(formData: SpcXmrFormData): SpcXmrExclude | undefined {
  if (formData.exclude_mode === 'column' && formData.exclude_column) {
    return { column: getColumnLabel(formData.exclude_column) };
  }
  if (formData.exclude_mode === 'x') {
    const values = (text(formData.exclude_x) ?? '')
      .split(',')
      .map(value => value.trim())
      .filter(value => value !== '');
    return values.length > 0 ? { x: values } : undefined;
  }
  return undefined;
}

/** The backend operation's options from the chart's controls (unset controls fall back to the backend defaults). */
export function operationOptions(
  formData: SpcXmrFormData,
  xColumn: QueryFormColumn,
  valueColumn: QueryFormColumn,
): SpcXmrOperationOptions {
  const options: SpcXmrOperationOptions = {
    value: getColumnLabel(valueColumn),
    x: getColumnLabel(xColumn),
    x_rules: WECO_RULES.filter(rule => formData[`x_rule_${rule}`] !== false),
    mr_rules: formData.mr_rule_1 !== false ? [1] : [],
  };
  const baseline = baselineOption(formData);
  const exclude = excludeOption(formData);
  const center = parseNumber(formData.known_center);
  const sigma = parseNumber(formData.known_sigma);
  return {
    ...options,
    ...(baseline && { baseline }),
    ...(exclude && { exclude }),
    ...(center !== undefined && { center }),
    ...(sigma !== undefined && { sigma }),
  };
}

/** Columns the query must return: x and value, plus any flag columns the baseline or exclusion reads. */
function queryColumns(formData: SpcXmrFormData): QueryFormColumn[] {
  const columns = [
    formData.x_column,
    formData.value_column,
    formData.baseline_mode === 'column' ? formData.baseline_column : null,
    formData.exclude_mode === 'column' ? formData.exclude_column : null,
  ].filter(
    (column): column is QueryFormColumn => column !== undefined && column !== null,
  );
  const seen = new Set<string>();
  return columns.filter(column => {
    const label = getColumnLabel(column);
    if (seen.has(label)) return false;
    seen.add(label);
    return true;
  });
}

/**
 * Raw-records query, newest first, limited to the latest `row_limit` points; the backend `spc_xmr` operation re-sorts
 * them by x and computes limits and signals.
 *
 * `metrics` is left undefined on purpose: an empty metrics list makes Superset GROUP BY every selected column, which
 * would silently merge identical readings.
 */
export default function buildQuery(formData: SpcXmrFormData) {
  const { x_column: xColumn, value_column: valueColumn } = formData;
  return buildQueryContext(formData, baseQueryObject => [
    {
      ...baseQueryObject,
      columns: queryColumns(formData),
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
