'''
Post-processing operations: each takes the chart query's DataFrame plus the options sent by the chart plugin, and returns
a DataFrame with one row per plotted point. Superset calls them as `operation(df, **options)`.

Computed columns are prefixed with `spc_` so they never collide with the dataset's own column names.
'''
from dataclasses import dataclass
from typing import Any, Iterable, List, Optional, Sequence

import numpy as np
import pandas as pd

from spc_core.charts import xmr

try:  # a clean HTTP 400 inside Superset; plain ValueError when used (or tested) without it
    from superset.exceptions import InvalidPostProcessingError as OptionsError
except ImportError:  # pragma: no cover - depends on the environment
    OptionsError = ValueError  # pylint: disable=invalid-name

PREFIX = 'spc_'
BASELINE_MODES = ('all', 'first_n', 'x_range', 'column')


def _fail(message: str) -> None:
    raise OptionsError(f'spc_xmr: {message}')


@dataclass(frozen=True)
class _XmROptions:  # pylint: disable=too-many-instance-attributes  # one record of validated options
    '''Validated spc_xmr options (see spc_xmr for their meaning).'''
    value: str
    x: Optional[str]
    groupby: List[str]
    baseline: dict
    exclude: Optional[dict]
    center: Optional[float]
    sigma: Optional[float]
    x_rules: tuple
    mr_rules: tuple

    @property
    def passed_through(self) -> List[str]:
        '''Query columns repeated in the output ahead of the computed ones: groupby, then x.'''
        return [*self.groupby, *([self.x] if self.x is not None else [])]


def _require_columns(df: pd.DataFrame, option: str, columns: Sequence[Optional[str]]) -> None:
    missing = [column for column in columns if column not in df.columns]
    if missing:
        _fail(f'`{option}` must name columns of the query result; {missing!r} not found in {list(df.columns)}')


def _rules(option: str, rules: Iterable[int]) -> tuple:
    rules = tuple(rules)
    if not set(rules) <= {1, 2, 3, 4}:
        _fail(f'`{option}` must only contain WECO rule numbers 1-4; got {list(rules)}')
    return rules


def _validate_baseline(df: pd.DataFrame, baseline: Optional[dict], x: Optional[str]) -> dict:
    baseline = {'mode': 'all'} if baseline is None else baseline
    mode = baseline.get('mode') if isinstance(baseline, dict) else None
    if mode not in BASELINE_MODES:
        _fail(f'`baseline` must be an object with a `mode` of {list(BASELINE_MODES)}; got {baseline!r}')
    if mode == 'first_n' and not (isinstance(baseline.get('n'), int) and not isinstance(baseline['n'], bool)
                                  and baseline['n'] >= 2):
        _fail(f'`baseline.n` must be an integer of at least 2; got {baseline.get("n")!r}')
    if mode == 'x_range':
        if x is None:
            _fail('`baseline` mode "x_range" needs the `x` option')
        if baseline.get('start') is None and baseline.get('end') is None:
            _fail('`baseline` mode "x_range" needs a `start`, an `end`, or both')
    if mode == 'column':
        _require_columns(df, 'baseline.column', [baseline.get('column')])
    return baseline


def _validate_exclude(df: pd.DataFrame, exclude: Optional[dict], x: Optional[str]) -> Optional[dict]:
    if exclude is None:
        return None
    if not isinstance(exclude, dict) or len(exclude) != 1 or not {'column', 'x'} >= set(exclude):
        _fail(f'`exclude` must be {{"column": <name>}} or {{"x": [<values>]}}; got {exclude!r}')
    if 'column' in exclude:
        _require_columns(df, 'exclude.column', [exclude['column']])
    elif x is None or not isinstance(exclude['x'], list):
        _fail('`exclude.x` must be a list of x values, and needs the `x` option')
    return exclude


def _as_x_dtype(column: pd.Series, values: List[Any]) -> List[Any]:
    '''
    Option values in the x column's type, so they compare correctly: chart controls send them as JSON numbers or as
    text (e.g. "20" or "2026-03-31"). Missing values (None) stay missing.
    '''
    try:
        if pd.api.types.is_datetime64_any_dtype(column):
            return list(pd.to_datetime(values))
        if pd.api.types.is_numeric_dtype(column):
            return list(pd.to_numeric(pd.Series(values, dtype=object)))
    except (ValueError, TypeError) as exc:
        _fail(f'x values {values!r} cannot be compared with the x column ({column.dtype}): {exc}')
    return values


def _flags(column: pd.Series) -> np.ndarray:
    '''Boolean flags from a boolean (or 0/1) query column; missing counts as False.'''
    return column.astype(object).where(column.notna(), False).astype(bool).to_numpy()


def _excluded(part: pd.DataFrame, opts: _XmROptions) -> np.ndarray:
    '''Points the `exclude` option leaves out of the limit calculation (all False without it).'''
    if opts.exclude is None:
        return np.zeros(len(part), dtype=bool)
    if 'column' in opts.exclude:
        return _flags(part[opts.exclude['column']])
    return part[opts.x].isin(_as_x_dtype(part[opts.x], opts.exclude['x'])).to_numpy()


def _limits_mask(part: pd.DataFrame, opts: _XmROptions, excluded: np.ndarray) -> np.ndarray:
    '''Which of the series' points the limits are computed from: the baseline, minus excluded points.'''
    n, mode = len(part), opts.baseline['mode']
    if mode == 'first_n':
        mask = np.arange(n) < opts.baseline['n']
    elif mode == 'x_range':
        start, end = _as_x_dtype(part[opts.x], [opts.baseline.get('start'), opts.baseline.get('end')])
        mask = np.ones(n, dtype=bool)
        if start is not None and not pd.isna(start):
            mask &= (part[opts.x] >= start).to_numpy()
        if end is not None and not pd.isna(end):
            mask &= (part[opts.x] <= end).to_numpy()
    elif mode == 'column':
        mask = _flags(part[opts.baseline['column']])
    else:
        mask = np.ones(n, dtype=bool)
    return mask & ~excluded


def _no_limits_frame(values: pd.Series, opts: _XmROptions) -> pd.DataFrame:
    '''Same columns as an XmR frame, for a series too short to compute limits: values only, no limits, no signals.'''
    nan = np.full(len(values), np.nan)
    frame = pd.DataFrame({'x': values.to_numpy(), 'x_cl': nan, 'x_ucl': nan, 'x_lcl': nan})
    for rule in opts.x_rules:
        frame[f'x_rule_{rule}'] = False
    frame = frame.assign(mr=values.diff().abs().to_numpy(), mr_cl=nan, mr_ucl=nan, mr_lcl=nan)
    for rule in opts.mr_rules:
        frame[f'mr_rule_{rule}'] = False
    return frame.assign(baseline=False, any_signal=False)


def _series_frame(part: pd.DataFrame, opts: _XmROptions) -> pd.DataFrame:
    '''Prefixed XmR columns for one series, preceded by its passed-through (groupby and x) columns.'''
    values = pd.to_numeric(part[opts.value], errors='coerce').reset_index(drop=True)
    excluded = _excluded(part, opts)
    try:
        frame = xmr(values, baseline=_limits_mask(part, opts, excluded), center=opts.center, sigma=opts.sigma,
                    x_rules=opts.x_rules, mr_rules=opts.mr_rules).to_frame()
    except ValueError as exc:
        if not opts.groupby:
            _fail(str(exc))
        frame = _no_limits_frame(values, opts)
    frame.insert(frame.columns.get_loc('baseline') + 1, 'excluded', excluded)
    frame = frame.add_prefix(PREFIX)
    for position, column in enumerate(opts.passed_through):
        frame.insert(position, column, part[column].to_numpy())
    return frame


def spc_xmr(df: pd.DataFrame, *, value: str, x: Optional[str] = None, groupby: Optional[List[str]] = None,
            baseline: Optional[dict] = None, exclude: Optional[dict] = None, center: Optional[float] = None,
            sigma: Optional[float] = None, x_rules: Iterable[int] = (1, 2, 3, 4),
            mr_rules: Iterable[int] = (1,)) -> pd.DataFrame:
    '''
    XmR chart over the query result.

    Options:
        value: column holding the individual values.
        x: column giving the order of the points (e.g. a timestamp or batch number); rows are sorted by it. If omitted,
           rows keep the query's order.
        groupby: columns splitting the rows into independent series (e.g. one chart per machine); each series gets its
           own limits. A series too short for limits is returned without limits rather than failing the chart.
        baseline: which points of each series the limits are computed from; default all.
           {"mode": "all"} | {"mode": "first_n", "n": 20} | {"mode": "x_range", "start": ..., "end": ...} (inclusive,
           either bound optional; needs `x`) | {"mode": "column", "column": "<boolean column>"}
        exclude: points left out of the limit calculation but still plotted, e.g. known special causes:
           {"column": "<boolean column>"} | {"x": [<x values>]} (needs `x`). Moving ranges touching them are left out too.
        center, sigma: known values ("standards given") used instead of estimates, each independently.
        x_rules / mr_rules: WECO rules to evaluate on the individuals and moving range panels.

    Returns the groupby columns and `x` (when given), then spc_core's XmR columns prefixed with `spc_`:
    spc_x, spc_x_cl, spc_x_ucl, spc_x_lcl, spc_x_rule_<k>..., spc_mr, spc_mr_cl, spc_mr_ucl, spc_mr_lcl,
    spc_mr_rule_<k>..., spc_baseline (point used for limits), spc_excluded (left out by `exclude`), spc_any_signal.
    '''
    groupby = list(groupby or [])
    _require_columns(df, 'value', [value])
    _require_columns(df, 'x', [x] if x is not None else [])
    _require_columns(df, 'groupby', groupby)
    opts = _XmROptions(value=value, x=x, groupby=groupby, baseline=_validate_baseline(df, baseline, x),
                       exclude=_validate_exclude(df, exclude, x), center=center, sigma=sigma,
                       x_rules=_rules('x_rules', x_rules), mr_rules=_rules('mr_rules', mr_rules))
    passed = opts.passed_through
    if len(set(passed)) < len(passed) or any(column.startswith(PREFIX) for column in passed):
        _fail(f'`x` and `groupby` columns must be distinct and must not start with {PREFIX!r}; got x={x!r}, '
              f'groupby={groupby!r}')
    if x is not None:
        df = df.sort_values(x, kind='stable')
    series = df.groupby(groupby, sort=True, dropna=False) if groupby else [((), df)]
    return pd.concat([_series_frame(part, opts) for _, part in series], ignore_index=True)
