import { AdhocColumn } from '@superset-ui/core';
import buildQuery from '../src/plugin/buildQuery';
import { SpcXmrFormData } from '../src/types';

const formData: SpcXmrFormData = {
  datasource: '1__table',
  viz_type: 'spc_xmr',
  x_column: 'batch',
  value_column: 'viscosity',
  row_limit: 500,
};

test('queries raw records of the x and value columns', () => {
  const [query] = buildQuery(formData).queries;
  expect(query.columns).toEqual(['batch', 'viscosity']);
  // an empty metrics list would make Superset GROUP BY every column
  expect(query.metrics).toBeUndefined();
  expect(JSON.parse(JSON.stringify(query))).not.toHaveProperty('metrics');
});

test('takes the latest points: newest first, limited to row_limit', () => {
  const [query] = buildQuery(formData).queries;
  expect(query.orderby).toEqual([['batch', false]]);
  expect(query.row_limit).toBe(500);
});

test('sends the spc_xmr post-processing operation with column labels', () => {
  const [query] = buildQuery(formData).queries;
  expect(query.post_processing).toEqual([
    { operation: 'spc_xmr', options: { value: 'viscosity', x: 'batch' } },
  ]);
});

test('uses the labels of SQL expression columns', () => {
  const value: AdhocColumn = {
    sqlExpression: 'viscosity * 10',
    label: 'scaled',
    expressionType: 'SQL',
  };
  const [query] = buildQuery({ ...formData, value_column: value }).queries;
  expect(query.columns).toEqual(['batch', value]);
  expect(query.post_processing).toEqual([
    { operation: 'spc_xmr', options: { value: 'scaled', x: 'batch' } },
  ]);
});

test('sends no operation until both columns are chosen', () => {
  const [query] = buildQuery({ ...formData, value_column: undefined }).queries;
  expect(query.columns).toEqual(['batch']);
  expect(query.post_processing).toEqual([]);
});
