import { AdhocColumn } from '@superset-ui/core';
import buildQuery, { STATS } from '../../src/xbarS/buildQuery';
import { SpcXbarSFormData } from '../../src/types';

const base: SpcXbarSFormData = {
  datasource: '2__table',
  viz_type: 'spc_xbar_s',
  x_axis: 'sample',
  value_column: 'diameter',
  row_limit: 100,
};

const query = (formData: Partial<SpcXbarSFormData> = {}) => buildQuery({ ...base, ...formData }).queries[0];
const operation = (formData: Partial<SpcXbarSFormData> = {}) =>
  query(formData).post_processing?.[0] as unknown as { operation: string; options: Record<string, unknown> };

test('groups by the subgroup column and asks the database for size, average and standard deviation', () => {
  const { columns, metrics, orderby } = query();
  expect(columns?.[0]).toMatchObject({ sqlExpression: 'sample' });
  expect(orderby).toEqual([[expect.objectContaining({ sqlExpression: 'sample' }), false]]);
  expect(metrics).toEqual([
    { expressionType: 'SIMPLE', column: { column_name: 'diameter' }, aggregate: 'COUNT', label: '__spc_n' },
    { expressionType: 'SIMPLE', column: { column_name: 'diameter' }, aggregate: 'AVG', label: '__spc_mean' },
    { expressionType: 'SIMPLE', column: { column_name: 'diameter' }, aggregate: 'STDDEV_SAMP', label: '__spc_std' },
  ]);
});

test('a custom SQL value is aggregated as SQL', () => {
  const value: AdhocColumn = { sqlExpression: 'diameter * 1000', label: 'microns', expressionType: 'SQL' };
  expect(query({ value_column: value }).metrics?.[2]).toEqual({
    expressionType: 'SQL',
    sqlExpression: 'STDDEV_SAMP(diameter * 1000)',
    label: '__spc_std',
  });
});

test('sends the spc_xbar_s operation with the stats labels, sigma method and rules', () => {
  expect(operation()).toEqual({
    operation: 'spc_xbar_s',
    options: { stats: STATS, x: 'sample', sigma_method: 'mvlue', xbar_rules: [1, 2, 3, 4], s_rules: [1] },
  });
  const { options } = operation({ sigma_method: 'rmsdf', xbar_rule_4: false, s_rule_1: false, known_center: '74' });
  expect(options).toMatchObject({ sigma_method: 'rmsdf', xbar_rules: [1, 2, 3], s_rules: [], center: 74 });
  expect(operation({ sigma_method: 'uwave' }).options.sigma_method).toBe('uwave');
  expect(operation({ sigma_method: 'bogus' as never }).options.sigma_method).toBe('mvlue');
});

test('known values from columns', () => {
  const formData: Partial<SpcXbarSFormData> = { known_mode: 'columns', known_center_column: 'locked_center' };
  expect(query(formData).metrics?.slice(-1)).toEqual([
    { expressionType: 'SIMPLE', column: { column_name: 'locked_center' }, aggregate: 'MAX', label: '__spc_known_center' },
  ]);
  expect(operation(formData).options).toMatchObject({ center_column: '__spc_known_center' });
});

test('sends no operation and no metrics until subgroup and value are chosen', () => {
  expect(query({ value_column: undefined })).toMatchObject({ metrics: [], post_processing: [] });
  expect(query({ x_axis: undefined })).toMatchObject({ columns: [], post_processing: [] });
});
