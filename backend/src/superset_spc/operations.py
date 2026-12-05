'''
Post-processing operations: each takes the chart query's DataFrame plus the options sent by the chart plugin, and returns
a DataFrame with one row per plotted point. Superset calls them as `operation(df, **options)`.
'''
from typing import Iterable, Optional

import pandas as pd

from spc_core.charts import xmr

try:  # a clean HTTP 400 inside Superset; plain ValueError when used (or tested) without it
    from superset.exceptions import InvalidPostProcessingError as OptionsError
except ImportError:  # pragma: no cover - depends on the environment
    OptionsError = ValueError  # pylint: disable=invalid-name


def _require_column(df: pd.DataFrame, option: str, column: Optional[str]) -> None:
    if column not in df.columns:
        raise OptionsError(f'spc_xmr: `{option}` must name a column of the query result; got {column!r}, '
                           f'available: {list(df.columns)}')


def _rules(option: str, rules: Iterable[int]) -> tuple:
    rules = tuple(rules)
    if not set(rules) <= {1, 2, 3, 4}:
        raise OptionsError(f'spc_xmr: `{option}` must only contain WECO rule numbers 1-4; got {list(rules)}')
    return rules


def spc_xmr(df: pd.DataFrame, *, value: str, x: Optional[str] = None, baseline_points: Optional[int] = None,
            x_rules: Iterable[int] = (1, 2, 3, 4), mr_rules: Iterable[int] = (1,)) -> pd.DataFrame:
    '''
    XmR chart over the query result.

    Options:
        value: column holding the individual values.
        x: column giving the order of the points (e.g. a timestamp or batch number); rows are sorted by it and it is
           returned as the first column. If omitted, rows keep the query's order.
        baseline_points: compute limits from the first N points only (default: all points).
        x_rules / mr_rules: WECO rules to evaluate on the individuals and moving range panels.

    Returns `x` (if given) followed by spc_core's XmR columns: x, x_cl, x_ucl, x_lcl, x_rule_<k>..., mr, mr_cl, mr_ucl,
    mr_lcl, mr_rule_<k>..., baseline, any_signal.
    '''
    _require_column(df, 'value', value)
    if x is not None:
        _require_column(df, 'x', x)
        df = df.sort_values(x, kind='stable')
    if baseline_points is not None and not (isinstance(baseline_points, int) and 2 <= baseline_points <= len(df)):
        raise OptionsError(f'spc_xmr: `baseline_points` must be an integer from 2 to {len(df)}; got {baseline_points!r}')

    values = pd.to_numeric(df[value], errors='coerce').reset_index(drop=True)
    try:
        result = xmr(values, baseline=None if baseline_points is None else slice(0, baseline_points),
                     x_rules=_rules('x_rules', x_rules), mr_rules=_rules('mr_rules', mr_rules))
    except ValueError as exc:
        raise OptionsError(f'spc_xmr: {exc}') from exc

    frame = result.to_frame()
    if x is None:
        return frame
    if x in frame.columns:
        raise OptionsError(f'spc_xmr: the x column {x!r} clashes with an output column name; rename it in the query')
    frame.insert(0, x, df[x].to_numpy())
    return frame
