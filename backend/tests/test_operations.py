'''spc_xmr post-processing operation: adapts a query result to spc_core.charts.xmr and back.'''
# pylint: disable=missing-function-docstring  # test names are the documentation
import numpy as np
import pandas as pd
import pytest

from spc_core.charts import xmr
from superset_spc import OPERATIONS, spc_xmr

VISCOSITY = [34.05, 34.40, 33.59, 35.96, 34.70, 33.51, 33.79, 34.04, 34.52, 33.75]
OTHER_LINE = [12.1, 11.8, 12.4, 12.0, 11.7, 12.3]


def _query_result(shuffle=False):
    df = pd.DataFrame({'batch': range(1, len(VISCOSITY) + 1), 'viscosity': VISCOSITY})
    return df.sample(frac=1, random_state=0) if shuffle else df


def _two_lines():
    '''Rows of two production lines, interleaved as a query might return them.'''
    a = pd.DataFrame({'line': 'A', 'batch': range(1, 11), 'viscosity': VISCOSITY})
    b = pd.DataFrame({'line': 'B', 'batch': range(1, 7), 'viscosity': OTHER_LINE})
    return pd.concat([a, b]).sample(frac=1, random_state=1)


def _expected(values):
    return xmr(values).to_frame().add_prefix('spc_').reset_index(drop=True)


def test_registered_under_its_function_name():
    assert [op.__name__ for op in OPERATIONS] == ['spc_xmr']


def test_output_matches_spc_core_prefixed_with_x_column_first():
    out = spc_xmr(_query_result(), value='viscosity', x='batch')
    expected = _expected(VISCOSITY)
    assert list(out.columns) == ['batch', *expected.columns]
    assert list(expected.columns[:2]) == ['spc_x', 'spc_x_cl'] and expected.columns[-1] == 'spc_any_signal'
    assert out['batch'].tolist() == list(range(1, 11))
    pd.testing.assert_frame_equal(out.drop(columns='batch'), expected)


def test_rows_are_ordered_by_x():
    out = spc_xmr(_query_result(shuffle=True), value='viscosity', x='batch')
    assert out['batch'].tolist() == list(range(1, 11))
    assert out['spc_x'].tolist() == VISCOSITY


def test_without_x_keeps_query_order():
    out = spc_xmr(_query_result(), value='viscosity')
    assert out['spc_x'].tolist() == VISCOSITY and 'batch' not in out.columns


def test_baseline_points_and_rule_selection():
    out = spc_xmr(_query_result(), value='viscosity', x='batch', baseline_points=5, x_rules=[1], mr_rules=[])
    assert out['spc_baseline'].tolist() == [True] * 5 + [False] * 5
    assert out['spc_x_cl'].iloc[0] == pytest.approx(np.mean(VISCOSITY[:5]))
    assert [c for c in out.columns if '_rule_' in c] == ['spc_x_rule_1']


def test_baseline_points_beyond_series_length_uses_all_points():
    out = spc_xmr(_query_result(), value='viscosity', baseline_points=50)
    assert out['spc_baseline'].all()


def test_groupby_computes_each_series_independently():
    out = spc_xmr(_two_lines(), value='viscosity', x='batch', groupby=['line'])
    assert list(out.columns[:2]) == ['line', 'batch']
    assert out['line'].tolist() == ['A'] * 10 + ['B'] * 6
    for line, values in (('A', VISCOSITY), ('B', OTHER_LINE)):
        part = out[out['line'] == line].drop(columns=['line', 'batch']).reset_index(drop=True)
        pd.testing.assert_frame_equal(part, _expected(values))
    assert out[out['line'] == 'B']['batch'].tolist() == list(range(1, 7))


def test_groupby_series_too_short_for_limits_is_drawn_without_limits():
    df = pd.concat([_query_result().assign(line='A'), pd.DataFrame({'line': ['B'], 'batch': [1], 'viscosity': [5.0]})])
    out = spc_xmr(df, value='viscosity', x='batch', groupby=['line'])
    short = out[out['line'] == 'B']
    assert short['spc_x'].tolist() == [5.0]
    assert short[['spc_x_cl', 'spc_x_ucl', 'spc_mr_ucl']].isna().all().all()
    assert not short['spc_any_signal'].any()
    assert list(out.columns) == list(spc_xmr(_query_result().assign(line='A'), value='viscosity', x='batch',
                                             groupby=['line']).columns)


def test_ungrouped_series_too_short_is_an_error():
    with pytest.raises(ValueError, match='consecutive'):
        spc_xmr(_query_result().head(1), value='viscosity')


def test_non_numeric_values_become_missing():
    df = _query_result()
    df['viscosity'] = df['viscosity'].astype(object)
    df.loc[3, 'viscosity'] = None
    out = spc_xmr(df, value='viscosity', x='batch')
    assert np.isnan(out['spc_x'].iloc[3])


@pytest.mark.parametrize('options, message', [
    ({'value': 'nope'}, '`value` must name columns'),
    ({'value': 'viscosity', 'x': 'nope'}, '`x` must name columns'),
    ({'value': 'viscosity', 'groupby': ['nope']}, '`groupby` must name columns'),
    ({'value': 'viscosity', 'baseline_points': 1}, '`baseline_points`'),
    ({'value': 'viscosity', 'baseline_points': '5'}, '`baseline_points`'),
    ({'value': 'viscosity', 'x_rules': [5]}, '`x_rules`'),
    ({'value': 'viscosity', 'x': 'batch', 'groupby': ['batch']}, 'distinct'),
])
def test_bad_options_raise_clear_errors(options, message):
    with pytest.raises(ValueError, match=message):
        spc_xmr(_query_result(), **options)


def test_passed_through_column_clashing_with_output_prefix_is_rejected():
    df = _query_result().rename(columns={'batch': 'spc_batch'})
    with pytest.raises(ValueError, match='must not start with'):
        spc_xmr(df, value='viscosity', x='spc_batch')
