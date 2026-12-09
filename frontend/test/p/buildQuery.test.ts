import { AdhocMetric } from '@superset-ui/core';
import buildQuery from '../../src/p/buildQuery';
import { SpcPFormData } from '../../src/types';

const bad: AdhocMetric = {
  expressionType: 'SIMPLE',
  column: { column_name: 'defective' },
  aggregate: 'SUM',
  label: 'SUM(defective)',
};
const base: SpcPFormData = {
  datasource: '3__table',
  viz_type: 'spc_p',
  x_axis: 'sample',
  nonconforming_metric: bad,
  inspected_metric: 'count',
};

const query = (formData: Partial<SpcPFormData> = {}) => buildQuery({ ...base, ...formData }).queries[0];
const operation = (formData: Partial<SpcPFormData> = {}) =>
  query(formData).post_processing?.[0] as unknown as { operation: string; options: Record<string, unknown> };

test('groups by the subgroup and queries the two count metrics', () => {
  const { columns, metrics, orderby } = query();
  expect(columns?.[0]).toMatchObject({ sqlExpression: 'sample' });
  expect(metrics).toEqual([bad, 'count']);
  expect(orderby?.[0][1]).toBe(false);
});

test('sends the spc_p operation with the metric labels', () => {
  expect(operation()).toEqual({
    operation: 'spc_p',
    options: { nonconforming: 'SUM(defective)', inspected: 'count', x: 'sample', rules: [1, 2, 3, 4] },
  });
  expect(operation({ known_p: '0.2', p_rule_4: false }).options).toMatchObject({ p: 0.2, rules: [1, 2, 3] });
  expect(operation({ known_p: 'abc' }).options).not.toHaveProperty('p');
});

test('sends no operation until both metrics are chosen', () => {
  expect(query({ inspected_metric: undefined })).toMatchObject({ metrics: [bad], post_processing: [] });
});

test('a tooltip metric that repeats a count metric is not requested twice', () => {
  const { metrics } = query({ tooltip_metrics: [bad, 'max_line'], tooltip_columns: ['batch_id'] });
  expect(metrics?.map(metric => (typeof metric === 'string' ? metric : metric.label))).toEqual([
    'SUM(defective)',
    'count',
    'batch_id',
    'max_line',
  ]);
  expect(operation({ tooltip_metrics: [bad, 'max_line'] }).options.details).toEqual(['SUM(defective)', 'max_line']);
});

test('spec: the p chart draws spec limits too', () => {
  const { metrics } = query({ usl_column: 'max_rate', usl: 0.1 });
  expect(metrics).toEqual(
    expect.arrayContaining([
      { expressionType: 'SIMPLE', column: { column_name: 'max_rate' }, aggregate: 'MIN', label: '__spc_usl' },
    ]),
  );
  expect(operation({ usl_column: 'max_rate', usl: 0.1 }).options.spec).toEqual({ usl: 0.1, usl_column: '__spc_usl' });
});
