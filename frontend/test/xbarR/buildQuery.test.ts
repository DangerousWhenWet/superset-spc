import { AdhocColumn, AdhocMetric } from '@superset-ui/core';
import buildQuery, { STATS } from '../../src/xbarR/buildQuery';
import { SpcXbarRFormData } from '../../src/types';

const base: SpcXbarRFormData = {
  datasource: '2__table',
  viz_type: 'spc_xbar_r',
  x_axis: 'sample',
  value_column: 'diameter',
  row_limit: 100,
};

const query = (formData: Partial<SpcXbarRFormData> = {}) => buildQuery({ ...base, ...formData }).queries[0];
const operation = (formData: Partial<SpcXbarRFormData> = {}) =>
  query(formData).post_processing?.[0] as unknown as { operation: string; options: Record<string, unknown> };

test('groups by the subgroup column and asks the database for size, average, minimum and maximum', () => {
  const { columns, metrics } = query();
  expect(columns).toHaveLength(1);
  expect(columns?.[0]).toMatchObject({ sqlExpression: 'sample' });
  expect(metrics).toEqual([
    { expressionType: 'SIMPLE', column: { column_name: 'diameter' }, aggregate: 'COUNT', label: '__spc_n' },
    { expressionType: 'SIMPLE', column: { column_name: 'diameter' }, aggregate: 'AVG', label: '__spc_mean' },
    { expressionType: 'SIMPLE', column: { column_name: 'diameter' }, aggregate: 'MIN', label: '__spc_min' },
    { expressionType: 'SIMPLE', column: { column_name: 'diameter' }, aggregate: 'MAX', label: '__spc_max' },
  ]);
});

test('a timestamp subgroup is grouped and ordered by its time grain, newest first', () => {
  const { columns, orderby, row_limit: rowLimit } = query({ x_axis: 'measured_at', time_grain_sqla: 'PT1H' });
  const subgroup = { timeGrain: 'PT1H', columnType: 'BASE_AXIS', sqlExpression: 'measured_at', label: 'measured_at' };
  expect(columns?.[0]).toMatchObject(subgroup);
  expect(orderby).toEqual([[expect.objectContaining(subgroup), false]]);
  expect(rowLimit).toBe(100);
  expect(operation({ x_axis: 'measured_at' }).options.x).toBe('measured_at');
});

test('a custom SQL value is aggregated as SQL', () => {
  const value: AdhocColumn = { sqlExpression: 'diameter * 1000', label: 'microns', expressionType: 'SQL' };
  expect(query({ value_column: value }).metrics?.[1]).toEqual({
    expressionType: 'SQL',
    sqlExpression: 'AVG(diameter * 1000)',
    label: '__spc_mean',
  });
});

test('sends the spc_xbar_r operation with the stats labels, sigma method and rules', () => {
  expect(operation()).toEqual({
    operation: 'spc_xbar_r',
    options: { stats: STATS, x: 'sample', sigma_method: 'mvlue', xbar_rules: [1, 2, 3, 4], r_rules: [1] },
  });
  const { options } = operation({ sigma_method: 'uwave', xbar_rule_2: false, r_rule_1: false, known_sigma: '0.01' });
  expect(options).toMatchObject({ sigma_method: 'uwave', xbar_rules: [1, 3, 4], r_rules: [], sigma: 0.01 });
  expect(operation({ baseline_mode: 'first_n', baseline_n: '25' }).options.baseline).toEqual({ mode: 'first_n', n: 25 });
});

test('known values from columns: the largest value of each subgroup, under labels of their own', () => {
  const formData: Partial<SpcXbarRFormData> = {
    known_mode: 'columns',
    known_center_column: 'locked_center',
    known_sigma_column: 'locked_sigma',
    known_center: '74',
  };
  expect(query(formData).metrics?.slice(-2)).toEqual([
    { expressionType: 'SIMPLE', column: { column_name: 'locked_center' }, aggregate: 'MAX', label: '__spc_known_center' },
    { expressionType: 'SIMPLE', column: { column_name: 'locked_sigma' }, aggregate: 'MAX', label: '__spc_known_sigma' },
  ]);
  const { options } = operation(formData);
  expect(options).toMatchObject({ center_column: '__spc_known_center', sigma_column: '__spc_known_sigma' });
  expect(options).not.toHaveProperty('center');
  expect(query({ ...formData, known_mode: 'typed' }).metrics).toHaveLength(4);
});

test('sends no operation and no metrics until subgroup and value are chosen', () => {
  expect(query({ value_column: undefined })).toMatchObject({ metrics: [], post_processing: [] });
  expect(query({ x_axis: undefined })).toMatchObject({ columns: [], post_processing: [] });
});

test('flag columns are grouped by as well', () => {
  const { columns } = query({ baseline_mode: 'column', baseline_column: 'trial' });
  expect(columns?.slice(1)).toEqual(['trial']);
});

test('tooltip columns become lists of each subgroup, except grouped columns; tooltip metrics are added', () => {
  const count: AdhocMetric = { expressionType: 'SQL', sqlExpression: 'COUNT(DISTINCT operator)', label: 'operators' };
  const formData = {
    tooltip_columns: ['serial', 'good'],
    tooltip_metrics: [count],
    exclude_mode: 'column' as const,
    exclude_column: 'good',
  };
  const { columns, metrics } = query(formData);
  expect(columns?.slice(1)).toEqual(['good']);
  expect(metrics?.slice(4)).toEqual([
    {
      expressionType: 'SQL',
      sqlExpression: `STRING_AGG(DISTINCT CAST("serial" AS TEXT), ', ' ORDER BY CAST("serial" AS TEXT))`,
      label: 'serial',
    },
    count,
  ]);
  expect(operation(formData).options.details).toEqual(['serial', 'good', 'operators']);
});

test('a Y-axis title column adds its MIN and MAX per subgroup, copied to the result', () => {
  const { metrics } = query({ y_axis_title_column: 'measurement' });
  expect(metrics?.slice(4).map(metric => (typeof metric === 'string' ? metric : metric.label))).toEqual([
    '__title_min',
    '__title_max',
  ]);
  expect(operation({ y_axis_title_column: 'measurement' }).options.details).toEqual(['__title_min', '__title_max']);
});

test('spec: a spec column per subgroup (the narrower limits), and the standard deviation for Pp and Ppk', () => {
  const { metrics } = query({ lsl_column: 'lsl', usl: 74.05 });
  expect(metrics).toEqual(
    expect.arrayContaining([
      { expressionType: 'SIMPLE', column: { column_name: 'diameter' }, aggregate: 'STDDEV_SAMP', label: '__spc_std' },
      { expressionType: 'SIMPLE', column: { column_name: 'lsl' }, aggregate: 'MAX', label: '__spc_lsl' },
    ]),
  );
  const { options } = operation({ lsl_column: 'lsl', usl: 74.05 });
  expect(options.stats).toEqual({ ...STATS, std: '__spc_std' });
  expect(options.spec).toEqual({ lsl_column: '__spc_lsl', usl: 74.05 });
  // a target alone gives no capability, so no standard deviation
  expect(operation({ target: 74 }).options.stats).toEqual(STATS);
  expect(query({ target_column: 'nominal' }).metrics).toHaveLength(5);
});

test('phase: the largest value of each subgroup', () => {
  expect(query({ phase_column: 'revision' }).metrics).toEqual(
    expect.arrayContaining([
      { expressionType: 'SIMPLE', column: { column_name: 'revision' }, aggregate: 'MAX', label: '__spc_phase' },
    ]),
  );
  expect(operation({ phase_column: 'revision' }).options.phase).toBe('__spc_phase');
  expect(operation().options).not.toHaveProperty('phase');
});
