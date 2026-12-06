import type { EChartsCoreOption } from 'echarts/core';
import {
  PostProcessingRule,
  QueryFormColumn,
  QueryFormData,
} from '@superset-ui/core';

/** Visualization type key the plugin is registered under (stored as `viz_type` on saved charts). */
export const SPC_XMR_VIZ_TYPE = 'spc_xmr';

/** Name of the backend post-processing operation (superset-spc, registered via EXTRA_PANDAS_POSTPROCESSING_OPS). */
export const SPC_XMR_OPERATION = 'spc_xmr';

export type BaselineMode = 'all' | 'first_n' | 'x_range' | 'column';
export type ExcludeMode = 'none' | 'column' | 'x';
export type WecoRule = 1 | 2 | 3 | 4;

/** Text controls may hold a number or the text typed so far. */
type NumberText = number | string | null;

/** Form data as buildQuery receives it (snake_case control names); every control is optional on older charts. */
export type SpcXmrFormData = QueryFormData & {
  x_column?: QueryFormColumn;
  value_column?: QueryFormColumn;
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
  known_center?: NumberText;
  known_sigma?: NumberText;
  // Rules (sent to the backend)
  x_rule_1?: boolean;
  x_rule_2?: boolean;
  x_rule_3?: boolean;
  x_rule_4?: boolean;
  mr_rule_1?: boolean;
  // Display (render only)
  show_mr?: boolean;
  x_panel_share?: number;
  shade_baseline?: boolean;
  show_zones?: boolean;
  lsl?: NumberText;
  usl?: NumberText;
};

export type SpcXmrBaseline =
  | { mode: 'all' }
  | { mode: 'first_n'; n: number }
  | { mode: 'x_range'; start: string | null; end: string | null }
  | { mode: 'column'; column: string };

export type SpcXmrExclude = { column: string } | { x: string[] };

/** Options accepted by the backend `spc_xmr` operation (see superset_spc.operations.spc_xmr). */
export interface SpcXmrOperationOptions {
  value: string;
  x?: string;
  baseline?: SpcXmrBaseline;
  exclude?: SpcXmrExclude;
  center?: number;
  sigma?: number;
  x_rules?: WecoRule[];
  mr_rules?: WecoRule[];
}

/**
 * The `spc_xmr` post-processing rule. Superset's PostProcessingRule union only lists its built-in operations, and
 * operations registered through EXTRA_PANDAS_POSTPROCESSING_OPS have no frontend counterpart, so the rule is widened
 * to PostProcessingRule in one place: toPostProcessingRule.
 */
export interface SpcXmrPostProcessingRule {
  operation: typeof SPC_XMR_OPERATION;
  options: SpcXmrOperationOptions;
}

export function toPostProcessingRule(
  rule: SpcXmrPostProcessingRule,
): PostProcessingRule {
  return rule as unknown as PostProcessingRule;
}

/** One row of the `spc_xmr` result: the x column (under its own label) plus the spc_* columns. */
export interface SpcXmrRow {
  [column: string]: string | number | boolean | null;
}

export interface SpcXmrChartProps {
  width: number;
  height: number;
  echartOptions: EChartsCoreOption;
}
