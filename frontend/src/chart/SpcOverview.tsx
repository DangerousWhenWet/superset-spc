import { CSSProperties, MouseEvent } from 'react';
import { styled } from '@apache-superset/core/theme';
import { t } from '@apache-superset/core/translation';
import { ChartPalette } from '../shared/controlChartOption';
import { OverviewRow, SpcOverviewProps } from '../overview/types';

const TREND_WIDTH = 160;
const TREND_HEIGHT = 30;

/**
 * The scroll box of the table. Its overflow is in a class, not an inline style: before a report screenshot, Superset
 * removes the inline overflow of chart content, and in a dashboard the taller table then pushes into the chart title.
 */
const Scroll = styled.div`
  overflow: auto;
`;

/** A small control chart: the latest points, the center line and the limits, and the points with a signal. */
export function Trend({ row, palette }: { row: OverviewRow; palette: ChartPalette }) {
  const values = row.trend.filter((value): value is number => value !== null);
  if (values.length === 0) return null;
  const lines = [row.center, row.lcl, row.ucl].filter((value): value is number => value !== null);
  const low = Math.min(...values, ...lines);
  const high = Math.max(...values, ...lines);
  const span = high - low || 1;
  const pad = 3;
  const x = (index: number) => pad + (index * (TREND_WIDTH - 2 * pad)) / Math.max(row.trend.length - 1, 1);
  const y = (value: number) => pad + ((high - value) * (TREND_HEIGHT - 2 * pad)) / span;
  const path = row.trend
    .map((value, index) => (value === null ? null : `${x(index).toFixed(1)},${y(value).toFixed(1)}`))
    .filter(Boolean)
    .join(' ');
  const line = (value: number | null, dashed: boolean) =>
    value === null ? null : (
      <line
        x1={0}
        x2={TREND_WIDTH}
        y1={y(value)}
        y2={y(value)}
        stroke={dashed ? palette.limit : palette.textSecondary}
        strokeWidth={1}
        strokeDasharray={dashed ? '3 2' : undefined}
      />
    );
  return (
    <svg width={TREND_WIDTH} height={TREND_HEIGHT}>
      <title>{t('Latest %s points', row.trend.length)}</title>
      {line(row.center, false)}
      {line(row.ucl, true)}
      {line(row.lcl, true)}
      <polyline points={path} fill="none" stroke={palette.text} strokeWidth={1} />
      {row.trend.map((value, index) =>
        value !== null && row.trendSignal[index] ? (
          // eslint-disable-next-line react/no-array-index-key
          <circle key={index} cx={x(index)} cy={y(value)} r={2.5} fill={palette.limit} />
        ) : null,
      )}
    </svg>
  );
}

function statusText(row: OverviewRow): string {
  if (row.status === 'signal') {
    if (!row.rules) return t('Signal');
    return row.rules.includes(',') ? t('Signal: rules %s', row.rules) : t('Signal: rule %s', row.rules);
  }
  return row.status === 'in_control' ? t('In control') : t('No limits');
}

/**
 * The SPC overview: one row per series with its status, the signals among its latest points, its latest value and
 * limits, and a small control chart. Click a row to cross-filter the dashboard to that series; right-click it for
 * drill to detail.
 */
export default function SpcOverview(props: SpcOverviewProps) {
  const { width, height, rows, seriesLabel, recent, showCpk, note, formatValue, palette, selected } = props;
  const { crossFilter, setDataMask, onContextMenu, drillFilters } = props;
  const cell: CSSProperties = {
    padding: '4px 8px',
    borderBottom: `1px solid ${palette.split}`,
    whiteSpace: 'nowrap',
    textAlign: 'right',
  };
  const header: CSSProperties = {
    ...cell,
    position: 'sticky',
    top: 0,
    background: palette.background,
    color: palette.textSecondary,
    fontWeight: 'normal',
    zIndex: 1,
  };
  const left: CSSProperties = { textAlign: 'left' };
  const isSelected = (row: OverviewRow) => selected.includes(row.value);

  const onRowContextMenu = (row: OverviewRow) => (event: MouseEvent) => {
    if (!onContextMenu) return;
    // Superset's chart container has a fallback handler that would open the menu again, without the row's filters
    event.preventDefault();
    event.stopPropagation();
    onContextMenu(event.clientX, event.clientY, {
      drillToDetail: drillFilters(row),
      crossFilter: { dataMask: crossFilter(row), isCurrentValueSelected: isSelected(row) },
    });
  };

  return (
    <Scroll
      style={{ width, height, color: palette.text, fontFamily: palette.fontFamily, fontSize: 12 }}
      data-test="spc-overview"
    >
      {note && <div style={{ color: palette.textSecondary, padding: '0 8px 4px' }}>{note}</div>}
      {rows.length === 0 ? (
        <div style={{ padding: 8, color: palette.textSecondary }}>{t('No series to show.')}</div>
      ) : (
        <table style={{ borderCollapse: 'collapse', minWidth: '100%' }}>
          <thead>
            <tr>
              <th style={{ ...header, ...left }}>{seriesLabel}</th>
              <th style={{ ...header, ...left }}>{t('Status')}</th>
              <th style={header}>{t('Signals')}</th>
              <th style={header}>{t('Latest')}</th>
              <th style={header}>{t('Latest at')}</th>
              <th style={header}>{t('Center')}</th>
              <th style={header}>{t('LCL')}</th>
              <th style={header}>{t('UCL')}</th>
              {showCpk && <th style={header}>{t('Cpk')}</th>}
              <th style={{ ...header, ...left }}>{t('Latest %s points', Math.max(...rows.map(r => r.trend.length)))}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(row => {
              const statusColor =
                row.status === 'signal' ? palette.limit : row.status === 'no_limits' ? palette.signal : palette.text;
              return (
                <tr
                  key={row.name}
                  onClick={setDataMask ? () => setDataMask(crossFilter(row)) : undefined}
                  onContextMenu={onRowContextMenu(row)}
                  style={{
                    cursor: setDataMask ? 'pointer' : undefined,
                    background: isSelected(row) ? palette.baseline : undefined,
                  }}
                  data-test="spc-overview-row"
                >
                  <td style={{ ...cell, ...left }}>{row.name}</td>
                  <td style={{ ...cell, ...left, color: statusColor, fontWeight: row.status === 'signal' ? 600 : undefined }}
                    title={row.note || undefined}
                  >
                    {statusText(row)}
                  </td>
                  <td style={cell}>{t('%s in the latest %s', row.signals, Math.min(recent, row.points))}</td>
                  <td style={cell}>{formatValue(row.latest)}</td>
                  <td style={cell}>{row.lastX}</td>
                  <td style={cell}>{formatValue(row.center)}</td>
                  <td style={cell}>{formatValue(row.lcl)}</td>
                  <td style={cell}>{formatValue(row.ucl)}</td>
                  {showCpk && <td style={cell}>{row.cpk === null ? '–' : row.cpk.toFixed(2)}</td>}
                  <td style={{ ...cell, ...left, paddingTop: 2, paddingBottom: 0 }}>
                    <Trend row={row} palette={palette} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Scroll>
  );
}
