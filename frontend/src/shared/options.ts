import { getColumnLabel, getMetricLabel, QueryFormColumn, QueryFormMetric } from '@superset-ui/core';
import {
  KnownFormData,
  KnownOptions,
  SharedFormData,
  SharedOperationOptions,
  SpcBaseline,
  SpcExclude,
  SpcSpec,
  WecoRule,
} from '../types';
import { titleDetails } from './axisTitle';
import { tooltipFields } from './tooltip';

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

/** WECO rules whose checkboxes `<prefix>_rule_<k>` are not unticked (absent counts as ticked), out of `available`. */
export function checkedRules(
  formData: Record<string, unknown>,
  prefix: string,
  available: WecoRule[] = WECO_RULES,
): WecoRule[] {
  return available.filter(rule => formData[`${prefix}_rule_${rule}`] !== false);
}

function baselineOption(formData: SharedFormData): SpcBaseline | undefined {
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

function excludeOption(formData: SharedFormData): SpcExclude | undefined {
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

/** The label of the phase of each subgroup in the query result of a subgroup chart. */
export const PHASE_METRIC_LABEL = '__spc_phase';

/** The result column with the phase of each point, or undefined without a phase column. */
export function phaseKey(formData: SharedFormData, subgroups: boolean): string | undefined {
  if (!formData.phase_column) return undefined;
  return subgroups ? PHASE_METRIC_LABEL : getColumnLabel(formData.phase_column);
}

/** The spec controls, and the names of the spec values in the query result of a subgroup chart. */
const SPEC_NAMES = ['lsl', 'usl', 'target'] as const;
export type SpecName = (typeof SPEC_NAMES)[number];
export const SPEC_METRIC_LABELS: Record<SpecName, string> = {
  lsl: '__spc_lsl',
  usl: '__spc_usl',
  target: '__spc_target',
};

/** The spec columns the chart reads, by name (only those that are set). */
export function specColumns(formData: SharedFormData): Partial<Record<SpecName, QueryFormColumn>> {
  return Object.fromEntries(
    SPEC_NAMES.map(name => [name, formData[`${name}_column`]]).filter(([, column]) => column),
  ) as Partial<Record<SpecName, QueryFormColumn>>;
}

/** True when the chart has a spec limit (typed or from a column): then it shows the capability. */
export function hasSpecLimit(formData: SharedFormData): boolean {
  const columns = specColumns(formData);
  return (
    parseNumber(formData.lsl) !== undefined ||
    parseNumber(formData.usl) !== undefined ||
    columns.lsl !== undefined ||
    columns.usl !== undefined
  );
}

/**
 * The `spec` option: typed values, and the columns that hold the spec of each row. On a subgroup chart, the query
 * aggregates each spec column per subgroup (labelled by SPEC_METRIC_LABELS).
 */
export function specOption(formData: SharedFormData, subgroups: boolean): SpcSpec | undefined {
  const spec: SpcSpec = {};
  const columns = specColumns(formData);
  SPEC_NAMES.forEach(name => {
    const value = parseNumber(formData[name]);
    if (value !== undefined) spec[name] = value;
    const column = columns[name];
    if (column) spec[`${name}_column`] = subgroups ? SPEC_METRIC_LABELS[name] : getColumnLabel(column);
  });
  return Object.keys(spec).length > 0 ? spec : undefined;
}

/** The known values, and the names of their columns in the query result of a subgroup chart. */
const KNOWN_NAMES = ['center', 'sigma'] as const;
export type KnownName = (typeof KNOWN_NAMES)[number];
export const KNOWN_METRIC_LABELS: Record<KnownName, string> = {
  center: '__spc_known_center',
  sigma: '__spc_known_sigma',
};

/** The known-value columns the chart reads, by name: only with "From columns", and only those that are set. */
export function knownColumns(formData: KnownFormData): Partial<Record<KnownName, QueryFormColumn>> {
  if (formData.known_mode !== 'columns') return {};
  return Object.fromEntries(
    KNOWN_NAMES.map(name => [name, formData[`known_${name}_column`]]).filter(([, column]) => column),
  ) as Partial<Record<KnownName, QueryFormColumn>>;
}

/**
 * The known values ("standards given"): the typed numbers, or with "From columns" the columns that hold them (the
 * other mode's controls are ignored, so the two never conflict). On a subgroup chart, the query aggregates each
 * column per subgroup (labelled by KNOWN_METRIC_LABELS).
 */
export function knownOptions(formData: KnownFormData, subgroups: boolean): KnownOptions {
  if (formData.known_mode === 'columns') {
    return Object.fromEntries(
      Object.entries(knownColumns(formData)).map(([name, column]) => [
        `${name}_column`,
        subgroups ? KNOWN_METRIC_LABELS[name as KnownName] : getColumnLabel(column as QueryFormColumn),
      ]),
    );
  }
  const center = parseNumber(formData.known_center);
  const sigma = parseNumber(formData.known_sigma);
  return { ...(center !== undefined && { center }), ...(sigma !== undefined && { sigma }) };
}

/**
 * The options every operation shares (x, baseline, exclude, details), from the Limits and Tooltip controls; unset ones
 * are omitted. `subgroups`: the chart is a subgroup chart, which also has tooltip metrics.
 */
export function sharedOperationOptions(
  formData: SharedFormData,
  xColumn: QueryFormColumn,
  subgroups = false,
): SharedOperationOptions {
  const x = getColumnLabel(xColumn);
  const baseline = baselineOption(formData);
  const exclude = excludeOption(formData);
  const spec = specOption(formData, subgroups);
  const phase = phaseKey(formData, subgroups);
  const details = [
    ...new Set([...tooltipFields(formData, subgroups, x).map(field => field.key), ...titleDetails(formData, subgroups)]),
  ].filter(key => key !== x);
  return {
    x,
    ...(baseline && { baseline }),
    ...(exclude && { exclude }),
    ...(details.length > 0 && { details }),
    ...(phase && { phase }),
    ...(phase && formData.phase_limits && { stages: true }),
    ...(spec && { spec }),
  };
}

/** Flag columns the baseline or exclusion reads, which the query must also return. */
export function flagColumns(formData: SharedFormData): QueryFormColumn[] {
  return [
    formData.baseline_mode === 'column' ? formData.baseline_column : null,
    formData.exclude_mode === 'column' ? formData.exclude_column : null,
  ].filter((column): column is QueryFormColumn => column !== undefined && column !== null);
}

/** Columns without duplicates (by label), keeping the first occurrence's position. */
export function uniqueColumns(columns: (QueryFormColumn | null | undefined)[]): QueryFormColumn[] {
  const seen = new Set<string>();
  return columns
    .filter((column): column is QueryFormColumn => column !== undefined && column !== null)
    .filter(column => {
      const label = getColumnLabel(column);
      if (seen.has(label)) return false;
      seen.add(label);
      return true;
    });
}

/** Metrics without duplicates (by label), keeping the first occurrence. */
export function uniqueMetrics(metrics: (QueryFormMetric | null | undefined)[]): QueryFormMetric[] {
  const seen = new Set<string>();
  return metrics
    .filter((metric): metric is QueryFormMetric => metric !== undefined && metric !== null)
    .filter(metric => {
      const label = getMetricLabel(metric);
      if (seen.has(label)) return false;
      seen.add(label);
      return true;
    });
}
