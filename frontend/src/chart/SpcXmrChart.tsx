import { t } from '@apache-superset/core/translation';
import { SpcXmrChartProps, SpcXmrRow } from '../types';

const SUMMARY_COLUMNS = ['spc_x', 'spc_x_cl', 'spc_x_ucl', 'spc_x_lcl', 'spc_mr', 'spc_mr_ucl', 'spc_any_signal'];

function formatCell(value: SpcXmrRow[string]): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(4);
  return String(value);
}

/**
 * Placeholder rendering for the scaffold: shows the `spc_xmr` result as a table so the query, backend operation and
 * plugin wiring can be checked end to end. Replaced by the two-panel ECharts chart.
 */
export default function SpcXmrChart({ width, height, rows, xLabel, rowLimit }: SpcXmrChartProps) {
  const columns = [xLabel, ...SUMMARY_COLUMNS];
  return (
    <div style={{ width, height, overflow: 'auto' }} data-test="spc-xmr-chart">
      <p>
        {t('XmR scaffold: %s points', rows.length)}
        {rowLimit && rows.length >= rowLimit ? ` ${t('(latest %s shown)', rowLimit)}` : ''}
      </p>
      <table>
        <thead>
          <tr>
            {columns.map(column => (
              <th key={column}>{column}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            // eslint-disable-next-line react/no-array-index-key -- rows have no stable id; the table is read-only
            <tr key={index}>
              {columns.map(column => (
                <td key={column}>{formatCell(row[column])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
