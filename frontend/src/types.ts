import {
  PostProcessingRule,
  QueryFormColumn,
  QueryFormData,
} from '@superset-ui/core';

/** Visualization type key the plugin is registered under (stored as `viz_type` on saved charts). */
export const SPC_XMR_VIZ_TYPE = 'spc_xmr';

/** Name of the backend post-processing operation (superset-spc, registered via EXTRA_PANDAS_POSTPROCESSING_OPS). */
export const SPC_XMR_OPERATION = 'spc_xmr';

/** Form data as buildQuery receives it (snake_case control names). */
export type SpcXmrFormData = QueryFormData & {
  x_column?: QueryFormColumn;
  value_column?: QueryFormColumn;
  row_limit?: number;
};

/** Options accepted by the backend `spc_xmr` operation (see superset_spc.operations.spc_xmr). */
export interface SpcXmrOperationOptions {
  value: string;
  x?: string;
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
  rows: SpcXmrRow[];
  xLabel: string;
  valueLabel: string;
  rowLimit?: number;
}
