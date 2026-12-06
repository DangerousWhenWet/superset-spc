import { supersetTheme } from '@apache-superset/core/theme';
import { ChartProps } from '@superset-ui/core';
import transformProps from '../src/plugin/transformProps';

const rows = [
  { batch: 1, spc_x: 34.05, spc_x_cl: 34.1, spc_any_signal: false },
  { batch: 2, spc_x: 34.4, spc_x_cl: 34.1, spc_any_signal: false },
];

function chartProps(formData: Record<string, unknown>, data: unknown[] = rows) {
  return new ChartProps({
    width: 800,
    height: 600,
    formData: { datasource: '1__table', viz_type: 'spc_xmr', ...formData },
    queriesData: [{ data }],
    theme: supersetTheme,
  });
}

test('passes the spc_xmr rows and column labels through', () => {
  const props = transformProps(
    chartProps({ x_column: 'batch', value_column: 'viscosity', row_limit: 500 }),
  );
  expect(props).toEqual({
    width: 800,
    height: 600,
    rows,
    xLabel: 'batch',
    valueLabel: 'viscosity',
    rowLimit: 500,
  });
});

test('handles an empty result and missing controls', () => {
  const props = transformProps(chartProps({}, []));
  expect(props.rows).toEqual([]);
  expect(props.xLabel).toBe('');
  expect(props.rowLimit).toBeUndefined();
});
