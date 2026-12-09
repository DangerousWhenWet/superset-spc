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
The result starts with the groupby columns, `x` (when given) and the details, followed by the chart's columns prefixed
with `spc_`, including spc_baseline (point used for limits), spc_excluded (left out by `exclude`) and spc_any_signal.
The prefix keeps them from colliding with the dataset's own column names.
'''
from typing import Dict, Iterable, List, Optional

import numpy as np
import pandas as pd

from spc_core.charts import p_chart, xbar_r, xbar_s, xmr
from superset_spc.common import apply_chart, fail, numeric, require_columns, validate_shared
from superset_spc.common import rules as validate_rules

XBAR_R_STATS = ('n', 'mean', 'min', 'max')
XBAR_S_STATS = ('n', 'mean', 'std')


def spc_xmr(df: pd.DataFrame, *, value: str, x: Optional[str] = None, groupby: Optional[List[str]] = None,
            baseline: Optional[dict] = None, exclude: Optional[dict] = None, details: Optional[List[str]] = None,
            center: Optional[float] = None, sigma: Optional[float] = None, x_rules: Iterable[int] = (1, 2, 3, 4),
            mr_rules: Iterable[int] = (1,)) -> pd.DataFrame:
    '''
    XmR chart over raw records, one individual value per row.

    Options (besides the shared ones):
        value: column holding the individual values.
        center, sigma: known values ("standards given") used instead of estimates, each independently.
        x_rules / mr_rules: WECO rules to evaluate on the individuals and moving range panels.
    With `groupby`, a series too short for limits is shown without limits rather than failing the chart. Moving
    ranges touching excluded points are left out of the limits too.

    Chart columns: x, x_cl, x_ucl, x_lcl, x_rule_<k>..., mr, mr_cl, mr_ucl, mr_lcl, mr_rule_<k>..., baseline, excluded,
    any_signal (each prefixed with `spc_`).
    '''
    shared = validate_shared('spc_xmr', df, x=x, groupby=groupby, baseline=baseline, exclude=exclude,
                             details=details)
    require_columns('spc_xmr', df, 'value', [value])
    x_rules, mr_rules = validate_rules('spc_xmr', 'x_rules', x_rules), validate_rules('spc_xmr', 'mr_rules', mr_rules)

    def compute(part: pd.DataFrame, mask: np.ndarray) -> pd.DataFrame:
        return xmr(numeric(part[value]), baseline=mask, center=center, sigma=sigma, x_rules=x_rules,
                   mr_rules=mr_rules).to_frame()

    def no_limits(part: pd.DataFrame) -> pd.DataFrame:
        values = numeric(part[value])
        nan = np.full(len(values), np.nan)
        frame = pd.DataFrame({'x': values.to_numpy(), 'x_cl': nan, 'x_ucl': nan, 'x_lcl': nan})
        for rule in x_rules:
            frame[f'x_rule_{rule}'] = False
        frame = frame.assign(mr=values.diff().abs().to_numpy(), mr_cl=nan, mr_ucl=nan, mr_lcl=nan)
        for rule in mr_rules:
            frame[f'mr_rule_{rule}'] = False
        return frame.assign(baseline=False, any_signal=False)

    return apply_chart(df, shared, compute, fallback=no_limits)


def _subgroup_rows(operation: str, df: pd.DataFrame, stats: Dict[str, str], names: tuple) -> pd.DataFrame:
    '''Check the `stats` option names the query's aggregate columns; keep the subgroups with observations (n >= 1).'''
    if not isinstance(stats, dict) or set(stats) != set(names):
        fail(operation, f'`stats` must name the {list(names)} columns; got {stats!r}')
    require_columns(operation, df, 'stats', [stats[key] for key in names])
    return df[pd.to_numeric(df[stats['n']], errors='coerce') >= 1]


def spc_xbar_r(df: pd.DataFrame, *, stats: Dict[str, str], x: Optional[str] = None,
               groupby: Optional[List[str]] = None, baseline: Optional[dict] = None, exclude: Optional[dict] = None,
               details: Optional[List[str]] = None, center: Optional[float] = None, sigma: Optional[float] = None,
               sigma_method: str = 'mvlue',
               xbar_rules: Iterable[int] = (1, 2, 3, 4), r_rules: Iterable[int] = (1,)) -> pd.DataFrame:
    '''
    X-bar/R chart over one row per subgroup, as SQL aggregates it (e.g. GROUP BY lot, or by hour of a timestamp).

    Options (besides the shared ones; `x` is the subgroup column):
        stats: the query's per-subgroup aggregate columns {"n": COUNT, "mean": AVG, "min": MIN, "max": MAX} of the
           measured value; the range is max - min. Subgroups without observations (n = 0) are left out.
        center, sigma: known values ("standards given") used instead of estimates, each independently.
        sigma_method: "mvlue" (default; ranges weighted by their precision) or "uwave" (plain average), as in qcc.
        xbar_rules / r_rules: WECO rules to evaluate on the averages and ranges panels.

    Chart columns: xbar, xbar_cl, xbar_ucl, xbar_lcl, xbar_rule_<k>..., r, r_cl, r_ucl, r_lcl, r_rule_<k>..., n,
    baseline, excluded, any_signal (each prefixed with `spc_`). Limits vary with each subgroup's size.
    '''
    df = _subgroup_rows('spc_xbar_r', df, stats, XBAR_R_STATS)
    shared = validate_shared('spc_xbar_r', df, x=x, groupby=groupby, baseline=baseline, exclude=exclude,
                             details=details)
    xbar_rules = validate_rules('spc_xbar_r', 'xbar_rules', xbar_rules)
    r_rules = validate_rules('spc_xbar_r', 'r_rules', r_rules)

    def compute(part: pd.DataFrame, mask: np.ndarray) -> pd.DataFrame:
        ranges = numeric(part[stats['max']]) - numeric(part[stats['min']])
        return xbar_r(numeric(part[stats['mean']]), ranges, numeric(part[stats['n']]), baseline=mask, center=center,
                      sigma=sigma, sigma_method=sigma_method, xbar_rules=xbar_rules, r_rules=r_rules).to_frame()

    return apply_chart(df, shared, compute)


def spc_xbar_s(df: pd.DataFrame, *, stats: Dict[str, str], x: Optional[str] = None,
               groupby: Optional[List[str]] = None, baseline: Optional[dict] = None, exclude: Optional[dict] = None,
               details: Optional[List[str]] = None, center: Optional[float] = None, sigma: Optional[float] = None,
               sigma_method: str = 'mvlue',
               xbar_rules: Iterable[int] = (1, 2, 3, 4), s_rules: Iterable[int] = (1,)) -> pd.DataFrame:
    '''
    X-bar/S chart over one row per subgroup, as SQL aggregates it (e.g. GROUP BY lot, or by hour of a timestamp).

    Options (besides the shared ones; `x` is the subgroup column):
        stats: the query's per-subgroup aggregate columns {"n": COUNT, "mean": AVG, "std": STDDEV_SAMP} of the
           measured value. Subgroups without observations (n = 0) are left out; a single observation has no standard
           deviation (SQL gives NULL), so it is plotted on the averages panel only.
        center, sigma: known values ("standards given") used instead of estimates, each independently.
        sigma_method: "mvlue" (default; standard deviations weighted by their precision), "uwave" (plain average) or
           "rmsdf" (pooled), as in qcc.
        xbar_rules / s_rules: WECO rules to evaluate on the averages and standard deviations panels.

    Chart columns: xbar, xbar_cl, xbar_ucl, xbar_lcl, xbar_rule_<k>..., s, s_cl, s_ucl, s_lcl, s_rule_<k>..., n,
    baseline, excluded, any_signal (each prefixed with `spc_`). Limits vary with each subgroup's size.
    '''
    df = _subgroup_rows('spc_xbar_s', df, stats, XBAR_S_STATS)
    shared = validate_shared('spc_xbar_s', df, x=x, groupby=groupby, baseline=baseline, exclude=exclude,
                             details=details)
    xbar_rules = validate_rules('spc_xbar_s', 'xbar_rules', xbar_rules)
    s_rules = validate_rules('spc_xbar_s', 's_rules', s_rules)

    def compute(part: pd.DataFrame, mask: np.ndarray) -> pd.DataFrame:
        return xbar_s(numeric(part[stats['mean']]), numeric(part[stats['std']]), numeric(part[stats['n']]),
                      baseline=mask, center=center, sigma=sigma, sigma_method=sigma_method, xbar_rules=xbar_rules,
                      s_rules=s_rules).to_frame()

    return apply_chart(df, shared, compute)


def spc_p(df: pd.DataFrame, *, nonconforming: str, inspected: str, x: Optional[str] = None,
          groupby: Optional[List[str]] = None, baseline: Optional[dict] = None, exclude: Optional[dict] = None,
          details: Optional[List[str]] = None, p: Optional[float] = None,
          rules: Iterable[int] = (1, 2, 3, 4)) -> pd.DataFrame:
    '''
    p chart over one row per subgroup: how many items were nonconforming out of how many were inspected.

    Options (besides the shared ones; `x` is the subgroup column):
        nonconforming, inspected: the query's per-subgroup count columns (e.g. SUM(defective), COUNT(*)). Subgroups
           with nothing inspected are left out.
        p: known proportion nonconforming ("standard given") used instead of the estimate.
        rules: WECO rules to evaluate.

    Chart columns: p, p_cl, p_ucl, p_lcl, p_rule_<k>..., n, baseline, excluded, any_signal (each prefixed with `spc_`).
    Limits vary with each subgroup's size.
    '''
    require_columns('spc_p', df, 'nonconforming', [nonconforming])
    require_columns('spc_p', df, 'inspected', [inspected])
    df = df[pd.to_numeric(df[inspected], errors='coerce') > 0]
    shared = validate_shared('spc_p', df, x=x, groupby=groupby, baseline=baseline, exclude=exclude,
                             details=details)
    p_rules = validate_rules('spc_p', 'rules', rules)

    def compute(part: pd.DataFrame, mask: np.ndarray) -> pd.DataFrame:
        return p_chart(numeric(part[nonconforming]), numeric(part[inspected]), baseline=mask, p=p,
                       rules=p_rules).to_frame()

    return apply_chart(df, shared, compute)
