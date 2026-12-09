'''spc_overview post-processing operation: one XmR chart per series, summarized as one row per series.'''
# pylint: disable=missing-function-docstring  # test names are the documentation
import numpy as np
import pandas as pd
import pytest

from spc_core.charts import xmr
from superset_spc import spc_overview

VISCOSITY = [34.05, 34.40, 33.59, 35.96, 34.70, 33.51, 33.79, 34.04, 34.52, 33.75]
STEADY = [12.1, 11.8, 12.4, 12.0, 11.7, 12.3, 12.0, 11.9]


def _measurements():
    '''One row per measured value of three measurements, interleaved as a query might return them.'''
    frames = [
        pd.DataFrame({'measurement': 'viscosity', 'at': range(1, 11), 'value': VISCOSITY, 'lsl': 32.0, 'usl': 36.0}),
        pd.DataFrame({'measurement': 'width', 'at': range(1, 9), 'value': STEADY, 'lsl': np.nan, 'usl': 13.0}),
        pd.DataFrame({'measurement': 'single', 'at': [1], 'value': [5.0], 'lsl': np.nan, 'usl': np.nan}),
    ]
    return pd.concat(frames).sample(frac=1, random_state=2)


def _row(out, name):
    return out[out['measurement'] == name].iloc[0]


def test_one_row_per_series_with_the_xmr_limits_of_each():
    out = spc_overview(_measurements(), series='measurement', value='value', x='at')
    assert sorted(out['measurement']) == ['single', 'viscosity', 'width']
    chart = xmr(pd.Series(STEADY)).to_frame()
    width = _row(out, 'width')
    assert width['spc_center'] == pytest.approx(chart['x_cl'].iloc[-1])
    assert width['spc_ucl'] == pytest.approx(chart['x_ucl'].iloc[-1])
    assert width['spc_lcl'] == pytest.approx(chart['x_lcl'].iloc[-1])
    assert width['spc_sigma'] == pytest.approx((chart['x_ucl'].iloc[-1] - chart['x_cl'].iloc[-1]) / 3)
    assert (width['spc_points'], width['spc_last_x'], width['spc_latest']) == (8, 8, 11.9)
    assert width['spc_status'] == 'in_control' and width['spc_signals'] == 0 and width['spc_rules'] == ''


def test_signals_in_the_latest_points_set_the_status_and_order():
    # with the first 3 points as the baseline, the jump at point 4 breaks rule 1 on X and on mR
    out = spc_overview(_measurements(), series='measurement', value='value', x='at',
                       baseline={'mode': 'first_n', 'n': 3})
    assert list(out['measurement']) == ['viscosity', 'width', 'single']
    viscosity = _row(out, 'viscosity')
    assert viscosity['spc_status'] == 'signal'
    assert viscosity['spc_signals'] > 0 and viscosity['spc_rules'].startswith('1')
    # the latest 2 points have no signal
    recent = spc_overview(_measurements(), series='measurement', value='value', x='at',
                          baseline={'mode': 'first_n', 'n': 3}, recent=2)
    assert _row(recent, 'viscosity')['spc_status'] == 'in_control'


def test_a_series_without_limits_is_listed_last_with_the_reason():
    single = _row(spc_overview(_measurements(), series='measurement', value='value', x='at'), 'single')
    assert single['spc_status'] == 'no_limits'
    assert 'moving range' in single['spc_note']
    assert np.isnan(single['spc_center']) and single['spc_latest'] == 5.0


def test_capability_from_the_spec_columns_with_one_or_two_sides():
    out = spc_overview(_measurements(), series='measurement', value='value', x='at', lsl='lsl', usl='usl')
    viscosity, width = _row(out, 'viscosity'), _row(out, 'width')
    assert viscosity['spc_cpk'] == pytest.approx(min(36 - viscosity['spc_center'], viscosity['spc_center'] - 32)
                                                 / (3 * viscosity['spc_sigma']))
    assert width['spc_cpk'] == pytest.approx((13 - width['spc_center']) / (3 * width['spc_sigma']))
    assert np.isnan(width['spc_lsl'])
    assert np.isnan(_row(out, 'single')['spc_cpk'])
    assert 'spc_cpk' not in spc_overview(_measurements(), series='measurement', value='value', x='at').columns


def test_known_values_from_columns_for_each_series():
    df = _measurements()
    df['center'] = np.where(df['measurement'] == 'width', 12.0, np.nan)
    df['sigma'] = np.where(df['measurement'] == 'width', 0.5, np.nan)
    out = spc_overview(df, series='measurement', value='value', x='at', center_column='center', sigma_column='sigma')
    width = _row(out, 'width')
    assert (width['spc_center'], width['spc_ucl'], width['spc_lcl']) == pytest.approx((12.0, 13.5, 10.5))
    # the other series compute their limits
    assert _row(out, 'viscosity')['spc_center'] == pytest.approx(np.mean(VISCOSITY))


def test_trend_has_the_latest_points_with_flags():
    out = spc_overview(_measurements(), series='measurement', value='value', x='at', points=4,
                       baseline={'mode': 'first_n', 'n': 5})
    viscosity = _row(out, 'viscosity')
    assert viscosity['spc_trend'] == VISCOSITY[-4:]
    assert viscosity['spc_trend_baseline'] == [False] * 4
    assert len(viscosity['spc_trend_signal']) == 4


@pytest.mark.parametrize('options, message', [
    ({'series': 'nope'}, '`series` must name columns'),
    ({'recent': 0}, '`recent` must be an integer of at least 1'),
    ({'points': 1}, '`points` must be an integer of at least 2'),
    ({'lsl': 'nope'}, '`lsl` must name columns'),
])
def test_bad_options_are_rejected(options, message):
    with pytest.raises(ValueError, match=message):
        spc_overview(_measurements(), **{'series': 'measurement', 'value': 'value', 'x': 'at', **options})
