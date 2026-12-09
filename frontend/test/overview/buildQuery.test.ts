import buildQuery from '../../src/overview/buildQuery';
import { SpcOverviewFormData } from '../../src/types';

const formData: SpcOverviewFormData = {
  datasource: '4__table',
  viz_type: 'spc_overview',
  series_column: 'measurement',
  x_column: 'measured_at',
  value_column: 'value',
  row_limit: 50000,
};

test('queries raw records of all series, newest first, without grouping', () => {
  const [query] = buildQuery(formData).queries;
  expect(query.columns).toEqual(['measurement', 'measured_at', 'value']);
  expect(query.metrics).toBeUndefined();
  expect(query.orderby).toEqual([['measured_at', false]]);
  expect(query.row_limit).toBe(50000);
  expect(query.post_processing).toEqual([
    {
      operation: 'spc_overview',
      options: { series: 'measurement', value: 'value', x: 'measured_at', x_rules: [1, 2, 3, 4], mr_rules: [1] },
    },
  ]);
});

test('optional columns are queried and named in the options; empty ones are left out', () => {
  const [query] = buildQuery({
    ...formData,
    baseline_mode: 'column',
    baseline_column: 'trial',
    known_sigma_column: 'locked_sigma',
    lsl_column: null,
    usl_column: 'usl',
    recent_points: '10',
    trend_points: 30,
    x_rule_4: false,
  }).queries;
  expect(query.columns).toEqual(['measurement', 'measured_at', 'value', 'trial', 'locked_sigma', 'usl']);
  expect(query.post_processing?.[0]).toEqual({
    operation: 'spc_overview',
    options: {
      series: 'measurement',
      value: 'value',
      x: 'measured_at',
      baseline: { mode: 'column', column: 'trial' },
      sigma_column: 'locked_sigma',
      usl: 'usl',
      recent: 10,
      points: 30,
      x_rules: [1, 2, 3],
      mr_rules: [1],
    },
  });
});

test('no operation until the series, x and value columns are set', () => {
  const [query] = buildQuery({ ...formData, series_column: undefined }).queries;
  expect(query.post_processing).toEqual([]);
});
