import { BinaryQueryObjectFilterClause, DataMask, HandlerFunction } from '@superset-ui/core';
import { ChartPalette } from '../shared/controlChartOption';

export type OverviewStatus = 'signal' | 'in_control' | 'no_limits';

/** One series of the overview, from one row of the `spc_overview` result. */
export interface OverviewRow {
  /** The series value, as the query returned it (used for the filters). */
  value: string | number | boolean | null;
  /** The series value as text. */
  name: string;
  status: OverviewStatus;
  /** Points with a signal among the latest checked ones. */
  signals: number;
  /** The rules that signalled there, e.g. "1, mR 1". */
  rules: string;
  /** Why the series has no limits. */
  note: string;
  points: number;
  /** The x value of the latest point, as text. */
  lastX: string;
  latest: number | null;
  center: number | null;
  lcl: number | null;
  ucl: number | null;
  cpk: number | null;
  trend: (number | null)[];
  trendSignal: boolean[];
  trendBaseline: boolean[];
}

export interface SpcOverviewProps {
  width: number;
  height: number;
  rows: OverviewRow[];
  /** The name of the series column, for the header. */
  seriesLabel: string;
  /** How many latest points the status looks at. */
  recent: number;
  /** Show the Cpk column (when the chart has a spec limit column). */
  showCpk: boolean;
  /** A note above the table, e.g. that the row limit cut the oldest points. */
  note?: string;
  formatValue: (value: number | null) => string;
  palette: ChartPalette;
  /** The series values the dashboard is cross-filtered to. */
  selected: (string | number | boolean | null)[];
  /** The data mask that cross-filters the dashboard to a series, or clears the filter when it is selected. */
  crossFilter: (row: OverviewRow) => DataMask;
  /** Superset's hook to apply a data mask; only when cross-filters are on. */
  setDataMask?: (dataMask: DataMask) => void;
  /** Superset's context-menu hook (drill to detail, cross-filter); absent where the chart has no context menu. */
  onContextMenu?: HandlerFunction;
  /** The drill-to-detail filters of a series. */
  drillFilters: (row: OverviewRow) => BinaryQueryObjectFilterClause[];
}
