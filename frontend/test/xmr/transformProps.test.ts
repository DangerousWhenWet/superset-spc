import { GenericDataType } from '@apache-superset/core/common';
import { supersetTheme } from '@apache-superset/core/theme';
import { ChartProps } from '@superset-ui/core';
import transformProps from '../../src/xmr/transformProps';

const rows = [
  { batch: 1, spc_x: 34.05, spc_x_cl: 34.1, spc_x_ucl: 35.2, spc_x_lcl: 33.0, spc_baseline: true },
  { batch: 2, spc_x: 34.4, spc_x_cl: 34.1, spc_x_ucl: 35.2, spc_x_lcl: 33.0, spc_baseline: true },
];

function chartProps(formData: Record<string, unknown>, query: Record<string, unknown> = { data: rows }) {
  return new ChartProps({
    width: 800,
    height: 600,
    formData: { datasource: '1__table', viz_type: 'spc_xmr', ...formData },
    queriesData: [query],
    theme: supersetTheme,
  });
}

type Option = {
  grid: unknown[];
  xAxis: { data: string[] }[];
  yAxis: { name: string }[];
  title?: { subtext: string }[];
  series: { name: string; lineStyle?: { color?: string } }[];
};

test('builds a two-panel chart labelled from the controls, themed from Superset', () => {
  const { width, height, echartOptions } = transformProps(chartProps({ x_column: 'batch', value_column: 'viscosity' }));
  const option = echartOptions as Option;
  expect([width, height]).toEqual([800, 600]);
  expect(option.grid).toHaveLength(2);
  expect(option.xAxis[0].data).toEqual(['1', '2']);
  expect(option.yAxis.map(axis => axis.name)).toEqual(['viscosity', 'Moving range']);
  expect(option.series.find(s => s.name === 'UCL')?.lineStyle?.color).toBe(supersetTheme.colorError);
  // the limits summary: the second row's moving range has no limits in this data, so only X is listed
  expect(option.title).toEqual([
    expect.objectContaining({ text: 'X 34.1 [33, 35.2]   σ̂ 0.366667   limits from all points' }),
  ]);
});

test('display controls and defaults for charts saved before they existed', () => {
  const single = transformProps(chartProps({ x_column: 'batch', value_column: 'viscosity', show_mr: false }));
  expect((single.echartOptions as Option).grid).toHaveLength(1);
  const specRows = rows.map(r => ({ ...r, spc_lsl: 33.5, spc_usl: 35 }));
  const withSpecs = transformProps(chartProps({ x_column: 'batch', value_column: 'viscosity' }, { data: specRows }));
  const names = (withSpecs.echartOptions as Option).series.map(s => s.name);
  expect(names).toEqual(expect.arrayContaining(['LSL', 'USL']));
});

test('a warning when the capability uses limits from points with signals', () => {
  const warned = (signals: number) => {
    const data = rows.map(r => ({ ...r, spc_cpk: 1.2, spc_capability_signals: signals }));
    const props = transformProps(chartProps({ x_column: 'batch', value_column: 'viscosity' }, { data }));
    return JSON.stringify((props.echartOptions as Option).title);
  };
  expect(warned(2)).toContain('Capability is not reliable: the points of the limits have signals (2)');
  expect(warned(0)).not.toContain('Capability is not reliable');
});

test('notes when the row limit cut off older points', () => {
  const props = transformProps(chartProps({ x_column: 'batch', value_column: 'viscosity', row_limit: 2 }));
  expect(JSON.stringify((props.echartOptions as Option).title)).toContain('·   Showing the latest 2 points');
});

test('formats temporal x values as dates', () => {
  const day = Date.UTC(2026, 2, 31);
  const props = transformProps(
    chartProps(
      { x_column: 'day', value_column: 'viscosity' },
      { data: [{ ...rows[0], day }], colnames: ['day', 'spc_x'], coltypes: [GenericDataType.Temporal, GenericDataType.Numeric] },
    ),
  );
  expect((props.echartOptions as Option).xAxis[0].data[0]).toMatch(/2026/);
});

test('drill to detail: the context-menu hook is passed on, and each point filters its own x value', () => {
  const onContextMenu = jest.fn();
  const props = new ChartProps({
    width: 800,
    height: 600,
    formData: { datasource: '1__table', viz_type: 'spc_xmr', x_column: 'batch', value_column: 'viscosity' },
    queriesData: [{ data: rows }],
    theme: supersetTheme,
    hooks: { onContextMenu },
  });
  const { onContextMenu: hook, pointFilters } = transformProps(props);
  expect(hook).toBe(onContextMenu);
  expect(pointFilters?.(1)).toEqual([{ col: 'batch', op: '==', val: 2, formattedVal: '2' }]);
});

test('title from a column: one value names the panel, several give a warning; formats and titles pass through', () => {
  const formData = {
    x_column: 'batch', value_column: 'value', y_axis_title_column: 'measurement', unit: 'cP', number_format: '.2f',
    x_axis_title: 'Batch number',
    show_limits_summary: false,
  };
  const one = transformProps(chartProps(formData, { data: rows.map(r => ({ ...r, measurement: 'Viscosity' })) }));
  const option = one.echartOptions as Option & { xAxis: { name: string }[]; title?: unknown };
  expect(option.yAxis[0].name).toBe('Viscosity (cP)');
  expect(option.xAxis[1].name).toBe('Batch number');
  expect(option.title).toBeUndefined();
  const mixed = transformProps(
    chartProps(formData, { data: rows.map((r, i) => ({ ...r, measurement: i ? 'Viscosity' : 'Density' })) }),
  );
  const mixedOption = mixed.echartOptions as Option;
  expect(mixedOption.yAxis[0].name).toBe('value (cP)');
  expect(mixedOption.title).toEqual([
    expect.objectContaining({ text: '⚠ This chart mixes 2 values of measurement. Filter it to one value.' }),
  ]);
});
