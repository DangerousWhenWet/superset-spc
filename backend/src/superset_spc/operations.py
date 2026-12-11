'''
Post-processing operations: each takes the chart query's DataFrame plus the options sent by the chart plugin, and returns
a DataFrame with one row per plotted point. Superset calls them as `operation(df, **options)`.

Every operation accepts the shared options (see common.validate_shared):
    x: column giving the order of the points (e.g. a timestamp, batch or subgroup); rows are sorted by it. If omitted,
       rows keep the query's order.
    groupby: columns splitting the rows into independent series (e.g. one chart per machine); each gets its own limits.
    baseline: which points of each series the limits are computed from; default all.
       {"mode": "all"} | {"mode": "first_n", "n": 20} | {"mode": "x_range", "start": ..., "end": ...} (inclusive,
       either bound optional; needs `x`) | {"mode": "column", "column": "<boolean column>"}
    exclude: points left out of the limit calculation but still plotted, e.g. known special causes:
       {"column": "<boolean column>"} | {"x": [<x values>]} (needs `x`)
    details: query columns copied to the result unchanged, e.g. serial numbers or operators shown in the chart's
       tooltip. On the subgroup charts these are per-subgroup aggregates (e.g. a list of the subgroup's serials).
    phase: a column with the state of the process for each row (e.g. the product revision), copied to the result
       after x; the chart marks where it changes.
    stages: true to calculate the limits for each phase (needs `phase`): each run of rows with the same phase gets its
       own limits, from its own rows, as a separate chart (spc_core `by_stage`). The baseline applies in each phase
       (first_n: the first N of each phase). The capability is that of the last phase.
    spec: specification limits and target, typed or from columns (see superset_spc.spec). The result gets spc_lsl,
       spc_usl and spc_target for each row; the XmR, X-bar/R and X-bar/S charts also get the capability (spc_cp,
       spc_cpk, spc_pp, spc_ppk, spc_capability_signals) with the spec limits of the latest row of each series.
The result starts with the groupby columns, `x` (when given) and the details, followed by the chart's columns prefixed
with `spc_`, including spc_baseline (point used for limits), spc_excluded (left out by `exclude`) and spc_any_signal.
The prefix keeps them from colliding with the dataset's own column names.
'''
from typing import Dict, Iterable, List, Optional

import numpy as np
import pandas as pd

from spc_core.capability import capability, capability_indices, overall_from_summaries
from spc_core.charts import p_chart, xbar_r, xbar_s, xmr
from superset_spc.common import apply_chart, fail, numeric, require_columns, run_chart, validate_known, validate_shared
from superset_spc.common import rules as validate_rules
from superset_spc.overview import xmr_without_limits
from superset_spc.spec import add_spec, capability_values, validate_spec

XBAR_R_STATS = ('n', 'mean', 'min', 'max')
#: optional: with the standard deviation of each subgroup, the X-bar/R chart also gets Pp and Ppk
XBAR_R_OPTIONAL_STATS = ('std',)
XBAR_S_STATS = ('n', 'mean', 'std')


def spc_xmr(df: pd.DataFrame, *, value: str, x: Optional[str] = None,  # pylint: disable=too-many-arguments,too-many-locals
            groupby: Optional[List[str]] = None, baseline: Optional[dict] = None, exclude: Optional[dict] = None,
            details: Optional[List[str]] = None, phase: Optional[str] = None, stages: bool = False,
            center: Optional[float] = None, sigma: Optional[float] = None, center_column: Optional[str] = None,
            sigma_column: Optional[str] = None, x_rules: Iterable[int] = (1, 2, 3, 4), mr_rules: Iterable[int] = (1,),
            spec: Optional[dict] = None) -> pd.DataFrame:
    '''
    XmR chart over raw records, one individual value per row.

    Options (besides the shared ones):
        value: column holding the individual values.
        center, sigma: known values ("standards given") used instead of estimates, each independently.
        center_column, sigma_column: instead of `center` and `sigma`, columns with the known values (e.g. from a table
           of locked limits): the last number of the column in each series (with `stages`, in each stage). A series or
           stage without one estimates that value. Giving both `center` and `center_column` (or both sigmas) fails.
        x_rules / mr_rules: WECO rules to evaluate on the individuals and moving range panels.
        spec: spec limits and target; Pp and Ppk use the standard deviation of the individual values.
    With `groupby`, a series too short for limits is shown without limits rather than failing the chart. Moving
    ranges touching excluded points are left out of the limits too.

    Chart columns: x, x_cl, x_ucl, x_lcl, x_rule_<k>..., mr, mr_cl, mr_ucl, mr_lcl, mr_rule_<k>..., baseline, excluded,
    any_signal, and with center_column / sigma_column, known_center / known_sigma: whether the point's limits use a
    value from the column (each prefixed with `spc_`).
    '''
    shared = validate_shared('spc_xmr', df, x=x, groupby=groupby, baseline=baseline, exclude=exclude,
                             details=details, phase=phase, stages=stages)
    require_columns('spc_xmr', df, 'value', [value])
    x_rules, mr_rules = validate_rules('spc_xmr', 'x_rules', x_rules), validate_rules('spc_xmr', 'mr_rules', mr_rules)
    spec = validate_spec('spc_xmr', df, spec)
    known = validate_known('spc_xmr', df, center=center, sigma=sigma, center_column=center_column,
                           sigma_column=sigma_column)

    def compute(part: pd.DataFrame, mask: np.ndarray) -> pd.DataFrame:
        run = run_chart(shared, part, xmr, numeric(part[value]), baseline=mask, known=known,
                        x_rules=x_rules, mr_rules=mr_rules)
        return add_spec(run.frame(), part, spec,
                        lambda lsl, usl: capability_values(capability(run.current, lsl, usl)))

    def no_limits(part: pd.DataFrame) -> pd.DataFrame:
        return add_spec(xmr_without_limits(numeric(part[value]), x_rules, mr_rules), part, spec)

    return apply_chart(df, shared, compute, fallback=no_limits)


def _subgroup_rows(operation: str, df: pd.DataFrame, stats: Dict[str, str], names: tuple,
                   optional: tuple = ()) -> pd.DataFrame:
    '''Check the `stats` option names the query's aggregate columns; keep the subgroups with observations (n >= 1).'''
    if not isinstance(stats, dict) or not set(names) <= set(stats) <= {*names, *optional}:
        extra = f' (optionally also {list(optional)})' if optional else ''
        fail(operation, f'`stats` must name the {list(names)} columns{extra}; got {stats!r}')
    require_columns(operation, df, 'stats', list(stats.values()))
    return df[pd.to_numeric(df[stats['n']], errors='coerce') >= 1]


def spc_xbar_r(df: pd.DataFrame, *, stats: Dict[str, str], x: Optional[str] = None,  # pylint: disable=too-many-arguments,too-many-locals
               groupby: Optional[List[str]] = None, baseline: Optional[dict] = None, exclude: Optional[dict] = None,
               details: Optional[List[str]] = None, phase: Optional[str] = None, stages: bool = False,
               center: Optional[float] = None, sigma: Optional[float] = None, center_column: Optional[str] = None,
               sigma_column: Optional[str] = None, sigma_method: str = 'mvlue',
               xbar_rules: Iterable[int] = (1, 2, 3, 4), r_rules: Iterable[int] = (1,),
               spec: Optional[dict] = None) -> pd.DataFrame:
    '''
    X-bar/R chart over one row per subgroup, as SQL aggregates it (e.g. GROUP BY lot, or by hour of a timestamp).

    Options (besides the shared ones; `x` is the subgroup column):
        stats: the query's per-subgroup aggregate columns {"n": COUNT, "mean": AVG, "min": MIN, "max": MAX} of the
           measured value; the range is max - min. Subgroups without observations (n = 0) are left out. An optional
           "std" (STDDEV_SAMP) gives Pp and Ppk; without it they are missing.
        center, sigma: known values ("standards given") used instead of estimates, each independently.
        center_column, sigma_column: columns with the known values, as for spc_xmr. In the query they are per-subgroup
           aggregates (e.g. MAX), like the other subgroup columns.
        sigma_method: "mvlue" (default; ranges weighted by their precision) or "uwave" (plain average), as in qcc.
        xbar_rules / r_rules: WECO rules to evaluate on the averages and ranges panels.

    Chart columns: xbar, xbar_cl, xbar_ucl, xbar_lcl, xbar_rule_<k>..., r, r_cl, r_ucl, r_lcl, r_rule_<k>..., n,
    baseline, excluded, any_signal, known_center / known_sigma as for spc_xmr (each prefixed with `spc_`). Limits vary
    with each subgroup's size.
    '''
    df = _subgroup_rows('spc_xbar_r', df, stats, XBAR_R_STATS, XBAR_R_OPTIONAL_STATS)
    shared = validate_shared('spc_xbar_r', df, x=x, groupby=groupby, baseline=baseline, exclude=exclude,
                             details=details, phase=phase, stages=stages)
    xbar_rules = validate_rules('spc_xbar_r', 'xbar_rules', xbar_rules)
    r_rules = validate_rules('spc_xbar_r', 'r_rules', r_rules)
    spec = validate_spec('spc_xbar_r', df, spec)
    known = validate_known('spc_xbar_r', df, center=center, sigma=sigma, center_column=center_column,
                           sigma_column=sigma_column)

    def compute(part: pd.DataFrame, mask: np.ndarray) -> pd.DataFrame:
        ranges = numeric(part[stats['max']]) - numeric(part[stats['min']])
        run = run_chart(shared, part, xbar_r, numeric(part[stats['mean']]), ranges, numeric(part[stats['n']]),
                        baseline=mask, known=known, sigma_method=sigma_method, xbar_rules=xbar_rules,
                        r_rules=r_rules)

        def capability_of(lsl, usl):
            values = capability_values(capability(run.current, lsl, usl))
            current = part.iloc[run.rows]
            mean, std = (overall_from_summaries(numeric(current[stats['mean']]), numeric(current[stats['std']]),
                                                numeric(current[stats['n']])) if 'std' in stats else (None, None))
            if mean is not None and std:
                overall = capability_indices(mean, std, lsl, usl)
                values.update(pp=np.nan if overall.potential is None else overall.potential, ppk=overall.k)
            return values

        return add_spec(run.frame(), part, spec, capability_of)

    return apply_chart(df, shared, compute)


def spc_xbar_s(df: pd.DataFrame, *, stats: Dict[str, str], x: Optional[str] = None,  # pylint: disable=too-many-arguments,too-many-locals
               groupby: Optional[List[str]] = None, baseline: Optional[dict] = None, exclude: Optional[dict] = None,
               details: Optional[List[str]] = None, phase: Optional[str] = None, stages: bool = False,
               center: Optional[float] = None, sigma: Optional[float] = None, center_column: Optional[str] = None,
               sigma_column: Optional[str] = None, sigma_method: str = 'mvlue',
               xbar_rules: Iterable[int] = (1, 2, 3, 4), s_rules: Iterable[int] = (1,),
               spec: Optional[dict] = None) -> pd.DataFrame:
    '''
    X-bar/S chart over one row per subgroup, as SQL aggregates it (e.g. GROUP BY lot, or by hour of a timestamp).

    Options (besides the shared ones; `x` is the subgroup column):
        stats: the query's per-subgroup aggregate columns {"n": COUNT, "mean": AVG, "std": STDDEV_SAMP} of the
           measured value. Subgroups without observations (n = 0) are left out; a single observation has no standard
           deviation (SQL gives NULL), so it is plotted on the averages panel only.
        center, sigma: known values ("standards given") used instead of estimates, each independently.
        center_column, sigma_column: columns with the known values, as for spc_xmr. In the query they are per-subgroup
           aggregates (e.g. MAX), like the other subgroup columns.
        sigma_method: "mvlue" (default; standard deviations weighted by their precision), "uwave" (plain average) or
           "rmsdf" (pooled), as in qcc.
        xbar_rules / s_rules: WECO rules to evaluate on the averages and standard deviations panels.

    Chart columns: xbar, xbar_cl, xbar_ucl, xbar_lcl, xbar_rule_<k>..., s, s_cl, s_ucl, s_lcl, s_rule_<k>..., n,
    baseline, excluded, any_signal, known_center / known_sigma as for spc_xmr (each prefixed with `spc_`). Limits vary
    with each subgroup's size.
    '''
    df = _subgroup_rows('spc_xbar_s', df, stats, XBAR_S_STATS)
    shared = validate_shared('spc_xbar_s', df, x=x, groupby=groupby, baseline=baseline, exclude=exclude,
                             details=details, phase=phase, stages=stages)
    xbar_rules = validate_rules('spc_xbar_s', 'xbar_rules', xbar_rules)
    s_rules = validate_rules('spc_xbar_s', 's_rules', s_rules)
    spec = validate_spec('spc_xbar_s', df, spec)
    known = validate_known('spc_xbar_s', df, center=center, sigma=sigma, center_column=center_column,
                           sigma_column=sigma_column)

    def compute(part: pd.DataFrame, mask: np.ndarray) -> pd.DataFrame:
        run = run_chart(shared, part, xbar_s, numeric(part[stats['mean']]), numeric(part[stats['std']]),
                        numeric(part[stats['n']]), baseline=mask, known=known,
                        sigma_method=sigma_method, xbar_rules=xbar_rules, s_rules=s_rules)
        return add_spec(run.frame(), part, spec,
                        lambda lsl, usl: capability_values(capability(run.current, lsl, usl)))

    return apply_chart(df, shared, compute)


def spc_p(df: pd.DataFrame, *, nonconforming: str, inspected: str,  # pylint: disable=too-many-arguments,too-many-locals
          x: Optional[str] = None,
          groupby: Optional[List[str]] = None, baseline: Optional[dict] = None, exclude: Optional[dict] = None,
          details: Optional[List[str]] = None, phase: Optional[str] = None, stages: bool = False,
          p: Optional[float] = None, rules: Iterable[int] = (1, 2, 3, 4), spec: Optional[dict] = None) -> pd.DataFrame:
    '''
    p chart over one row per subgroup: how many items were nonconforming out of how many were inspected.

    Options (besides the shared ones; `x` is the subgroup column):
        nonconforming, inspected: the query's per-subgroup count columns (e.g. SUM(defective), COUNT(*)). Subgroups
           with nothing inspected are left out.
        p: known proportion nonconforming ("standard given") used instead of the estimate.
        rules: WECO rules to evaluate.
        spec: spec limits and target, as proportions (no capability on the p chart).

    Chart columns: p, p_cl, p_ucl, p_lcl, p_rule_<k>..., n, baseline, excluded, any_signal (each prefixed with `spc_`).
    Limits vary with each subgroup's size.
    '''
    require_columns('spc_p', df, 'nonconforming', [nonconforming])
    require_columns('spc_p', df, 'inspected', [inspected])
    df = df[pd.to_numeric(df[inspected], errors='coerce') > 0]
    shared = validate_shared('spc_p', df, x=x, groupby=groupby, baseline=baseline, exclude=exclude,
                             details=details, phase=phase, stages=stages)
    p_rules = validate_rules('spc_p', 'rules', rules)
    spec = validate_spec('spc_p', df, spec)

    def compute(part: pd.DataFrame, mask: np.ndarray) -> pd.DataFrame:
        frame = run_chart(shared, part, p_chart, numeric(part[nonconforming]), numeric(part[inspected]),
                          baseline=mask, p=p, rules=p_rules).result.to_frame()
        return add_spec(frame, part, spec)

    return apply_chart(df, shared, compute)
