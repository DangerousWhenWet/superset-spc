import { supersetTheme } from '@apache-superset/core/theme';
import { ChartProps } from '@superset-ui/core';
import transformProps from '../../src/xbarS/transformProps';

// the second subgroup has a single reading: no standard deviation, so no S point or limits
const rows = [
  { sample: 1, spc_xbar: 74, spc_xbar_cl: 74, spc_xbar_ucl: 74.01, spc_xbar_lcl: 73.99, spc_s: 0.009, spc_s_cl: 0.009,
    spc_s_ucl: 0.02, spc_s_lcl: 0, spc_n: 5, spc_baseline: true },
  { sample: 2, spc_xbar: 74.004, spc_xbar_cl: 74, spc_xbar_ucl: 74.03, spc_xbar_lcl: 73.97, spc_s: null,
    spc_s_cl: null, spc_s_ucl: null, spc_s_lcl: null, spc_n: 1, spc_baseline: true },
];

function chartProps(formData: Record<string, unknown>) {
  return new ChartProps({
    width: 800,
    height: 600,
    formData: { datasource: '2__table', viz_type: 'spc_xbar_s', ...formData },
    queriesData: [{ data: rows }],
    theme: supersetTheme,
  });
}

type Option = {
  grid: unknown[];
  xAxis: { data: string[]; name: string }[];
  yAxis: { name: string }[];
  tooltip: { formatter: (params: unknown) => string };
};

test('X-bar/S: averages over standard deviations, subgroup sizes in the tooltip', () => {
  const option = transformProps(chartProps({ x_axis: 'sample', value_column: 'diameter' })).echartOptions as Option;
  expect(option.grid).toHaveLength(2);
  expect(option.yAxis.slice(0, 2).map(axis => axis.name)).toEqual(['Average diameter', 'Standard deviation']);
  expect(option.xAxis[1]).toMatchObject({ data: ['1', '2'], name: 'sample' });
  expect(option.tooltip.formatter([{ dataIndex: 0 }])).toContain('n = 5');
  const single = option.tooltip.formatter([{ dataIndex: 1 }]);
  expect(single).toContain('n = 1');
  expect(single).not.toContain('NaN');
});

test('X-bar/S: the standard deviation panel can be hidden', () => {
  const formData = { x_axis: 'sample', value_column: 'diameter', show_s: false };
  expect((transformProps(chartProps(formData)).echartOptions as Option).grid).toHaveLength(1);
});
