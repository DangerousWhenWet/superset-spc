import { AdhocColumn, AdhocMetric } from '@superset-ui/core';
import {
  listMetric,
  noCalculatedColumns,
  tooltipColumns,
  tooltipFields,
  tooltipMetrics,
} from '../../src/shared/tooltip';
import { SharedFormData } from '../../src/types';

const minBuilt: AdhocMetric = {
  expressionType: 'SIMPLE',
  column: { column_name: 'built_at' },
  aggregate: 'MIN',
  label: 'first built',
};
const formData = (extra: Partial<SharedFormData>): SharedFormData => ({
  datasource: '1__table',
  viz_type: 'spc_xbar_r',
  ...extra,
});

test('XmR fields are the tooltip columns, without the x column, repeats or tooltip metrics', () => {
  const fields = tooltipFields(
    formData({ tooltip_columns: ['serial', 'batch', 'operator', 'serial'], tooltip_metrics: [minBuilt] }),
    false,
    'batch',
  );
  expect(fields.map(field => [field.key, field.list])).toEqual([
    ['serial', false],
    ['operator', false],
  ]);
});

test('subgroup fields: ungrouped columns become lists, grouped ones keep their value, metrics come last', () => {
  const fields = tooltipFields(
    formData({ tooltip_columns: ['serial', 'shift'], tooltip_metrics: [minBuilt, 'count'] }),
    true,
    'lot',
    ['lot', 'shift'],
  );
  expect(fields.map(field => [field.key, field.list])).toEqual([
    ['serial', true],
    ['shift', false],
    ['first built', false],
    ['count', false],
  ]);
  expect(tooltipMetrics(fields)).toEqual([listMetric('serial'), minBuilt, 'count']);
  expect(tooltipColumns(fields)).toEqual(['serial', 'shift']);
});

test('no tooltip controls: no fields', () => {
  expect(tooltipFields(formData({}), true, 'lot')).toEqual([]);
  expect(tooltipFields(formData({ tooltip_columns: null, tooltip_metrics: null }), true, 'lot')).toEqual([]);
});

test('a list is the sorted distinct values as text, with the column quoted for PostgreSQL', () => {
  expect(listMetric('serial')).toEqual({
    expressionType: 'SQL',
    sqlExpression: `STRING_AGG(DISTINCT CAST("serial" AS TEXT), ', ' ORDER BY CAST("serial" AS TEXT))`,
    label: 'serial',
  });
  expect(listMetric('Part "A"').sqlExpression).toContain('CAST("Part ""A""" AS TEXT)');
  const custom: AdhocColumn = { sqlExpression: "lot || '-' || unit", label: 'unit id', expressionType: 'SQL' };
  expect(listMetric(custom)).toMatchObject({
    sqlExpression: `STRING_AGG(DISTINCT CAST((lot || '-' || unit) AS TEXT), ', ' ORDER BY CAST((lot || '-' || unit) AS TEXT))`,
    label: 'unit id',
  });
});

test('calculated columns cannot be listed, and the message says what to do instead', () => {
  const state = { options: [{ column_name: 'serial' }, { column_name: 'unit_id', expression: "lot || unit" }] };
  expect(noCalculatedColumns(['serial'], state)).toBe(false);
  expect(noCalculatedColumns([], state)).toBe(false);
  expect(noCalculatedColumns(undefined, state)).toBe(false);
  expect(noCalculatedColumns(['serial', 'unit_id'], state)).toMatch(/^unit_id: a calculated column .* Custom SQL/);
  const custom: AdhocColumn = { sqlExpression: 'lot || unit', label: 'unit_id', expressionType: 'SQL' };
  expect(noCalculatedColumns([custom], state)).toBe(false);
});
