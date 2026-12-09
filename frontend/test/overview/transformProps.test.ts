import { GenericDataType } from '@apache-superset/core/common';
import { supersetTheme } from '@apache-superset/core/theme';
import { ChartProps } from '@superset-ui/core';
import transformProps from '../../src/overview/transformProps';

const rows = [
  {
    measurement: 'thickness_D', spc_status: 'signal', spc_signals: 3, spc_rules: '1, 2', spc_note: '', spc_points: 500,
    spc_last_x: Date.UTC(2026, 0, 21, 19), spc_latest: 2.52, spc_center: 2.5, spc_lcl: 2.47, spc_ucl: 2.53,
    spc_sigma: 0.01, spc_lsl: 2.455, spc_usl: 2.545, spc_cpk: 1.5, spc_trend: [2.5, null, 2.54],
    spc_trend_signal: [false, false, true], spc_trend_baseline: [false, false, false],
  },
  {
    measurement: 'width_A', spc_status: 'in_control', spc_signals: 0, spc_rules: '', spc_note: '', spc_points: 500,
    spc_last_x: Date.UTC(2026, 0, 21, 19), spc_latest: 10.01, spc_center: 10, spc_lcl: 9.94, spc_ucl: 10.06,
    spc_sigma: 0.02, spc_lsl: null, spc_usl: null, spc_cpk: null, spc_trend: [10, 10.01],
    spc_trend_signal: [false, false], spc_trend_baseline: [true, true],
  },
];
const colnames = Object.keys(rows[0]);
const coltypes = colnames.map(name => (name === 'spc_last_x' ? GenericDataType.Temporal : GenericDataType.Numeric));
const setDataMask = jest.fn();

function props(formData: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  return transformProps(
    new ChartProps({
      width: 800,
      height: 400,
      formData: {
        datasource: '4__table',
        viz_type: 'spc_overview',
        series_column: 'measurement',
        x_column: 'measured_at',
        value_column: 'value',
        row_limit: 50000,
        lsl_column: 'lsl',
        ...formData,
      },
      queriesData: [{ data: rows, colnames, coltypes }],
      theme: supersetTheme,
      hooks: { setDataMask },
      ...extra,
    }),
  );
}

test('one row per series, from the operation result', () => {
  const { rows: overview, showCpk, note, recent, seriesLabel } = props();
  expect(overview.map(row => [row.name, row.status, row.signals, row.rules])).toEqual([
    ['thickness_D', 'signal', 3, '1, 2'],
    ['width_A', 'in_control', 0, ''],
  ]);
  expect(overview[0].lastX).toMatch(/^2026-01-21/);
  expect(overview[0].trend).toEqual([2.5, null, 2.54]);
  expect(overview[0].trendSignal).toEqual([false, false, true]);
  expect([showCpk, note, recent, seriesLabel]).toEqual([true, undefined, 25, 'measurement']);
});

test('without spec columns there is no Cpk; only signals hides the series in control', () => {
  expect(props({ lsl_column: null }).showCpk).toBe(false);
  expect(props({ only_signals: true }).rows.map(row => row.name)).toEqual(['thickness_D']);
});

test('a note when the row limit leaves out the oldest points', () => {
  expect(props({ row_limit: 1000 }).note).toBe('The row limit (1000) leaves out the oldest points.');
});

test('values in the number format, or 5 significant digits', () => {
  expect(props().formatValue(2.123456)).toBe('2.1235');
  expect(props({ number_format: '.2f' }).formatValue(2.123456)).toBe('2.12');
});

test('a click cross-filters to the series; a second click on the selected series clears the filter', () => {
  const { rows: overview, crossFilter, setDataMask: hook } = props({}, { emitCrossFilters: true });
  expect(hook).toBe(setDataMask);
  expect(crossFilter(overview[0])).toEqual({
    extraFormData: { filters: [{ col: 'measurement', op: 'IN', val: ['thickness_D'] }] },
    filterState: { value: ['thickness_D'], selectedValues: ['thickness_D'], label: 'thickness_D' },
  });
  const selected = props({}, { emitCrossFilters: true, filterState: { selectedValues: ['thickness_D'] } });
  expect(selected.selected).toEqual(['thickness_D']);
  expect(selected.crossFilter(selected.rows[0])).toEqual({
    extraFormData: { filters: [] },
    filterState: { value: null, selectedValues: null },
  });
  // without cross-filters (e.g. in Explore) a click does nothing
  expect(props().setDataMask).toBeUndefined();
});

test('drill to detail selects the rows of a series', () => {
  const { rows: overview, drillFilters } = props();
  expect(drillFilters(overview[1])).toEqual([
    { col: 'measurement', op: '==', val: 'width_A', formattedVal: 'width_A' },
  ]);
});
