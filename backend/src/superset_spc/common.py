'''
Plumbing shared by the post-processing operations: option validation, which rows set the limits, and assembling the
output (passed-through query columns, then the chart's columns prefixed with `spc_`).
'''
from dataclasses import dataclass
from types import MappingProxyType
from typing import Any, Callable, Iterable, List, Mapping, NamedTuple, Optional, Sequence, Tuple

import numpy as np
import pandas as pd

from spc_core.stages import by_stage, stage_runs

try:  # a clean HTTP 400 inside Superset; plain ValueError when used (or tested) without it
    from superset.exceptions import InvalidPostProcessingError as OptionsError
except ImportError:  # pragma: no cover - depends on the environment
    OptionsError = ValueError  # pylint: disable=invalid-name

PREFIX = 'spc_'
BASELINE_MODES = ('all', 'first_n', 'x_range', 'column')


def fail(operation: str, message: str) -> None:
    '''Reject the request with a message naming the operation.'''
    raise OptionsError(f'{operation}: {message}')


def require_columns(operation: str, df: pd.DataFrame, option: str, columns: Sequence[Optional[str]]) -> None:
    '''Fail unless every column named by `option` is in the query result.'''
    missing = [column for column in columns if column not in df.columns]
    if missing:
        fail(operation, f'`{option}` must name columns of the query result; {missing!r} not found in {list(df.columns)}')


def rules(operation: str, option: str, values: Iterable[int]) -> tuple:
    '''Validated WECO rule numbers.'''
    values = tuple(values)
    if not set(values) <= {1, 2, 3, 4}:
        fail(operation, f'`{option}` must only contain WECO rule numbers 1-4; got {list(values)}')
    return values


def numeric(column: pd.Series) -> pd.Series:
    '''A query column as floats, positionally indexed; anything that is not a number becomes missing.'''
    return pd.to_numeric(column, errors='coerce').reset_index(drop=True)


def last_number(column: pd.Series) -> Optional[float]:
    '''The last value of a column that is a number, or None.'''
    values = numeric(column).dropna()
    return float(values.iloc[-1]) if len(values) else None


@dataclass(frozen=True)
class Known:
    '''
    Known values ("standards given") of the XmR, X-bar/R and X-bar/S charts, used instead of estimates: typed numbers,
    or columns with the value of each series (e.g. from a table of locked limits). At most one of each pair is set.
    '''
    center: Optional[float] = None
    sigma: Optional[float] = None
    center_column: Optional[str] = None
    sigma_column: Optional[str] = None

    @property
    def columns(self) -> List[Tuple[str, str]]:
        '''(name, column) of the known values that come from columns.'''
        return [(name, column) for name, column in (('center', self.center_column), ('sigma', self.sigma_column))
                if column is not None]


def validate_known(operation: str, df: pd.DataFrame, *, center: Optional[float], sigma: Optional[float],
                   center_column: Optional[str], sigma_column: Optional[str]) -> Known:
    '''The known values; a typed value and a column for the same quantity are rejected, rather than one winning.'''
    for name, typed, column in (('center', center, center_column), ('sigma', sigma, sigma_column)):
        if typed is not None and column is not None:
            fail(operation, f'give `{name}` or `{name}_column`, not both; got {name}={typed!r}, '
                            f'{name}_column={column!r}')
        if column is not None:
            if not isinstance(column, str):
                fail(operation, f'`{name}_column` must be a column name; got {column!r}')
            require_columns(operation, df, f'{name}_column', [column])
    return Known(center=center, sigma=sigma, center_column=center_column, sigma_column=sigma_column)


@dataclass(frozen=True)
class Shared:  # pylint: disable=too-many-instance-attributes  # one attribute per option
    '''Options every operation accepts: point order, series, and which points set the limits.'''
    operation: str
    x: Optional[str]
    groupby: List[str]
    baseline: dict
    exclude: Optional[dict]
    details: Tuple[str, ...] = ()
    phase: Optional[str] = None
    stages: bool = False

    @property
    def passed_through(self) -> List[str]:
        '''
        Query columns repeated in the output ahead of the computed ones: groupby, then x, then the phase column and the
        detail columns that are not already among them.
        '''
        keys = [*self.groupby, *([self.x] if self.x is not None else [])]
        extra = [*([self.phase] if self.phase is not None else []), *self.details]
        return [*keys, *dict.fromkeys(column for column in extra if column not in keys)]


def _validate_baseline(operation: str, df: pd.DataFrame, baseline: Optional[dict], x: Optional[str]) -> dict:
    baseline = {'mode': 'all'} if baseline is None else baseline
    mode = baseline.get('mode') if isinstance(baseline, dict) else None
    if mode not in BASELINE_MODES:
        fail(operation, f'`baseline` must be an object with a `mode` of {list(BASELINE_MODES)}; got {baseline!r}')
    if mode == 'first_n' and not (isinstance(baseline.get('n'), int) and not isinstance(baseline['n'], bool)
                                  and baseline['n'] >= 2):
        fail(operation, f'`baseline.n` must be an integer of at least 2; got {baseline.get("n")!r}')
    if mode == 'x_range':
        if x is None:
            fail(operation, '`baseline` mode "x_range" needs the `x` option')
        if baseline.get('start') is None and baseline.get('end') is None:
            fail(operation, '`baseline` mode "x_range" needs a `start`, an `end`, or both')
    if mode == 'column':
        require_columns(operation, df, 'baseline.column', [baseline.get('column')])
    return baseline


def _validate_exclude(operation: str, df: pd.DataFrame, exclude: Optional[dict], x: Optional[str]) -> Optional[dict]:
    if exclude is None:
        return None
    if not isinstance(exclude, dict) or len(exclude) != 1 or not {'column', 'x'} >= set(exclude):
        fail(operation, f'`exclude` must be {{"column": <name>}} or {{"x": [<values>]}}; got {exclude!r}')
    if 'column' in exclude:
        require_columns(operation, df, 'exclude.column', [exclude['column']])
    elif x is None or not isinstance(exclude['x'], list):
        fail(operation, '`exclude.x` must be a list of x values, and needs the `x` option')
    return exclude


def _validate_details(operation: str, df: pd.DataFrame, details: Optional[List[str]]) -> Tuple[str, ...]:
    if details is None:
        return ()
    if not isinstance(details, list) or not all(isinstance(column, str) for column in details):
        fail(operation, f'`details` must be a list of column names; got {details!r}')
    require_columns(operation, df, 'details', details)
    return tuple(dict.fromkeys(details))


def validate_shared(operation: str, df: pd.DataFrame, *, x: Optional[str], groupby: Optional[List[str]],
                    baseline: Optional[dict], exclude: Optional[dict], details: Optional[List[str]] = None,
                    phase: Optional[str] = None, stages: bool = False) -> Shared:
    '''Validated shared options; fails with a clear message on anything the chart cannot use.'''
    groupby = list(groupby or [])
    require_columns(operation, df, 'x', [x] if x is not None else [])
    require_columns(operation, df, 'groupby', groupby)
    if phase is not None and not isinstance(phase, str):
        fail(operation, f'`phase` must be a column name; got {phase!r}')
    require_columns(operation, df, 'phase', [phase] if phase is not None else [])
    if not isinstance(stages, bool):
        fail(operation, f'`stages` must be true or false; got {stages!r}')
    if stages and phase is None:
        fail(operation, '`stages` needs the `phase` column: the limits are calculated for each phase')
    shared = Shared(operation=operation, x=x, groupby=groupby, baseline=_validate_baseline(operation, df, baseline, x),
                    exclude=_validate_exclude(operation, df, exclude, x),
                    details=_validate_details(operation, df, details), phase=phase, stages=stages)
    keys = [*groupby, *([x] if x is not None else [])]
    if len(set(keys)) < len(keys):
        fail(operation, f'`x` and `groupby` columns must be distinct; got x={x!r}, groupby={groupby!r}')
    clashing = [column for column in shared.passed_through if column.startswith(PREFIX)]
    if clashing:
        fail(operation, f'`x`, `groupby`, `phase` and `details` columns must not start with {PREFIX!r}; got {clashing!r}')
    return shared


def _as_x_dtype(shared: Shared, column: pd.Series, values: List[Any]) -> List[Any]:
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
        fail(shared.operation, f'x values {values!r} cannot be compared with the x column ({column.dtype}): {exc}')
    return values


def _flags(column: pd.Series) -> np.ndarray:
    '''Boolean flags from a boolean (or 0/1) query column; missing counts as False.'''
    return column.astype(object).where(column.notna(), False).astype(bool).to_numpy()


def _excluded(part: pd.DataFrame, shared: Shared) -> np.ndarray:
    '''Points the `exclude` option leaves out of the limit calculation (all False without it).'''
    if shared.exclude is None:
        return np.zeros(len(part), dtype=bool)
    if 'column' in shared.exclude:
        return _flags(part[shared.exclude['column']])
    return part[shared.x].isin(_as_x_dtype(shared, part[shared.x], shared.exclude['x'])).to_numpy()


def _limits_mask(part: pd.DataFrame, shared: Shared, excluded: np.ndarray) -> np.ndarray:
    '''Which of the series' points the limits are computed from: the baseline, minus excluded points.'''
    n, mode = len(part), shared.baseline['mode']
    if mode == 'first_n':
        mask = np.arange(n) < shared.baseline['n']
    elif mode == 'x_range':
        x = part[shared.x]
        start, end = _as_x_dtype(shared, x, [shared.baseline.get('start'), shared.baseline.get('end')])
        mask = np.ones(n, dtype=bool)
        if start is not None and not pd.isna(start):
            mask &= (x >= start).to_numpy()
        if end is not None and not pd.isna(end):
            mask &= (x <= end).to_numpy()
    elif mode == 'column':
        mask = _flags(part[shared.baseline['column']])
    else:
        mask = np.ones(n, dtype=bool)
    return mask & ~excluded


def _stages(part: pd.DataFrame, shared: Shared) -> List[Tuple[Any, slice]]:
    '''The stages of a series with `stages`: runs of rows with the same phase (none without `stages`).'''
    return stage_runs(part[shared.phase].tolist()) if shared.stages else []


def _series_mask(part: pd.DataFrame, shared: Shared, excluded: np.ndarray) -> np.ndarray:
    '''The limits mask of a series; with stages, the baseline applies in each stage (e.g. the first N of each).'''
    runs = _stages(part, shared)
    if not runs:
        return _limits_mask(part, shared, excluded)
    return np.concatenate([_limits_mask(part.iloc[rows], shared, excluded[rows]) for _, rows in runs])


class ChartRun(NamedTuple):
    '''
    A chart of a series: `result` for all rows; `current`, the result of the rows (positions) of the last stage; `known`,
    for each known value from a column, whether each row's limits use a value of the column.
    '''
    result: Any
    current: Any
    rows: slice
    known: Mapping[str, np.ndarray] = MappingProxyType({})

    def frame(self) -> pd.DataFrame:
        '''spc_core's chart columns of the result, then known_center and known_sigma for the known columns.'''
        frame = self.result.to_frame()
        for name, flags in self.known.items():
            frame[f'known_{name}'] = flags
        return frame


def _with_known(chart: Callable[..., Any], inputs: int, known: Known,
                used: List[Tuple[int, set]]) -> Callable[..., Any]:
    '''
    `chart` called as `chart(*inputs, *known_columns, baseline, **options)`: a known value from a column is the last
    number of the column among the rows given (a series, or one stage of it). A column without a number leaves that
    value to be estimated. `by_stage` slices the known columns for each stage like the chart's own inputs. Each call
    adds to `used` its number of rows and the names of the values it took from columns.
    '''
    def run(*args: Any, **options: Any) -> Any:
        values, columns, baseline = args[:inputs], args[inputs:-1], args[-1]
        given = {name: value for name, value in (('center', known.center), ('sigma', known.sigma))
                 if value is not None}
        for (name, column), column_values in zip(known.columns, columns):
            value = last_number(column_values)
            if value is None:
                continue
            if not np.isfinite(value) or (name == 'sigma' and value <= 0):
                kind = 'finite positive' if name == 'sigma' else 'finite'
                raise ValueError(f'the known {name} from column {column!r} must be a {kind} number; got {value!r}')
            given[name] = value
        used.append((len(baseline), {name for name, _ in known.columns if name in given}))
        return chart(*values, baseline, **given, **options)
    return run


def run_chart(shared: Shared, part: pd.DataFrame, chart: Callable[..., Any], *inputs: pd.Series,
              baseline: np.ndarray, known: Known = Known(), **options: Any) -> ChartRun:
    '''
    `chart(*inputs, baseline, center=..., sigma=..., **options)` for a series; with stages, separately for each stage
    (spc_core `by_stage`): each phase gets its own limits. `known` gives the known values; from columns, those of the
    series, or with stages those of each stage. Capability uses `current`, the last stage.
    '''
    used: List[Tuple[int, set]] = []
    run = _with_known(chart, len(inputs), known, used)
    columns = [numeric(part[column]) for _, column in known.columns]
    if not _stages(part, shared):
        result = current = run(*inputs, *columns, baseline, **options)
        rows = slice(0, len(part))
    else:
        staged = by_stage(run, part[shared.phase].tolist(), *inputs, *columns, baseline=baseline, **options)
        result, current, rows = staged.result, staged.last, staged.stages[-1].positions
    flags = {name: np.concatenate([np.full(count, name in names) for count, names in used])
             for name, _ in known.columns}
    return ChartRun(result, current, rows, flags)


Compute = Callable[[pd.DataFrame, np.ndarray], pd.DataFrame]


def apply_chart(df: pd.DataFrame, shared: Shared, compute: Compute,
                fallback: Optional[Callable[[pd.DataFrame], pd.DataFrame]] = None) -> pd.DataFrame:
    '''
    Sort by x, split into series, and run `compute(part, limits_mask)` on each; it returns spc_core's (unprefixed) chart
    columns, one row per row of `part`. When a series cannot get limits (ValueError) and `fallback` is given, a grouped
    chart shows that series via `fallback(part)` instead of failing as a whole.
    '''
    if shared.x is not None:
        df = df.sort_values(shared.x, kind='stable')
    series = df.groupby(shared.groupby, sort=True, dropna=False) if shared.groupby else [((), df)]
    frames = []
    for _, part in series:
        excluded = _excluded(part, shared)
        try:
            frame = compute(part, _series_mask(part, shared, excluded))
        except ValueError as exc:
            if fallback is None or not shared.groupby:
                fail(shared.operation, str(exc))
            frame = fallback(part)
        frame.insert(frame.columns.get_loc('baseline') + 1, 'excluded', excluded)
        frame = frame.add_prefix(PREFIX)
        for position, column in enumerate(shared.passed_through):
            frame.insert(position, column, part[column].to_numpy())
        frames.append(frame)
    return pd.concat(frames, ignore_index=True)
