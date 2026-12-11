import type { EChartsCoreOption } from 'echarts/core';
import {
  BinaryQueryObjectFilterClause,
  HandlerFunction,
  PostProcessingRule,
  QueryFormColumn,
  QueryFormData,
  QueryFormMetric,
} from '@superset-ui/core';

/** Visualization type keys the plugins are registered under (stored as `viz_type` on saved charts). */
export const SPC_XMR_VIZ_TYPE = 'spc_xmr';
export const SPC_XBAR_R_VIZ_TYPE = 'spc_xbar_r';
export const SPC_XBAR_S_VIZ_TYPE = 'spc_xbar_s';
export const SPC_P_VIZ_TYPE = 'spc_p';
export const SPC_OVERVIEW_VIZ_TYPE = 'spc_overview';

/** Names of the backend post-processing operations (superset-spc, registered via EXTRA_PANDAS_POSTPROCESSING_OPS). */
export const SPC_XMR_OPERATION = 'spc_xmr';
export const SPC_XBAR_R_OPERATION = 'spc_xbar_r';
export const SPC_XBAR_S_OPERATION = 'spc_xbar_s';
export const SPC_P_OPERATION = 'spc_p';
export const SPC_OVERVIEW_OPERATION = 'spc_overview';

export type BaselineMode = 'all' | 'first_n' | 'x_range' | 'column';
export type ExcludeMode = 'none' | 'column' | 'x';
export type SigmaMethod = 'mvlue' | 'uwave';
/** X-bar/S also offers the pooled standard deviation. */
export type SSigmaMethod = SigmaMethod | 'rmsdf';
export type WecoRule = 1 | 2 | 3 | 4;
/** Where the known values of the XmR, X-bar/R and X-bar/S charts come from: typed numbers, or columns. */
export type KnownMode = 'typed' | 'columns';

/** Text controls may hold a number or the text typed so far. */
export type NumberText = number | string | null;

/** Controls every SPC chart has (snake_case, as buildQuery receives them); all optional on older charts. */
export type SharedFormData = QueryFormData & {
  row_limit?: number;
  // Limits (sent to the backend)
  baseline_mode?: BaselineMode;
  baseline_n?: NumberText;
  baseline_start?: string | null;
  baseline_end?: string | null;
  baseline_column?: QueryFormColumn | null;
  exclude_mode?: ExcludeMode;
  exclude_column?: QueryFormColumn | null;
  exclude_x?: string | null;
  phase_column?: QueryFormColumn | null;
  phase_limits?: boolean;
  // Tooltip (tooltip_metrics on the subgroup charts only)
  tooltip_columns?: QueryFormColumn[] | null;
  tooltip_metrics?: QueryFormMetric[] | null;
  // Axes (render only, except the title column, which the query reads)
  x_axis_title?: string | null;
  y_axis_title?: string | null;
  lower_axis_title?: string | null;
  y_axis_title_column?: QueryFormColumn | null;
  number_format?: string | null;
  unit?: string | null;
  y_axis_min?: NumberText;
  y_axis_max?: NumberText;
  // Display (render only)
  show_rule_numbers?: boolean;
  show_limits_summary?: boolean;
  x_panel_share?: number;
  shade_baseline?: boolean;
  show_zones?: boolean;
  // Specification (the query reads them; not the p chart's capability)
  lsl?: NumberText;
  usl?: NumberText;
  target?: NumberText;
  lsl_column?: QueryFormColumn | null;
  usl_column?: QueryFormColumn | null;
  target_column?: QueryFormColumn | null;
};

/** The known values ("standards given") of the XmR, X-bar/R and X-bar/S charts. */
export type KnownFormData = {
  /** Absent on older charts: typed. */
  known_mode?: KnownMode;
  known_center?: NumberText;
  known_sigma?: NumberText;
  known_center_column?: QueryFormColumn | null;
  known_sigma_column?: QueryFormColumn | null;
};

export type SpcXmrFormData = SharedFormData & KnownFormData & {
  x_column?: QueryFormColumn;
  value_column?: QueryFormColumn;
  x_rule_1?: boolean;
  x_rule_2?: boolean;
  x_rule_3?: boolean;
  x_rule_4?: boolean;
  mr_rule_1?: boolean;
  show_mr?: boolean;
};

export type SpcXbarRFormData = SharedFormData & KnownFormData & {
  x_axis?: QueryFormColumn;
  time_grain_sqla?: string;
  value_column?: QueryFormColumn;
  sigma_method?: SigmaMethod;
  xbar_rule_1?: boolean;
  xbar_rule_2?: boolean;
  xbar_rule_3?: boolean;
  xbar_rule_4?: boolean;
  r_rule_1?: boolean;
  show_r?: boolean;
};

export type SpcXbarSFormData = SharedFormData & KnownFormData & {
  x_axis?: QueryFormColumn;
  time_grain_sqla?: string;
  value_column?: QueryFormColumn;
  sigma_method?: SSigmaMethod;
  xbar_rule_1?: boolean;
  xbar_rule_2?: boolean;
  xbar_rule_3?: boolean;
  xbar_rule_4?: boolean;
  s_rule_1?: boolean;
  show_s?: boolean;
};

export type SpcPFormData = SharedFormData & {
  x_axis?: QueryFormColumn;
  time_grain_sqla?: string;
  nonconforming_metric?: QueryFormMetric;
  inspected_metric?: QueryFormMetric;
  known_p?: NumberText;
  p_rule_1?: boolean;
  p_rule_2?: boolean;
  p_rule_3?: boolean;
  p_rule_4?: boolean;
};

export type SpcOverviewFormData = SharedFormData & {
  series_column?: QueryFormColumn;
  x_column?: QueryFormColumn;
  value_column?: QueryFormColumn;
  known_center_column?: QueryFormColumn | null;
  known_sigma_column?: QueryFormColumn | null;
  lsl_column?: QueryFormColumn | null;
  usl_column?: QueryFormColumn | null;
  recent_points?: NumberText;
  trend_points?: NumberText;
  only_signals?: boolean;
  x_rule_1?: boolean;
  x_rule_2?: boolean;
  x_rule_3?: boolean;
  x_rule_4?: boolean;
  mr_rule_1?: boolean;
};

export type SpcBaseline =
  | { mode: 'all' }
  | { mode: 'first_n'; n: number }
  | { mode: 'x_range'; start: string | null; end: string | null }
  | { mode: 'column'; column: string };

export type SpcExclude = { column: string } | { x: string[] };

/** Spec limits and target: typed values, and query columns with a value for each row (see superset_spc.spec). */
export interface SpcSpec {
  lsl?: number;
  usl?: number;
  target?: number;
  lsl_column?: string;
  usl_column?: string;
  target_column?: string;
}

/** Options every backend operation accepts (see superset_spc.common.validate_shared). */
export interface SharedOperationOptions {
  x?: string;
  baseline?: SpcBaseline;
  exclude?: SpcExclude;
  /** Result columns copied for the tooltip (tooltip columns and metrics). */
  details?: string[];
  /** Result column with the phase of each point (copied from the query). */
  phase?: string;
  /** Limits for each phase (needs `phase`). */
  stages?: boolean;
  spec?: SpcSpec;
}

/** Known values: typed numbers, or result columns with the values (the backend rejects both for one value). */
export interface KnownOptions {
  center?: number;
  sigma?: number;
  center_column?: string;
  sigma_column?: string;
}

/** Options of the backend `spc_xmr` operation (see superset_spc.operations.spc_xmr). */
export interface SpcXmrOperationOptions extends SharedOperationOptions, KnownOptions {
  value: string;
  x_rules?: WecoRule[];
  mr_rules?: WecoRule[];
}

/** Options of the backend `spc_xbar_r` operation (see superset_spc.operations.spc_xbar_r). */
export interface SpcXbarROperationOptions extends SharedOperationOptions, KnownOptions {
  /** `std` is optional: with it, the backend also gives Pp and Ppk. */
  stats: { n: string; mean: string; min: string; max: string; std?: string };
  sigma_method?: SigmaMethod;
  xbar_rules?: WecoRule[];
  r_rules?: WecoRule[];
}

export interface SpcXbarSOperationOptions extends SharedOperationOptions, KnownOptions {
  stats: { n: string; mean: string; std: string };
  sigma_method?: SSigmaMethod;
  xbar_rules?: WecoRule[];
  s_rules?: WecoRule[];
}

/** Options of the backend `spc_p` operation (see superset_spc.operations.spc_p). */
export interface SpcPOperationOptions extends SharedOperationOptions {
  nonconforming: string;
  inspected: string;
  p?: number;
  rules?: WecoRule[];
}

/** Options of the backend `spc_overview` operation (see superset_spc.overview.spc_overview). */
export interface SpcOverviewOperationOptions {
  series: string;
  value: string;
  x: string;
  baseline?: SpcBaseline;
  exclude?: SpcExclude;
  center_column?: string;
  sigma_column?: string;
  lsl?: string;
  usl?: string;
  recent?: number;
  points?: number;
  x_rules?: WecoRule[];
  mr_rules?: WecoRule[];
}

/**
 * A post-processing rule for one of the SPC operations. Superset's PostProcessingRule union only lists its built-in
 * operations, and operations registered through EXTRA_PANDAS_POSTPROCESSING_OPS have no frontend counterpart, so the
 * rule is widened to PostProcessingRule in one place: toPostProcessingRule.
 */
export type SpcPostProcessingRule =
  | { operation: typeof SPC_XMR_OPERATION; options: SpcXmrOperationOptions }
  | { operation: typeof SPC_XBAR_R_OPERATION; options: SpcXbarROperationOptions }
  | { operation: typeof SPC_XBAR_S_OPERATION; options: SpcXbarSOperationOptions }
  | { operation: typeof SPC_P_OPERATION; options: SpcPOperationOptions }
  | { operation: typeof SPC_OVERVIEW_OPERATION; options: SpcOverviewOperationOptions };

export function toPostProcessingRule(rule: SpcPostProcessingRule): PostProcessingRule {
  return rule as unknown as PostProcessingRule;
}

/** One row of an SPC operation's result: the x column (under its own label) plus the spc_* columns. */
export interface SpcRow {
  [column: string]: string | number | boolean | null;
}

export interface SpcChartProps {
  width: number;
  height: number;
  echartOptions: EChartsCoreOption;
  /** Superset's context-menu hook (drill to detail); absent where the chart has no context menu. */
  onContextMenu?: HandlerFunction;
  /** The drill-to-detail filters of the point at a row index. */
  pointFilters?: (index: number) => BinaryQueryObjectFilterClause[];
}
