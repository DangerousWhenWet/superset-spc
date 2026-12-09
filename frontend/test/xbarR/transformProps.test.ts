import { GenericDataType } from '@apache-superset/core/common';
import { supersetTheme } from '@apache-superset/core/theme';
import { ChartProps } from '@superset-ui/core';
import transformProps from '../../src/xbarR/transformProps';
import pTransformProps from '../../src/p/transformProps';

const xbarRows = [1, 2].map(sample => ({
  sample, spc_xbar: 74, spc_xbar_cl: 74, spc_xbar_ucl: 74.01, spc_xbar_lcl: 73.99, spc_r: 0.02, spc_r_cl: 0.02,
  spc_r_ucl: 0.05, spc_r_lcl: 0, spc_n: 5, spc_baseline: true,
}));
const pRows = [{ sample: 1, spc_p: 0.24, spc_p_cl: 0.23, spc_p_ucl: 0.41, spc_p_lcl: 0.05, spc_n: 50 }];

function chartProps(vizType: string, formData: Record<string, unknown>, data: unknown[]) {
  return new ChartProps({
    width: 800,
    height: 600,
    formData: { datasource: '2__table', viz_type: vizType, ...formData },
    queriesData: [{ data }],
    theme: supersetTheme,
  });
}

type Option = {
  grid: unknown[];
  xAxis: { data: string[]; name: string }[];
  yAxis: { name: string }[];
  title?: { subtext: string }[];
  tooltip: { formatter: (params: unknown) => string };
};

test('X-bar/R: averages over ranges, x labels from the subgroup column, subgroup sizes in the tooltip', () => {
  const props = transformProps(chartProps('spc_xbar_r', { x_axis: 'sample', value_column: 'diameter' }, xbarRows));
  const option = props.echartOptions as Option;
  expect(option.grid).toHaveLength(2);
  expect(option.yAxis.slice(0, 2).map(axis => axis.name)).toEqual(['Average diameter', 'Range']);
  expect(option.xAxis[1]).toMatchObject({ data: ['1', '2'], name: 'sample' });
  expect(option.tooltip.formatter([{ dataIndex: 0 }])).toContain('n = 5');
});

test('X-bar/R: the range panel can be hidden, and truncation counts subgroups', () => {
  const formData = { x_axis: 'sample', value_column: 'diameter', show_r: false, row_limit: 2 };
  const option = transformProps(chartProps('spc_xbar_r', formData, xbarRows)).echartOptions as Option;
  expect(option.grid).toHaveLength(1);
  expect(JSON.stringify(option.title)).toContain('·   Showing the latest 2 subgroups');
});

test('p: a single panel of proportions', () => {
  const option = pTransformProps(chartProps('spc_p', { x_axis: 'sample' }, pRows)).echartOptions as Option;
  expect(option.grid).toHaveLength(1);
  expect(option.yAxis[0].name).toBe('Proportion nonconforming');
  expect(option.tooltip.formatter([{ dataIndex: 0 }])).toContain('<b>24%</b>');
});

const { Numeric: Num, String: Str, Temporal } = GenericDataType;

test('tooltip fields: lists shortened after 10 values, dates as dates, missing values as a dash', () => {
  const serials = Array.from({ length: 12 }, (_, index) => `SN${index + 1}`).join(', ');
  const data = [
    { ...xbarRows[0], serial: serials, first: Date.UTC(2026, 10, 3, 10, 0), shift: null },
    { ...xbarRows[1], serial: 'SN13, SN14', first: Date.UTC(2026, 10, 3, 11, 0), shift: 'B' },
  ];
  const props = new ChartProps({
    width: 800,
    height: 600,
    formData: {
      datasource: '2__table',
      viz_type: 'spc_xbar_r',
      x_axis: 'sample',
      value_column: 'diameter',
      tooltip_columns: ['serial', 'shift'],
      tooltip_metrics: ['first'],
      exclude_mode: 'column',
      exclude_column: 'shift',
    },
    queriesData: [{ data, colnames: ['sample', 'serial', 'first', 'shift'], coltypes: [Num, Str, Temporal, Str] }],
    theme: supersetTheme,
  });
  const option = transformProps(props).echartOptions as Option;
  const first = option.tooltip.formatter([{ dataIndex: 0 }]);
  expect(first).toContain('serial: SN1, SN2, SN3, SN4, SN5, SN6, SN7, SN8, SN9, SN10 and 2 more');
  expect(first).toContain('shift: –');
  expect(first).toMatch(/first: 2026-11-03 \d\d:00/);
  expect(option.tooltip.formatter([{ dataIndex: 1 }])).toContain('serial: SN13, SN14');
});

test('drill to detail: a time-grain subgroup filters its time bucket; a column subgroup ignores the grain', () => {
  const hour = Date.UTC(2026, 2, 2, 11);
  const timed = new ChartProps({
    width: 800,
    height: 600,
    formData: {
      datasource: '2__table', viz_type: 'spc_xbar_r', x_axis: 'measured_at', time_grain_sqla: 'PT1H',
      value_column: 'diameter',
    },
    queriesData: [{ data: [{ ...xbarRows[0], measured_at: hour }], colnames: ['measured_at'], coltypes: [Temporal] }],
    theme: supersetTheme,
  });
  expect(transformProps(timed).pointFilters?.(0)).toEqual([
    { col: 'measured_at', op: '==', val: hour, formattedVal: expect.stringMatching(/^2026-03-02/), grain: 'PT1H' },
  ]);
  const bySample = chartProps('spc_xbar_r', { x_axis: 'sample', time_grain_sqla: 'P1D', value_column: 'diameter' }, xbarRows);
  expect(transformProps(bySample).pointFilters?.(1)).toEqual([{ col: 'sample', op: '==', val: 2, formattedVal: '2' }]);
});
