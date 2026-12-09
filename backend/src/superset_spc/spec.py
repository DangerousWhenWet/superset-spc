'''
Specification limits and target of a variables chart, and the capability of the process against them.

The `spec` option of the chart operations:
    {"lsl": 73.95, "usl": 74.05, "target": 74.0,
     "lsl_column": "<column>", "usl_column": "<column>", "target_column": "<column>"}
Every key is optional. A typed value applies to every row; a column gives each row its own value (the spec of its
time), and the typed value fills the rows where the column is empty. The output gets the columns lsl, usl and target
(those that are set), and on the variables charts cp, cpk, pp, ppk and capability_signals: the capability with the spec
limits of the latest row, the same in each row of a series.
'''
from typing import Callable, Dict, Optional

import numpy as np
import pandas as pd

from spc_core.capability import Capability
from superset_spc.common import fail, numeric, require_columns

SPEC_VALUES = ('lsl', 'usl', 'target')
SPEC_KEYS = (*SPEC_VALUES, *(f'{name}_column' for name in SPEC_VALUES))
CAPABILITY_COLUMNS = ('cp', 'cpk', 'pp', 'ppk', 'capability_signals')


def _typed(operation: str, name: str, value) -> Optional[float]:
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not np.isfinite(value):
        fail(operation, f'`spec.{name}` must be a finite number; got {value!r}')
    return float(value)


def validate_spec(operation: str, df: pd.DataFrame, spec: Optional[dict]) -> Optional[dict]:
    '''The validated `spec` option, or None when it sets nothing.'''
    if spec is None:
        return None
    if not isinstance(spec, dict) or not set(spec) <= set(SPEC_KEYS):
        fail(operation, f'`spec` must be an object with keys from {list(SPEC_KEYS)}; got {spec!r}')
    valid = {name: _typed(operation, name, spec.get(name)) for name in SPEC_VALUES}
    for name in SPEC_VALUES:
        column = spec.get(f'{name}_column')
        if column is not None:
            if not isinstance(column, str):
                fail(operation, f'`spec.{name}_column` must be a column name; got {column!r}')
            require_columns(operation, df, f'spec.{name}_column', [column])
        valid[f'{name}_column'] = column
    if valid['lsl'] is not None and valid['usl'] is not None and valid['lsl'] >= valid['usl']:
        fail(operation, f'`spec.lsl` must be less than `spec.usl`; got {valid["lsl"]} and {valid["usl"]}')
    return valid if any(value is not None for value in valid.values()) else None


def spec_frame(part: pd.DataFrame, spec: dict) -> pd.DataFrame:
    '''The spec values of each row of the series (positionally indexed), for the names that are set.'''
    frame = pd.DataFrame(index=pd.RangeIndex(len(part)))
    for name in SPEC_VALUES:
        column, typed = spec[f'{name}_column'], spec[name]
        if column is not None:
            values = numeric(part[column])
            frame[name] = values if typed is None else values.fillna(typed)
        elif typed is not None:
            frame[name] = typed
    return frame


def capability_values(result: Capability) -> Dict[str, float]:
    '''The capability columns of the output; NaN for an index that has no value.'''
    def value(index: Optional[float]) -> float:
        return np.nan if index is None else index
    return {'cp': value(result.cp), 'cpk': value(result.cpk), 'pp': value(result.pp), 'ppk': value(result.ppk),
            'capability_signals': result.baseline_signals}


#: Gives the capability columns for the spec limits (lsl, usl); raises ValueError when there is no capability.
CapabilityOf = Callable[[Optional[float], Optional[float]], Dict[str, float]]


def add_spec(frame: pd.DataFrame, part: pd.DataFrame, spec: Optional[dict],
             capability_of: Optional[CapabilityOf] = None) -> pd.DataFrame:
    '''
    The chart columns of a series plus its spec columns, and with `capability_of` the capability columns, from the spec
    limits of the last row. They are NaN when that row has no spec limit, or when the capability cannot be calculated
    (e.g. sigma-hat is zero, or the limits are in the wrong order).
    '''
    if spec is None:
        return frame
    limits = spec_frame(part, spec)
    for name in limits.columns:
        frame[name] = limits[name].to_numpy()
    if capability_of is None or not {'lsl', 'usl'} & set(limits.columns):
        return frame
    last = limits.iloc[-1] if len(limits) else pd.Series(dtype=float)
    lsl, usl = (None if pd.isna(last.get(name)) else float(last[name]) for name in ('lsl', 'usl'))
    values = dict.fromkeys(CAPABILITY_COLUMNS, np.nan)
    if lsl is not None or usl is not None:
        try:
            values = capability_of(lsl, usl)
        except ValueError:
            pass
    for name in CAPABILITY_COLUMNS:
        frame[name] = values[name]
    return frame
