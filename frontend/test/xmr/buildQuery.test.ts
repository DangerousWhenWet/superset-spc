import { AdhocColumn } from '@superset-ui/core';
import buildQuery from '../../src/xmr/buildQuery';
import { SpcXmrFormData } from '../../src/types';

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
    {
      operation: 'spc_xmr',
      options: { value: 'viscosity', x: 'batch', x_rules: [1, 2, 3, 4], mr_rules: [1] },
    },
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
    {
      operation: 'spc_xmr',
      options: { value: 'scaled', x: 'batch', x_rules: [1, 2, 3, 4], mr_rules: [1] },
    },
  ]);
});

test('sends no operation until both columns are chosen', () => {
  const [query] = buildQuery({ ...formData, value_column: undefined }).queries;
  expect(query.columns).toEqual(['batch']);
  expect(query.post_processing).toEqual([]);
});

function options(extra: Partial<SpcXmrFormData>) {
  const [query] = buildQuery({ ...formData, ...extra }).queries;
  const [rule] = query.post_processing ?? [];
  return (rule as unknown as { options: Record<string, unknown> }).options;
}

test('defaults: all rules, no baseline or exclusion sent', () => {
  expect(options({})).toEqual({ value: 'viscosity', x: 'batch', x_rules: [1, 2, 3, 4], mr_rules: [1] });
});

test('rule checkboxes select the rules', () => {
  expect(options({ x_rule_2: false, x_rule_4: false, mr_rule_1: false })).toMatchObject({
    x_rules: [1, 3],
    mr_rules: [],
  });
});

test('baseline modes map to the operation options', () => {
  expect(options({ baseline_mode: 'first_n', baseline_n: '19' }).baseline).toEqual({ mode: 'first_n', n: 19 });
  expect(options({ baseline_mode: 'x_range', baseline_start: '', baseline_end: ' 20 ' }).baseline).toEqual({
    mode: 'x_range',
    start: null,
    end: '20',
  });
  expect(options({ baseline_mode: 'column', baseline_column: 'trial' }).baseline).toEqual({
    mode: 'column',
    column: 'trial',
  });
  // incomplete settings fall back to the default (all points)
  expect(options({ baseline_mode: 'first_n', baseline_n: '' })).not.toHaveProperty('baseline');
  expect(options({ baseline_mode: 'x_range' })).not.toHaveProperty('baseline');
  expect(options({ baseline_mode: 'column', baseline_column: null })).not.toHaveProperty('baseline');
});

test('exclusions map to the operation options', () => {
  expect(options({ exclude_mode: 'x', exclude_x: '4, 17,, ' }).exclude).toEqual({ x: ['4', '17'] });
  expect(options({ exclude_mode: 'column', exclude_column: 'special' }).exclude).toEqual({ column: 'special' });
  expect(options({ exclude_mode: 'none', exclude_x: '4' })).not.toHaveProperty('exclude');
});

test('known values are sent only when they are numbers', () => {
  expect(options({ known_center: '34', known_sigma: 0.45 })).toMatchObject({ center: 34, sigma: 0.45 });
  expect(options({ known_center: 'abc', known_sigma: '' })).not.toHaveProperty('center');
  expect(options({ known_center: 'abc', known_sigma: '' })).not.toHaveProperty('sigma');
});

test('known values from columns: the columns are queried and named in the options', () => {
  const extra: Partial<SpcXmrFormData> = {
    known_mode: 'columns',
    known_center_column: 'locked_center',
    known_sigma_column: 'locked_sigma',
  };
  const [query] = buildQuery({ ...formData, ...extra }).queries;
  expect(query.columns).toEqual(['batch', 'viscosity', 'locked_center', 'locked_sigma']);
  expect(options(extra)).toMatchObject({ center_column: 'locked_center', sigma_column: 'locked_sigma' });
  // one column is enough; the other value is estimated
  expect(options({ known_mode: 'columns', known_sigma_column: 'locked_sigma' })).not.toHaveProperty('center_column');
});

test('only the chosen kind of known values is sent, so typed values and columns never conflict', () => {
  const both: Partial<SpcXmrFormData> = {
    known_center: '34',
    known_sigma: '0.5',
    known_center_column: 'locked_center',
    known_sigma_column: 'locked_sigma',
  };
  const typed = options({ ...both, known_mode: 'typed' });
  expect(typed).toMatchObject({ center: 34, sigma: 0.5 });
  expect(typed).not.toHaveProperty('center_column');
  expect(options(both)).toEqual(typed); // older charts have no known_mode: typed
  const columns = options({ ...both, known_mode: 'columns' });
  expect(columns).toMatchObject({ center_column: 'locked_center', sigma_column: 'locked_sigma' });
  expect(columns).not.toHaveProperty('center');
  expect(columns).not.toHaveProperty('sigma');
  const [query] = buildQuery({ ...formData, ...both, known_mode: 'typed' }).queries;
  expect(query.columns).toEqual(['batch', 'viscosity']);
});

test('flag columns used by the baseline or exclusion are queried too, once', () => {
  const [query] = buildQuery({
    ...formData,
    baseline_mode: 'column',
    baseline_column: 'trial',
    exclude_mode: 'column',
    exclude_column: 'trial',
  }).queries;
  expect(query.columns).toEqual(['batch', 'viscosity', 'trial']);
  const [unused] = buildQuery({ ...formData, baseline_mode: 'all', baseline_column: 'trial' }).queries;
  expect(unused.columns).toEqual(['batch', 'viscosity']);
});

const operationOptions = (data: SpcXmrFormData) => {
  const [rule] = buildQuery(data).queries[0].post_processing ?? [];
  return (rule as unknown as { options: Record<string, unknown> } | undefined)?.options;
};

test('tooltip columns are selected and sent to the operation as details', () => {
  const data = { ...formData, tooltip_columns: ['serial', 'batch', 'operator'] };
  expect(buildQuery(data).queries[0].columns).toEqual(['batch', 'viscosity', 'serial', 'operator']);
  expect(operationOptions(data)?.details).toEqual(['serial', 'operator']);
  expect(operationOptions(formData)).not.toHaveProperty('details');
});

test('a Y-axis title column is selected and copied to the result', () => {
  const data = { ...formData, y_axis_title_column: 'measurement', tooltip_columns: ['measurement', 'serial'] };
  expect(buildQuery(data).queries[0].columns).toEqual(['batch', 'viscosity', 'measurement', 'serial']);
  expect(operationOptions(data)?.details).toEqual(['measurement', 'serial']);
});

test('spec: typed values and the spec columns, which the query selects for each row', () => {
  const [query] = buildQuery({ ...formData, lsl: '33', usl: 36, target_column: 'nominal', usl_column: 'usl' }).queries;
  expect(query.columns).toEqual(['batch', 'viscosity', 'usl', 'nominal']);
  const [rule] = query.post_processing ?? [];
  const { options } = rule as unknown as { options: Record<string, unknown> };
  expect(options.spec).toEqual({ lsl: 33, usl: 36, usl_column: 'usl', target_column: 'nominal' });
  const [plainRule] = buildQuery(formData).queries[0].post_processing ?? [];
  expect((plainRule as unknown as { options: Record<string, unknown> }).options).not.toHaveProperty('spec');
});

test('phase: the query selects the phase column, and the operation copies it', () => {
  const revision = { sqlExpression: "CASE WHEN batch < 20 THEN 'A' ELSE 'B' END", label: 'revision', expressionType: 'SQL' };
  const [query] = buildQuery({ ...formData, phase_column: revision as AdhocColumn }).queries;
  expect(query.columns).toEqual(['batch', 'viscosity', revision]);
  const [rule] = query.post_processing ?? [];
  expect((rule as unknown as { options: Record<string, unknown> }).options.phase).toBe('revision');
});

test('limits for each phase: sent only with a phase column', () => {
  expect(operationOptions({ ...formData, phase_column: 'revision', phase_limits: true })?.stages).toBe(true);
  expect(operationOptions({ ...formData, phase_column: 'revision' })).not.toHaveProperty('stages');
  expect(operationOptions({ ...formData, phase_limits: true })).not.toHaveProperty('stages');
});
