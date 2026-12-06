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
  title?: { subtext: string };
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
  expect(option.title?.subtext).toBe('Showing the latest 2 subgroups');
});

test('p: a single panel of proportions', () => {
  const option = pTransformProps(chartProps('spc_p', { x_axis: 'sample' }, pRows)).echartOptions as Option;
  expect(option.grid).toHaveLength(1);
  expect(option.yAxis[0].name).toBe('Proportion nonconforming');
  expect(option.tooltip.formatter([{ dataIndex: 0 }])).toContain('<b>24%</b>');
});
