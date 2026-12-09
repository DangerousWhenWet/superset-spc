import { AdhocColumn } from '@superset-ui/core';
import { drillFilters } from '../../src/shared/drill';
import xmrPanel from '../../src/xmr/controlPanel';
import xbarRPanel from '../../src/xbarR/controlPanel';
import xbarSPanel from '../../src/xbarS/controlPanel';
import pPanel from '../../src/p/controlPanel';
import xmrQuery from '../../src/xmr/buildQuery';
import xbarRQuery from '../../src/xbarR/buildQuery';

test('a point filters the rows with its x value', () => {
  expect(drillFilters('batch', 4, '4')).toEqual([{ col: 'batch', op: '==', val: 4, formattedVal: '4' }]);
});

test('a time-grain subgroup filters its whole time bucket', () => {
  const start = Date.UTC(2026, 2, 2, 11);
  expect(drillFilters('measured_at', start, '2026-03-02 11:00', 'PT1H')).toEqual([
    { col: 'measured_at', op: '==', val: start, formattedVal: '2026-03-02 11:00', grain: 'PT1H' },
  ]);
});

test('a custom SQL x column is sent as it is, and a point without an x value has no filter', () => {
  const custom: AdhocColumn = { sqlExpression: 'lot || unit', label: 'unit', expressionType: 'SQL' };
  expect(drillFilters(custom, 'A7', 'A7')[0].col).toBe(custom);
  expect(drillFilters('batch', null, '')).toEqual([]);
  expect(drillFilters(undefined, 4, '4')).toEqual([]);
});

test('the hidden metrics control is in every chart and no query uses its metric', () => {
  const panels = [xmrPanel, xbarRPanel, xbarSPanel, pPanel];
  panels.forEach(panel => {
    const names = panel.controlPanelSections.flatMap(section =>
      (section?.controlSetRows ?? []).flat().map(item => (item as { name?: string } | null)?.name),
    );
    expect(names).toContain('metrics');
  });
  const formData = { datasource: '1__table', viz_type: 'spc_xmr', x_column: 'batch', value_column: 'viscosity' };
  const [xmr] = xmrQuery({ ...formData, metrics: ['count'] } as never).queries;
  expect(xmr.metrics).toBeUndefined();
  const rFormData = { datasource: '2__table', viz_type: 'spc_xbar_r', x_axis: 'sample', value_column: 'diameter' };
  const [xbarR] = xbarRQuery({ ...rFormData, metrics: ['count'] } as never).queries;
  expect(xbarR.metrics?.map(metric => (typeof metric === 'string' ? metric : metric.label))).not.toContain('count');
});
