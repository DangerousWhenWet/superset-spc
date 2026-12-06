'''
Post-processing operations: each takes the chart query's DataFrame plus the options sent by the chart plugin, and returns
a DataFrame with one row per plotted point. Superset calls them as `operation(df, **options)`.

Computed columns are prefixed with `spc_` so they never collide with the dataset's own column names.
'''
from typing import Iterable, List, Optional, Sequence

import numpy as np
import pandas as pd

from spc_core.charts import xmr

try:  # a clean HTTP 400 inside Superset; plain ValueError when used (or tested) without it
    from superset.exceptions import InvalidPostProcessingError as OptionsError
except ImportError:  # pragma: no cover - depends on the environment
    OptionsError = ValueError  # pylint: disable=invalid-name

PREFIX = 'spc_'


def _require_columns(df: pd.DataFrame, option: str, columns: Sequence[Optional[str]]) -> None:
    missing = [column for column in columns if column not in df.columns]
    if missing:
        raise OptionsError(f'spc_xmr: `{option}` must name columns of the query result; {missing!r} not found in '
                           f'{list(df.columns)}')


def _rules(option: str, rules: Iterable[int]) -> tuple:
    rules = tuple(rules)
    if not set(rules) <= {1, 2, 3, 4}:
        raise OptionsError(f'spc_xmr: `{option}` must only contain WECO rule numbers 1-4; got {list(rules)}')
    return rules


def _xmr_frame(values: pd.Series, baseline_points: Optional[int], x_rules: tuple, mr_rules: tuple) -> pd.DataFrame:
    '''spc_core XmR columns for one series; the limits of the baseline that fits the series' length.'''
    baseline = None if baseline_points is None else slice(0, baseline_points)
    return xmr(values, baseline=baseline, x_rules=x_rules, mr_rules=mr_rules).to_frame()


def _no_limits_frame(values: pd.Series, x_rules: tuple, mr_rules: tuple) -> pd.DataFrame:
    '''Same columns as _xmr_frame for a series too short to compute limits: values only, no limits, no signals.'''
    nan = np.full(len(values), np.nan)
    frame = pd.DataFrame({'x': values.to_numpy(), 'x_cl': nan, 'x_ucl': nan, 'x_lcl': nan})
    for rule in x_rules:
        frame[f'x_rule_{rule}'] = False
    frame = frame.assign(mr=values.diff().abs().to_numpy(), mr_cl=nan, mr_ucl=nan, mr_lcl=nan)
    for rule in mr_rules:
        frame[f'mr_rule_{rule}'] = False
    return frame.assign(baseline=False, any_signal=False)


def spc_xmr(df: pd.DataFrame, *, value: str, x: Optional[str] = None, groupby: Optional[List[str]] = None,
            baseline_points: Optional[int] = None, x_rules: Iterable[int] = (1, 2, 3, 4),
            mr_rules: Iterable[int] = (1,)) -> pd.DataFrame:
    '''
    XmR chart over the query result.

    Options:
        value: column holding the individual values.
        x: column giving the order of the points (e.g. a timestamp or batch number); rows are sorted by it. If omitted,
           rows keep the query's order.
        groupby: columns splitting the rows into independent series (e.g. one chart per machine); each series gets its
           own limits. A series too short for limits (fewer than 2 consecutive values) is returned without limits.
        baseline_points: compute each series' limits from its first N points only (default: all points).
        x_rules / mr_rules: WECO rules to evaluate on the individuals and moving range panels.

    Returns the groupby columns and `x` (when given), then spc_core's XmR columns prefixed with `spc_`:
    spc_x, spc_x_cl, spc_x_ucl, spc_x_lcl, spc_x_rule_<k>..., spc_mr, spc_mr_cl, spc_mr_ucl, spc_mr_lcl,
    spc_mr_rule_<k>..., spc_baseline, spc_any_signal.
    '''
    groupby = list(groupby or [])
    _require_columns(df, 'value', [value])
    _require_columns(df, 'x', [x] if x is not None else [])
    _require_columns(df, 'groupby', groupby)
    if baseline_points is not None and not (isinstance(baseline_points, int) and baseline_points >= 2):
        raise OptionsError(f'spc_xmr: `baseline_points` must be an integer of at least 2; got {baseline_points!r}')
    x_rules, mr_rules = _rules('x_rules', x_rules), _rules('mr_rules', mr_rules)
    passed_through = [*groupby, *([x] if x is not None else [])]
    if len(set(passed_through)) < len(passed_through) or any(c.startswith(PREFIX) for c in passed_through):
        raise OptionsError(f'spc_xmr: `x` and `groupby` columns must be distinct and must not start with {PREFIX!r}; '
                           f'got x={x!r}, groupby={groupby!r}')
    if x is not None:
        df = df.sort_values(x, kind='stable')

    series = df.groupby(groupby, sort=True, dropna=False) if groupby else [((), df)]
    rules = (x_rules, mr_rules)
    return pd.concat([_series_frame(part, value, passed_through, baseline_points=baseline_points, rules=rules,
                                    grouped=bool(groupby))
                      for _, part in series], ignore_index=True)


def _series_frame(part: pd.DataFrame, value: str, passed_through: List[str], *, baseline_points: Optional[int],
                  rules: tuple, grouped: bool) -> pd.DataFrame:
    '''Prefixed XmR columns for one series, preceded by its passed-through (groupby and x) columns.'''
    values = pd.to_numeric(part[value], errors='coerce').reset_index(drop=True)
    try:
        frame = _xmr_frame(values, baseline_points, *rules)
    except ValueError as exc:
        if not grouped:
            raise OptionsError(f'spc_xmr: {exc}') from exc
        frame = _no_limits_frame(values, *rules)
    frame = frame.add_prefix(PREFIX)
    for position, column in enumerate(passed_through):
        frame.insert(position, column, part[column].to_numpy())
    return frame
