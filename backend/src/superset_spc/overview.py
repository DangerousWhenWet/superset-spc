'''
The overview operation: an XmR chart for each series (for example each measurement of a test), summarized as one row
per series, so that many measurements can be reviewed in one table.
'''
from dataclasses import dataclass
from typing import Dict, Iterable, List, Optional, Tuple

import numpy as np
import pandas as pd

from spc_core.charts import xmr
from superset_spc.common import PREFIX, apply_chart, fail, numeric, require_columns, validate_shared
from superset_spc.common import rules as validate_rules

OPERATION = 'spc_overview'


@dataclass(frozen=True)
class _Summary:
    '''What a summary row needs besides the series' chart columns.'''
    x: str
    recent: int
    points: int
    lsl: Optional[str]
    usl: Optional[str]
    x_rules: Tuple[int, ...]
    mr_rules: Tuple[int, ...]
STATUS_ORDER = {'signal': 0, 'in_control': 1, 'no_limits': 2}


def xmr_without_limits(values: pd.Series, x_rules: Iterable[int], mr_rules: Iterable[int]) -> pd.DataFrame:
    '''The XmR chart columns of a series that cannot get limits: the values and moving ranges, no limits, no signals.'''
    nan = np.full(len(values), np.nan)
    frame = pd.DataFrame({'x': values.to_numpy(), 'x_cl': nan, 'x_ucl': nan, 'x_lcl': nan})
    for rule in x_rules:
        frame[f'x_rule_{rule}'] = False
    frame = frame.assign(mr=values.diff().abs().to_numpy(), mr_cl=nan, mr_ucl=nan, mr_lcl=nan)
    for rule in mr_rules:
        frame[f'mr_rule_{rule}'] = False
    return frame.assign(baseline=False, any_signal=False)


def _last_number(column: pd.Series) -> Optional[float]:
    '''The last value of a column that is a number, or None.'''
    values = numeric(column).dropna()
    return float(values.iloc[-1]) if len(values) else None


def _positive_int(option: str, value: object, minimum: int) -> int:
    if not isinstance(value, int) or isinstance(value, bool) or value < minimum:
        fail(OPERATION, f'`{option}` must be an integer of at least {minimum}; got {value!r}')
    return value


def _cpk(center: float, sigma: float, lsl: Optional[float], usl: Optional[float]) -> float:
    '''
    Cpk = min(USL - center, center - LSL) / 3 sigma-hat, with the sides that have a limit; NaN without limits or
    without a spec limit.
    '''
    sides = [*([usl - center] if usl is not None else []), *([center - lsl] if lsl is not None else [])]
    if not sides or not np.isfinite(sigma) or sigma <= 0:
        return np.nan
    return min(sides) / (3 * sigma)


def _rule_labels(window: pd.DataFrame, x_rules: Iterable[int], mr_rules: Iterable[int]) -> str:
    '''The rules that signalled in the window, e.g. "1, 3, mR 1".'''
    labels = [str(rule) for rule in x_rules if window[f'{PREFIX}x_rule_{rule}'].any()]
    labels += [f'mR {rule}' for rule in mr_rules if window[f'{PREFIX}mr_rule_{rule}'].any()]
    return ', '.join(labels)


def _plain_list(values: Iterable) -> list:
    '''Plain Python values for a JSON list: NaN becomes None.'''
    return [None if isinstance(value, float) and np.isnan(value) else value for value in values]


# the options of an operation are its keyword arguments
def spc_overview(  # pylint: disable=too-many-arguments,too-many-locals
        df: pd.DataFrame, *, series: str, value: str, x: str, baseline: Optional[dict] = None,
                 exclude: Optional[dict] = None, center_column: Optional[str] = None,
                 sigma_column: Optional[str] = None, lsl: Optional[str] = None, usl: Optional[str] = None,
                 recent: int = 25, points: int = 50, x_rules: Iterable[int] = (1, 2, 3, 4),
                 mr_rules: Iterable[int] = (1,)) -> pd.DataFrame:
    '''
    An XmR chart for each value of the `series` column, as one row per series: the status, the signals among the latest
    points, the latest value, the limits, the capability and the latest points for a small chart.

    Options:
        series: column naming the series, e.g. `measurement` in a table with one row per measured value.
        value, x: the individual values and their order (e.g. a timestamp).
        baseline, exclude: which points of each series set its limits, as for spc_xmr.
        center_column, sigma_column: columns with known values for each series (e.g. from a table of locked limits);
           the series' last value of the column is used. Empty for a series: its limits are computed.
        lsl, usl: columns with the specification limits of each row; the series' last values give the capability.
        recent: the number of latest points that the status and the signal count look at (default 25).
        points: the number of latest points returned for the small chart (default 50).
        x_rules / mr_rules: WECO rules to evaluate on the individuals and moving ranges.

    Columns: the series column, then spc_status ("signal", "in_control" or "no_limits"), spc_signals (points with a
    signal among the latest `recent`), spc_rules (the rules that signalled there, e.g. "1, mR 1"), spc_note (why a
    series has no limits), spc_points, spc_last_x, spc_latest, spc_center, spc_lcl, spc_ucl, spc_sigma; with `lsl`
    or `usl`, spc_lsl, spc_usl and spc_cpk; then spc_trend (the latest `points` values), spc_trend_signal (their
    signal flags), spc_trend_baseline (whether each set the limits). Rows with signals come first, most signals first.
    '''
    require_columns(OPERATION, df, 'series', [series])
    require_columns(OPERATION, df, 'value', [value])
    for option, column in (('center_column', center_column), ('sigma_column', sigma_column), ('lsl', lsl),
                           ('usl', usl)):
        if column is not None:
            require_columns(OPERATION, df, option, [column])
    recent = _positive_int('recent', recent, 1)
    points = _positive_int('points', points, 2)
    extra = [column for column in (lsl, usl, center_column, sigma_column) if column is not None]
    shared = validate_shared(OPERATION, df, x=x, groupby=[series], baseline=baseline, exclude=exclude,
                             details=list(dict.fromkeys(column for column in extra if column not in (series, x))))
    x_rules = validate_rules(OPERATION, 'x_rules', x_rules)
    mr_rules = validate_rules(OPERATION, 'mr_rules', mr_rules)
    notes: Dict[object, str] = {}

    def compute(part: pd.DataFrame, mask: np.ndarray) -> pd.DataFrame:
        values = numeric(part[value])
        center = _last_number(part[center_column]) if center_column is not None else None
        sigma = _last_number(part[sigma_column]) if sigma_column is not None else None
        try:
            return xmr(values, baseline=mask, center=center, sigma=sigma, x_rules=x_rules,
                       mr_rules=mr_rules).to_frame()
        except ValueError as exc:
            notes[part[series].iloc[0]] = str(exc)
            return xmr_without_limits(values, x_rules, mr_rules)

    charts = apply_chart(df, shared, compute)
    options = _Summary(x=x, recent=recent, points=points, lsl=lsl, usl=usl, x_rules=x_rules, mr_rules=mr_rules)
    rows = [_summary(part, notes.get(name, ''), options, name)
            for name, part in charts.groupby(series, sort=False, dropna=False)]
    columns = [series, *(_SUMMARY_COLUMNS if lsl is None and usl is None else _SUMMARY_COLUMNS_WITH_SPEC)]
    summary = pd.DataFrame(rows, columns=columns)
    order = sorted(range(len(summary)), key=lambda i: (STATUS_ORDER[summary['spc_status'][i]],
                                                       -summary['spc_signals'][i], str(summary[series][i])))
    return summary.iloc[order].reset_index(drop=True)


_SUMMARY_COLUMNS = ['spc_status', 'spc_signals', 'spc_rules', 'spc_note', 'spc_points', 'spc_last_x', 'spc_latest',
                    'spc_center', 'spc_lcl', 'spc_ucl', 'spc_sigma', 'spc_trend', 'spc_trend_signal',
                    'spc_trend_baseline']
_SUMMARY_COLUMNS_WITH_SPEC = [*_SUMMARY_COLUMNS[:11], 'spc_lsl', 'spc_usl', 'spc_cpk', *_SUMMARY_COLUMNS[11:]]


def _spec(part: pd.DataFrame, lsl: Optional[str], usl: Optional[str], center: float, sigma: float) -> list:
    '''The series' last spec limits (NaN when it has none) and its Cpk.'''
    spec_lsl = _last_number(part[lsl]) if lsl is not None else None
    spec_usl = _last_number(part[usl]) if usl is not None else None
    return [np.nan if spec_lsl is None else spec_lsl, np.nan if spec_usl is None else spec_usl,
            _cpk(center, sigma, spec_lsl, spec_usl)]


def _status(part: pd.DataFrame, note: str, window: pd.DataFrame, rule_labels: str) -> list:
    '''Status, signal count, rules and note of a series.'''
    has_limits = bool(part[f'{PREFIX}x_cl'].notna().any())
    signals = int(window[f'{PREFIX}any_signal'].sum())
    status = 'no_limits' if not has_limits else 'signal' if signals else 'in_control'
    return [status, signals, rule_labels, note or ('' if has_limits else 'no limits')]


def _trend(part: pd.DataFrame, points: int) -> list:
    '''The latest points for the small chart: values, signal flags and baseline flags.'''
    trend = part.tail(points)
    return [_plain_list(trend[f'{PREFIX}x'].astype(float)), trend[f'{PREFIX}any_signal'].astype(bool).tolist(),
            trend[f'{PREFIX}baseline'].astype(bool).tolist()]


def _summary(part: pd.DataFrame, note: str, options: _Summary, name: object) -> list:
    '''One overview row from the XmR chart columns of a series; `note` says why it has no limits.'''
    last = part.iloc[-1]
    window = part.tail(options.recent)
    center, ucl, lcl = (float(last[f'{PREFIX}x_{key}']) for key in ('cl', 'ucl', 'lcl'))
    sigma = (ucl - center) / 3
    row = [name, *_status(part, note, window, _rule_labels(window, options.x_rules, options.mr_rules)), len(part),
           last[options.x], float(last[f'{PREFIX}x']), center, lcl, ucl, sigma]
    if options.lsl is not None or options.usl is not None:
        row += _spec(part, options.lsl, options.usl, center, sigma)
    return row + _trend(part, options.points)


__all__: List[str] = ['spc_overview', 'xmr_without_limits']
