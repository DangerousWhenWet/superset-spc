import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import SpcOverview from '../../src/chart/SpcOverview';
import { OverviewRow, SpcOverviewProps } from '../../src/overview/types';

const palette = {
  text: 'black', textSecondary: 'gray', background: 'white', split: 'silver', limit: 'red', signal: 'orange',
  baseline: 'lightblue', spec: 'blue', zone: 'silver', fontFamily: 'sans-serif',
};

const row = (name: string, extra: Partial<OverviewRow> = {}): OverviewRow => ({
  value: name, name, status: 'in_control', signals: 0, rules: '', note: '', points: 500, lastX: '2026-01-21',
  latest: 10, center: 10, lcl: 9, ucl: 11, cpk: 1.5, trend: [10, 10.5, 9.5], trendSignal: [false, false, false],
  trendBaseline: [true, true, true], ...extra,
});

function setup(extra: Partial<SpcOverviewProps> = {}) {
  const props: SpcOverviewProps = {
    width: 800,
    height: 400,
    rows: [row('a', { status: 'signal', signals: 2, rules: '1', trendSignal: [false, false, true] }), row('b')],
    seriesLabel: 'measurement',
    recent: 25,
    showCpk: true,
    formatValue: value => (value === null ? '–' : String(value)),
    palette,
    selected: [],
    crossFilter: r => ({ filterState: { value: [r.value] } }),
    drillFilters: r => [{ col: 'measurement', op: '==', val: r.value as string, formattedVal: r.name }],
    ...extra,
  };
  const view = render(<SpcOverview {...props} />);
  return { ...view, props };
}

test('a row per series with its status, signals, values and small chart', () => {
  const { container } = setup();
  expect(screen.getAllByTestId('spc-overview-row')).toHaveLength(2);
  expect(screen.getByText('Signal: rule 1')).toBeTruthy();
  expect(screen.getByText('2 in the latest 25')).toBeTruthy();
  expect(screen.getByText('In control')).toBeTruthy();
  expect(screen.getByText('Cpk')).toBeTruthy();
  // one red point: the signal in the first row's small chart
  expect(container.querySelectorAll('circle')).toHaveLength(1);
});

test('more than one broken rule: "rules"', () => {
  setup({ rows: [row('c', { status: 'signal', signals: 3, rules: '1, mR 1' })] });
  expect(screen.getByText('Signal: rules 1, mR 1')).toBeTruthy();
});

test('a click applies the cross-filter of the row', () => {
  const setDataMask = jest.fn();
  setup({ setDataMask });
  fireEvent.click(screen.getByText('b'));
  expect(setDataMask).toHaveBeenCalledWith({ filterState: { value: ['b'] } });
});

test('a right-click opens the context menu with drill to detail and the cross-filter', () => {
  const onContextMenu = jest.fn();
  const fallback = jest.fn();
  const { props } = setup({ onContextMenu, selected: ['a'] });
  cleanup();
  // like Superset's chart container, whose handler must not see the event: it would open the menu again without filters
  render(
    <div onContextMenu={fallback}>
      <SpcOverview {...props} />
    </div>,
  );
  fireEvent.contextMenu(screen.getByText('a'), { clientX: 5, clientY: 6 });
  expect(fallback).not.toHaveBeenCalled();
  expect(onContextMenu).toHaveBeenCalledWith(5, 6, {
    drillToDetail: [{ col: 'measurement', op: '==', val: 'a', formattedVal: 'a' }],
    crossFilter: { dataMask: { filterState: { value: ['a'] } }, isCurrentValueSelected: true },
  });
});

test('no Cpk column without spec limits, and a message without series', () => {
  setup({ showCpk: false, rows: [] });
  expect(screen.queryByText('Cpk')).toBeNull();
  expect(screen.getByText('No series to show.')).toBeTruthy();
});
