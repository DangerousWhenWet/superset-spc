'''spc_xmr post-processing operation: adapts a query result to spc_core.charts.xmr and back.'''
# pylint: disable=missing-function-docstring  # test names are the documentation
import numpy as np
import pandas as pd
import pytest

from spc_core.charts import xmr
from superset_spc import OPERATIONS, spc_xmr

VISCOSITY = [34.05, 34.40, 33.59, 35.96, 34.70, 33.51, 33.79, 34.04, 34.52, 33.75]


def _query_result(shuffle=False):
    df = pd.DataFrame({'batch': range(1, len(VISCOSITY) + 1), 'viscosity': VISCOSITY})
    return df.sample(frac=1, random_state=0) if shuffle else df


def test_registered_under_its_function_name():
    assert [op.__name__ for op in OPERATIONS] == ['spc_xmr']


def test_output_matches_spc_core_with_x_column_first():
    out = spc_xmr(_query_result(), value='viscosity', x='batch')
    expected = xmr(VISCOSITY).to_frame()
    assert list(out.columns) == ['batch', *expected.columns]
    assert out['batch'].tolist() == list(range(1, 11))
    pd.testing.assert_frame_equal(out.drop(columns='batch'), expected)


def test_rows_are_ordered_by_x():
    out = spc_xmr(_query_result(shuffle=True), value='viscosity', x='batch')
    assert out['batch'].tolist() == list(range(1, 11))
    assert out['x'].tolist() == VISCOSITY


def test_without_x_keeps_query_order():
    out = spc_xmr(_query_result(), value='viscosity')
    assert out['x'].tolist() == VISCOSITY and 'batch' not in out.columns


def test_baseline_points_and_rule_selection():
    out = spc_xmr(_query_result(), value='viscosity', x='batch', baseline_points=5, x_rules=[1], mr_rules=[])
    assert out['baseline'].tolist() == [True] * 5 + [False] * 5
    assert out['x_cl'].iloc[0] == pytest.approx(np.mean(VISCOSITY[:5]))
    assert [c for c in out.columns if '_rule_' in c] == ['x_rule_1']


def test_non_numeric_values_become_missing():
    df = _query_result()
    df['viscosity'] = df['viscosity'].astype(object)
    df.loc[3, 'viscosity'] = None
    out = spc_xmr(df, value='viscosity', x='batch')
    assert np.isnan(out['x'].iloc[3])


@pytest.mark.parametrize('options, message', [
    ({'value': 'nope'}, '`value` must name a column'),
    ({'value': 'viscosity', 'x': 'nope'}, '`x` must name a column'),
    ({'value': 'viscosity', 'baseline_points': 1}, '`baseline_points`'),
    ({'value': 'viscosity', 'baseline_points': 11}, '`baseline_points`'),
    ({'value': 'viscosity', 'baseline_points': '5'}, '`baseline_points`'),
    ({'value': 'viscosity', 'x_rules': [5]}, '`x_rules`'),
])
def test_bad_options_raise_clear_errors(options, message):
    with pytest.raises(ValueError, match=message):
        spc_xmr(_query_result(), **options)


def test_x_column_clashing_with_output_names_is_rejected():
    df = _query_result().rename(columns={'batch': 'baseline'})
    with pytest.raises(ValueError, match='clashes'):
        spc_xmr(df, value='viscosity', x='baseline')
