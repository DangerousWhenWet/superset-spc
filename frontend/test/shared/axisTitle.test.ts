import { AdhocColumn } from '@superset-ui/core';
import { TITLE_MAX, TITLE_MIN, titleColumns, titleDetails, titleFromRows, titleMetrics } from '../../src/shared/axisTitle';
import { SharedFormData } from '../../src/types';

const formData = (column?: SharedFormData['y_axis_title_column']): SharedFormData => ({
  datasource: '1__table',
  viz_type: 'spc_xmr',
  y_axis_title_column: column,
});

test('no title column: nothing to query and no title', () => {
  expect(titleColumns(formData())).toEqual([]);
  expect(titleMetrics(formData())).toEqual([]);
  expect(titleDetails(formData(), true)).toEqual([]);
  expect(titleFromRows(formData(), [{ measurement: 'a' }], false)).toEqual({});
});

test('XmR reads the column; subgroup charts read its MIN and MAX per subgroup', () => {
  expect(titleColumns(formData('measurement'))).toEqual(['measurement']);
  expect(titleDetails(formData('measurement'), false)).toEqual(['measurement']);
  expect(titleDetails(formData('measurement'), true)).toEqual([TITLE_MIN, TITLE_MAX]);
  expect(titleMetrics(formData('measurement'))).toEqual([
    { expressionType: 'SIMPLE', column: { column_name: 'measurement' }, aggregate: 'MIN', label: TITLE_MIN },
    { expressionType: 'SIMPLE', column: { column_name: 'measurement' }, aggregate: 'MAX', label: TITLE_MAX },
  ]);
  const custom: AdhocColumn = { sqlExpression: 'LOWER(name)', label: 'name', expressionType: 'SQL' };
  expect(titleMetrics(formData(custom)).map(metric => (metric as { sqlExpression?: string }).sqlExpression)).toEqual([
    'MIN(LOWER(name))',
    'MAX(LOWER(name))',
  ]);
});

test('one value gives the title; more than one gives a warning', () => {
  const xmr = formData('measurement');
  expect(titleFromRows(xmr, [{ measurement: 'Diameter' }, { measurement: 'Diameter' }], false)).toEqual({
    value: 'Diameter',
  });
  expect(titleFromRows(xmr, [{ measurement: 'Diameter' }, { measurement: 'Length' }, { measurement: 'Mass' }], false))
    .toEqual({ warning: 'This chart mixes 3 values of measurement. Filter it to one value.' });
  expect(titleFromRows(xmr, [{ measurement: null }], false)).toEqual({});
  const same = { [TITLE_MIN]: 'Diameter', [TITLE_MAX]: 'Diameter' };
  expect(titleFromRows(xmr, [same, same], true)).toEqual({ value: 'Diameter' });
  // a subgroup with two values, or subgroups with different values
  expect(titleFromRows(xmr, [{ [TITLE_MIN]: 'Diameter', [TITLE_MAX]: 'Length' }], true).warning).toMatch(/more than one/);
  expect(titleFromRows(xmr, [same, { [TITLE_MIN]: 'Length', [TITLE_MAX]: 'Length' }], true).warning).toMatch(
    /more than one value of measurement/,
  );
});
