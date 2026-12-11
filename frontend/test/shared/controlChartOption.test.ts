import type { LineSeriesOption } from 'echarts/charts';
import buildControlChartOption, {
  ChartOptionInput,
  ChartPalette,
  ChartSpec,
  COMPACT_WIDTH,
  phaseChanges,
} from '../../src/shared/controlChartOption';
import { SpcRow } from '../../src/types';

const palette: ChartPalette = {
  text: 'TEXT',
  textSecondary: 'TEXT2',
  background: 'BG',
  split: 'SPLIT',
  limit: 'LIMIT',
  signal: 'SIGNAL',
  baseline: 'BASE',
  spec: 'SPEC',
  zone: 'ZONE',
  fontFamily: 'sans',
};

function row(x: number, extra: Partial<SpcRow> = {}): SpcRow {
  return {
    batch: x, spc_x: 10 + x, spc_x_cl: 12, spc_x_ucl: 15, spc_x_lcl: 9,
    spc_x_rule_1: false, spc_x_rule_2: false, spc_x_rule_3: false, spc_x_rule_4: false,
    spc_mr: x === 1 ? null : 1, spc_mr_cl: 1, spc_mr_ucl: 3.27, spc_mr_lcl: 0, spc_mr_rule_1: false,
    spc_baseline: true, spc_excluded: false, spc_any_signal: false,
    ...extra,
  };
}

const rows = [
  row(1),
  row(2, { spc_excluded: true, spc_baseline: false }),
  row(3),
  row(4, { spc_baseline: false, spc_x_rule_1: true, spc_any_signal: true }),
  row(5, { spc_baseline: false, spc_x_rule_3: true, spc_any_signal: true }),
];

const XMR: ChartSpec = {
  upper: { column: 'spc_x', name: 'viscosity', markExcluded: true },
  lower: { column: 'spc_mr', name: 'Moving range', pairedBaseline: true },
};

type Size = Partial<Pick<ChartOptionInput, 'width' | 'height'>>;

function input(display: Partial<ChartOptionInput['display']> = {}, size: Size = {}, spec = XMR): ChartOptionInput {
  return {
    spec,
    rows,
    xLabels: rows.map(r => String(r.batch)),
    xAxisTitle: 'batch',
    width: 800,
    height: 600,
    palette,
    display: { showLower: true, upperShare: 60, shadeBaseline: true, showZones: false, ...display },
    ...size,
  };
}

type Option = {
  grid: { top: number; height: number; left: number; right: number }[];
  yAxis: { name?: string }[];
  series: LineSeriesOption[];
  tooltip: { formatter: (params: unknown) => string };
  dataZoom: { xAxisIndex: number[] }[];
  axisPointer: { link: unknown[] };
};

const build = (display?: Partial<ChartOptionInput['display']>, size?: Size, spec?: ChartSpec) =>
  buildControlChartOption(input(display, size, spec)) as unknown as Option;
const byName = (option: Option, name: string, axis = 0) =>
  option.series.find(s => s.name === name && s.xAxisIndex === axis)!;

test('X and mR panels share x positions, tooltips and zoom', () => {
  const option = build();
  expect(option.grid).toHaveLength(2);
  expect(option.axisPointer.link).toEqual([{ xAxisIndex: 'all' }]);
  expect(option.dataZoom.every(zoom => zoom.xAxisIndex.length === 2)).toBe(true);
  // the X panel gets its share of the space both panels divide
  const [x, mr] = option.grid;
  expect(x.height / (x.height + mr.height)).toBeCloseTo(0.6, 2);
  expect(mr.top).toBeGreaterThan(x.top + x.height);
});

test('hiding the mR panel leaves one full-height panel', () => {
  const option = build({ showLower: false });
  expect(option.grid).toHaveLength(1);
  expect(option.series.every(s => s.xAxisIndex === 0)).toBe(true);
  expect(option.series.map(s => s.name)).not.toContain('Moving range');
});

test('limit and center lines come from the per-row columns', () => {
  const option = build();
  expect(byName(option, 'UCL').data).toEqual([15, 15, 15, 15, 15]);
  expect(byName(option, 'CL').data).toEqual([12, 12, 12, 12, 12]);
  expect(byName(option, 'UCL', 1).data).toEqual([3.27, 3.27, 3.27, 3.27, 3.27]);
  expect(byName(option, 'UCL').lineStyle?.color).toBe('LIMIT');
});

test('points are colored by signal and excluded points are hollow', () => {
  const data = byName(build(), 'viscosity').data as { value: number; itemStyle: Record<string, unknown> }[];
  expect(data.map(d => d.value)).toEqual([11, 12, 13, 14, 15]);
  expect(data[0].itemStyle).toMatchObject({ color: 'TEXT' });
  expect(data[1].itemStyle).toMatchObject({ color: 'BG', borderColor: 'TEXT' });
  expect(data[3].itemStyle).toMatchObject({ color: 'LIMIT' });
  expect(data[4].itemStyle).toMatchObject({ color: 'SIGNAL' });
});

test('baseline shading follows spc_baseline as full-width bands, and mR ranges need both points in it', () => {
  const option = build();
  const band = byName(option, 'baseline') as unknown as { data: (number | null)[]; barWidth: string; yAxisIndex: number };
  expect(band.data).toEqual([1, null, 1, null, null]);
  expect(band.barWidth).toBe('100%');
  expect(band.yAxisIndex).toBe(2); // the X panel's hidden 0-1 axis, after the two value axes
  expect((byName(option, 'baseline', 1) as unknown as { data: unknown[] }).data).toEqual([null, null, null, null, null]);
  expect(build({ shadeBaseline: false }).series.some(s => s.name === 'baseline')).toBe(false);
  // the zoom slider previews the first series on the axis: it must be the data, not the shading
  expect(option.series[0].name).toBe('viscosity');
});

test('numbers are shown with five significant digits and no trailing zeros', () => {
  const html = build().tooltip.formatter([{ dataIndex: 3 }]);
  expect(html).toContain('UCL 3.27)');
  expect(html).not.toMatch(/\d\.\d*0[ )<]/);
});

test('optional zone and specification lines', () => {
  expect(build().series.filter(s => s.name?.toString().includes('σ'))).toHaveLength(0);
  const zones = build({ showZones: true }).series.filter(s => s.name?.toString().includes('σ'));
  expect(zones.map(s => s.name)).toEqual(['+1σ', '−1σ', '+2σ', '−2σ']);
  expect(zones[0].data?.[0]).toBeCloseTo(13); // 12 + (15 - 12) / 3
});

test('tooltip names the value, limits and signals in words', () => {
  const html = build().tooltip.formatter([{ dataIndex: 3 }]);
  expect(html).toContain('viscosity: <b>14</b>');
  expect(html).toContain('UCL 15');
  expect(html).toContain('Rule 1: beyond the control limits');
  expect(build().tooltip.formatter([{ dataIndex: 1 }])).toContain('Excluded from the limit calculation');
});

test('narrow charts drop labels, titles and the zoom slider, and keep slim margins', () => {
  const option = build({}, { width: COMPACT_WIDTH - 1 });
  const [x] = option.grid;
  expect(x.left + x.right).toBeLessThanOrEqual(60);
  expect(option.series.every(s => !(s.endLabel as { show?: boolean } | undefined)?.show)).toBe(true);
  expect(option.yAxis.every(axis => !axis.name)).toBe(true);
  expect(option.dataZoom).toHaveLength(1);
  // limits stay available in the tooltip
  expect(option.tooltip.formatter([{ dataIndex: 3 }])).toContain('UCL 15');
});

// subgroup charts: per-subgroup sizes and limits, a range panel without paired baseline, proportions as percentages
const subgroupRows: SpcRow[] = [
  { lot: 1, spc_p: 0.24, spc_p_cl: 0.2, spc_p_ucl: 0.37, spc_p_lcl: 0.03, spc_n: 50, spc_p_rule_1: false, spc_baseline: true },
  { lot: 2, spc_p: 0.45, spc_p_cl: 0.2, spc_p_ucl: 0.4, spc_p_lcl: 0, spc_n: 40, spc_p_rule_1: true, spc_baseline: true },
];
const P: ChartSpec = { upper: { column: 'spc_p', name: 'Proportion nonconforming', percent: true }, showSize: true };
type AxisLabels = { yAxis: { axisLabel: { formatter?: (value: number) => string } }[] };
const buildP = () =>
  buildControlChartOption({ ...input({}, {}, P), rows: subgroupRows, xLabels: ['1', '2'] }) as unknown as Option &
    AxisLabels;

test('a chart without a lower panel draws one panel even when the lower panel is "shown"', () => {
  const option = buildP();
  expect(option.grid).toHaveLength(1);
  expect(option.series.every(s => s.xAxisIndex === 0)).toBe(true);
});

test('proportions show as percentages, and the tooltip gives the subgroup size', () => {
  const option = buildP();
  const html = option.tooltip.formatter([{ dataIndex: 1 }]);
  expect(html).toContain('Proportion nonconforming: <b>45%</b>');
  expect(html).toContain('UCL 40%');
  expect(html).toContain('n = 40');
  expect(html).toContain('Rule 1: beyond the control limits');
  expect(option.yAxis[0].axisLabel.formatter?.(0.125)).toBe('12.5%');
  expect(byName(option, 'UCL').data).toEqual([0.37, 0.4]); // limits step with the subgroup size
});

test('a range panel shades each subgroup with its own baseline flag and marks excluded subgroups', () => {
  const R: ChartSpec = {
    upper: { column: 'spc_x', name: 'Average', markExcluded: true },
    lower: { column: 'spc_mr', name: 'Range', markExcluded: true },
  };
  const option = build({}, {}, R);
  expect((byName(option, 'baseline', 1) as unknown as { data: unknown[] }).data).toEqual([1, null, 1, null, null]);
  const points = byName(option, 'Range', 1).data as { itemStyle: { color: string } }[];
  expect(points[1].itemStyle.color).toBe('BG');
});

test('rule 1 on the lower panel is named after the panel', () => {
  const flagged = rows.map((r, index) => (index === 2 ? { ...r, spc_mr_rule_1: true } : r));
  const option = buildControlChartOption({ ...input(), rows: flagged }) as unknown as Option;
  expect(option.tooltip.formatter([{ dataIndex: 2 }])).toContain('Moving range above its upper limit');
});

test('tooltip shows the details below the values, escaped', () => {
  const withSerials = rows.map((r, index) => ({ ...r, serial: index === 3 ? 'SN<4>' : `SN${index + 1}` }));
  const option = buildControlChartOption({
    ...input(),
    rows: withSerials,
    details: [{ key: 'serial', label: 'serial "no."', format: value => `[${String(value)}]` }],
  }) as unknown as Option;
  const html = option.tooltip.formatter([{ dataIndex: 3 }]);
  expect(html).toContain('serial &#34;no.&#34;: [SN&#60;4&#62;]');
  expect(html.indexOf('serial')).toBeGreaterThan(html.indexOf('Moving range'));
  expect(html.indexOf('serial')).toBeLessThan(html.indexOf('Rule 1'));
});

type AxesOption = Option & {
  yAxis: { name?: string; min?: unknown; max?: unknown; axisLabel: { formatter?: (value: number) => string } }[];
  title?: { text: string; subtext?: string; left?: number; right?: number }[];
};
const buildWith = (extra: Partial<ChartOptionInput>, display: Partial<ChartOptionInput['display']> = {}, size: Size = {}) =>
  buildControlChartOption({ ...input(display, size), ...extra }) as unknown as AxesOption;
const endLabel = (series: LineSeriesOption) =>
  (series.endLabel as { formatter: (params: { value: number }) => string }).formatter({ value: 15 });

test('axis titles: given titles replace the panel names, and the unit follows them', () => {
  const option = buildWith({ yAxisTitle: 'Viscosity', lowerAxisTitle: 'Moving range of viscosity', unit: 'cP' });
  expect(option.yAxis.slice(0, 2).map(axis => axis.name)).toEqual(['Viscosity (cP)', 'Moving range of viscosity (cP)']);
  expect(buildWith({}).yAxis.slice(0, 2).map(axis => axis.name)).toEqual(['viscosity', 'Moving range']);
});

test('number format and unit: tooltip, limit labels and axis labels', () => {
  const option = buildWith({ numberFormat: value => value.toFixed(2), unit: 'cP' });
  const html = option.tooltip.formatter([{ dataIndex: 3 }]);
  expect(html).toContain('viscosity: <b>14.00 cP</b>');
  expect(html).toContain('CL 12.00 · UCL 15.00 · LCL 9.00 cP');
  expect(endLabel(byName(option, 'UCL'))).toBe('UCL 15.00 cP');
  expect(option.yAxis[0].axisLabel.formatter?.(9.5)).toBe('9.50');
  // without a format: 5 significant digits and no axis formatter
  expect(endLabel(byName(buildWith({}), 'UCL'))).toBe('UCL 15');
  expect(buildWith({}).yAxis[0].axisLabel.formatter).toBeUndefined();
});

test('rule numbers next to flagged points, all rules of a point, not on narrow charts', () => {
  const labelled = rows.map((r, i) => (i === 4 ? { ...r, spc_x_rule_1: true, spc_x_rule_4: true } : r));
  const option = buildControlChartOption({ ...input({ showRuleNumbers: true }), rows: labelled }) as unknown as Option;
  const labels = (byName(option, 'viscosity').data as { label?: { formatter: string } }[]).map(
    point => point.label?.formatter,
  );
  expect(labels).toEqual([undefined, undefined, undefined, '1', '1,3,4']);
  const narrow = build({ showRuleNumbers: true }, { width: COMPACT_WIDTH - 1 });
  expect((byName(narrow, 'viscosity').data as { label?: unknown }[]).every(point => !point.label)).toBe(true);
  const off = build({ showRuleNumbers: false });
  expect((byName(off, 'viscosity').data as { label?: unknown }[]).every(point => !point.label)).toBe(true);
});

test('a fixed Y range grows to the data, so no point or limit is hidden', () => {
  const option = buildWith({}, { yMin: 8, yMax: 14 });
  const { min, max } = option.yAxis[0] as { min: (extent: { min: number }) => number; max: (e: { max: number }) => number };
  expect(min({ min: 9 })).toBe(8);
  expect(min({ min: 7 })).toBe(7);
  expect(max({ max: 15 })).toBe(15);
  expect(max({ max: 13 })).toBe(14);
  expect(buildWith({}).yAxis[0].min).toBeUndefined();
});

test('a warning is shown above the chart, next to the note on truncated data', () => {
  const option = buildWith({ warning: 'This chart mixes 2 values of measurement.', truncatedAt: 5 });
  expect(option.title?.map(title => title.subtext || title.text)).toEqual([
    'Showing the latest 5 points',
    '⚠ This chart mixes 2 values of measurement.',
  ]);
  // the plot moves down to make room for the warning line
  expect(option.grid[0].top).toBe(buildWith({}).grid[0].top + 18);
  expect(buildWith({}).title).toBeUndefined();
});

const summaryText = (option: AxesOption) =>
  (option.title ?? []).map(title => title.text).find(text => /limits (of phase .+ )?from/.test(text));

test('limits summary: center line and limits of each panel, sigma, and the points the limits come from', () => {
  const spec: ChartSpec = {
    upper: { ...XMR.upper, symbol: 'X' },
    lower: { ...XMR.lower!, symbol: 'mR' },
    sigmaHat: 'individuals',
  };
  const option = buildControlChartOption({ ...input({ showSummary: true }, {}, spec) }) as unknown as AxesOption;
  // baseline: batches 1 and 3 (2 is excluded, 4 and 5 are after it)
  expect(summaryText(option)).toBe('X 12 [9, 15]   mR 1 [0, 3.27]   σ̂ 1   limits from batch 1–3 (2 points)');
  // the summary gets its own line: the plot moves down
  expect(option.grid[0].top).toBe(buildWith({}).grid[0].top + 18);
  expect(summaryText(buildWith({ known: { center: true, sigma: true } }, { showSummary: true }))).toMatch(
    /limits from known values$/,
  );
  expect(summaryText(buildWith({ known: { sigma: true } }, { showSummary: true }))).toMatch(/\(2 points\), known σ$/);
  expect(summaryText(buildWith({}, { showSummary: true }, { width: COMPACT_WIDTH - 1 }))).toBeUndefined();
  expect(summaryText(buildWith({}, { showSummary: false }))).toBeUndefined();
});

test('limits summary: known values from columns, as the result rows mark them', () => {
  const withFlags = (flags: SpcRow) => rows.map(r => ({ ...r, ...flags }));
  const summary = (flags: SpcRow, known = {}) =>
    summaryText(
      buildControlChartOption({ ...input({ showSummary: true }), rows: withFlags(flags), known }) as unknown as AxesOption,
    );
  expect(summary({ spc_known_center: true, spc_known_sigma: true })).toMatch(/limits from known values$/);
  expect(summary({ spc_known_center: false, spc_known_sigma: true })).toMatch(/\(2 points\), known σ$/);
  // a series whose column is empty computes its limits
  expect(summary({ spc_known_center: false, spc_known_sigma: false })).toMatch(/\(2 points\)$/);
  expect(summary({ spc_known_center: null }, { sigma: true })).toMatch(/\(2 points\), known σ$/);
});

test('limits summary of subgroups: sigma from the averages, and the limits of the most frequent size', () => {
  const sizedRows: SpcRow[] = [4, 5, 5, 3].map((n, index) => ({
    sample: index + 1, spc_n: n, spc_xbar: 74, spc_xbar_cl: 74, spc_xbar_ucl: 74 + 0.03 / Math.sqrt(n),
    spc_xbar_lcl: 74 - 0.03 / Math.sqrt(n), spc_r: 0.02, spc_r_cl: 0.02, spc_r_ucl: 0.04, spc_r_lcl: 0, spc_baseline: true,
  }));
  const spec: ChartSpec = {
    upper: { column: 'spc_xbar', name: 'Average', symbol: 'X̄' },
    lower: { column: 'spc_r', name: 'Range', symbol: 'R' },
    showSize: true, subgroups: true, pointsWord: 'subgroups', sigmaHat: 'averages',
  };
  const option = buildControlChartOption({
    ...input({ showSummary: true }, {}, spec), rows: sizedRows, xLabels: ['1', '2', '3', '4'], truncatedAt: 4,
  }) as unknown as AxesOption;
  expect(summaryText(option)).toBe(
    'X̄ 74 [73.9866, 74.0134]   R 0.02 [0, 0.04] at n = 5   σ̂ 0.01   limits from all subgroups' +
      '   ·   Showing the latest 4 subgroups',
  );
});

test('spec lines come from the rows: they step where the spec changed, and the target is solid', () => {
  const withSpec = rows.map((r, index) => ({ ...r, spc_lsl: 8, spc_usl: index < 3 ? 16 : 17, spc_target: 12 }));
  const option = buildWith({ rows: withSpec });
  const specs = option.series.filter(s => ['LSL', 'USL', 'Target'].includes(String(s.name)));
  expect(specs.map(s => [s.name, s.data, s.lineStyle?.color, s.step])).toEqual([
    ['LSL', [8, 8, 8, 8, 8], 'SPEC', 'middle'],
    ['USL', [16, 16, 16, 17, 17], 'SPEC', 'middle'],
    ['Target', [12, 12, 12, 12, 12], 'SPEC', 'middle'],
  ]);
  expect(specs.map(s => s.lineStyle?.type)).toEqual([[2, 3], [2, 3], 'solid']);
  expect(option.tooltip.formatter([{ dataIndex: 3 }])).toContain('LSL 8 · USL 17 · Target 12');
  // no spec columns, no lines
  expect(build().series.map(s => s.name)).not.toContain('LSL');
});

test('the limits summary shows the capability of the result', () => {
  const withCapability = rows.map(r => ({ ...r, spc_lsl: 8, spc_cp: 1.4023, spc_cpk: 1.3641, spc_pp: null, spc_ppk: 1.1 }));
  const [summary] = buildWith({ rows: withCapability }, { showSummary: true }).title ?? [];
  expect(summary.text).toContain('   Cp 1.40  Cpk 1.36  Ppk 1.10   limits from');
  expect(JSON.stringify(build().series)).not.toContain('Cpk');
});

test('the right margin fits the longest end label', () => {
  const short = build().grid[0].right;
  const long = buildWith({ rows: rows.map(r => ({ ...r, spc_lsl: 1234567.25 })) }).grid[0].right; // "LSL 1234567.25"
  expect(long).toBeGreaterThan(short);
  expect(short).toBeLessThan(96);
});

test('phases: where the phase changes, a line at the left edge of the band of the first point of the new phase', () => {
  const phased = rows.map((r, index) => ({ ...r, revision: index < 2 ? 'Rev A' : index === 3 ? null : 'Rev B' }));
  expect(phaseChanges(phased, 'revision')).toEqual([
    { index: 0, name: 'Rev A' },
    { index: 2, name: 'Rev B' },
  ]);
  expect(phaseChanges(phased, undefined)).toEqual([]);
  const option = buildWith({ rows: phased, phaseKey: 'revision' });
  const phases = option.series.filter(s => (s as { type?: string }).type === 'custom');
  expect(phases.map(s => [s.xAxisIndex, s.data])).toEqual([
    [0, [[0], [2]]],
    [1, [[0], [2]]],
  ]);
  const render = (phases[0] as unknown as { renderItem: (params: unknown, api: unknown) => { children: unknown[] } })
    .renderItem;
  const api = { value: () => 2, coord: ([index]: number[]) => [100 + index * 20, 0], size: () => [20, 0] };
  const { children } = render({ dataIndex: 1, coordSys: { y: 40, height: 200 } }, api);
  expect(children).toEqual([
    expect.objectContaining({ type: 'line', shape: { x1: 130, y1: 40, x2: 130, y2: 240 } }),
    expect.objectContaining({ type: 'text', x: 134, style: expect.objectContaining({ text: 'Rev B' }) }),
  ]);
  // the first phase gets its name, no line
  const first = render({ dataIndex: 0, coordSys: { y: 40, height: 200 } }, { ...api, value: () => 0 });
  expect(first.children).toEqual([expect.objectContaining({ type: 'text', style: expect.objectContaining({ text: 'Rev A' }) })]);
  expect(option.tooltip.formatter([{ dataIndex: 4 }])).toContain('Phase: Rev B');
  expect(build().series.some(s => (s as { type?: string }).type === 'custom')).toBe(false);
});

test('limits for each phase: the limits summary gives the limits of the last phase', () => {
  const phased = rows.map((r, index) => ({
    ...r, revision: index < 2 ? 'Rev A' : 'Rev B', spc_x_cl: index < 2 ? 11 : 13, spc_baseline: true,
  }));
  const summary = (phaseLimits: boolean) =>
    summaryText(buildWith({ rows: phased, phaseKey: 'revision', phaseLimits }, { showSummary: true }));
  expect(summary(true)).toBe('viscosity 13 [9, 15]   Moving range 1 [0, 3.27]   limits of phase Rev B from all points');
  expect(summary(false)).toMatch(/^viscosity 13 .* {3}limits from all points$/);
  phased[4].spc_baseline = false;
  expect(summary(true)).toMatch(/limits of phase Rev B from batch 3–4 \(2 points\)$/);
});

test('events: a line on each panel before the event point, intervals shaded, and the tooltip names them', () => {
  const events = [
    { layer: 'Tools', title: 'New insert', descriptions: [], interval: false, start: 2, end: 2, lineType: 'dashed' as const, width: 1, opacity: 1, showLabel: true },
    { layer: 'Maintenance', title: 'Spindle', descriptions: ['check'], interval: true, start: 3, end: 4, lineType: 'solid' as const, width: 1, opacity: 0.2, showLabel: true, color: '#f00' },
  ];
  const option = buildWith({ events });
  const series = option.series.filter(s => s.name === 'events');
  expect(series.map(s => [s.xAxisIndex, s.data])).toEqual([
    [0, [[2, 2], [3, 4]]],
    [1, [[2, 2], [3, 4]]],
  ]);
  const render = (series[0] as unknown as { renderItem: (params: unknown, api: unknown) => { children: unknown[] } })
    .renderItem;
  const api = {
    value: (dimension: number) => [[2, 2], [3, 4]][0][dimension],
    coord: ([index]: number[]) => [100 + index * 20, 0],
    size: () => [20, 0],
  };
  expect(render({ dataIndex: 0, coordSys: { y: 40, height: 200 } }, api).children).toEqual([
    expect.objectContaining({ type: 'line', shape: { x1: 130, y1: 40, x2: 130, y2: 240 } }),
    expect.objectContaining({ type: 'text', style: expect.objectContaining({ text: 'New insert' }) }),
  ]);
  const intervalApi = { ...api, value: (dimension: number) => [3, 4][dimension] };
  expect(render({ dataIndex: 1, coordSys: { y: 40, height: 200 } }, intervalApi).children[0]).toEqual(
    expect.objectContaining({ type: 'rect', shape: { x: 150, y: 40, width: 40, height: 200 }, style: { fill: '#f00', opacity: 0.2 } }),
  );
  expect(option.tooltip.formatter([{ dataIndex: 2 }])).toContain('Tools: New insert');
  expect(option.tooltip.formatter([{ dataIndex: 4 }])).toContain('Maintenance: Spindle – check');
  expect(option.tooltip.formatter([{ dataIndex: 1 }])).not.toContain('Tools');
});
