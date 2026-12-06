'''spc_xbar_r and spc_p: adapt per-subgroup query results (SQL aggregates) to spc_core's X-bar/R and p charts.'''
# pylint: disable=missing-function-docstring  # test names are the documentation
import numpy as np
import pandas as pd
import pytest

from spc_core.charts import p_chart, xbar_r
from superset_spc import spc_p, spc_xbar_r

STATS = {'n': '__n', 'mean': '__mean', 'min': '__min', 'max': '__max'}
# Montgomery's piston rings, first 5 subgroups of 5 (as aggregated by SQL: COUNT, AVG, MIN, MAX)
RINGS = pd.DataFrame({
    'lot': [1, 2, 3, 4, 5, 6],
    '__n': [5, 5, 4, 5, 3, 5],
    '__mean': [74.0102, 74.0006, 74.0080, 74.0030, 74.0034, 73.9956],
    '__min': [73.992, 73.995, 73.998, 73.988, 74.000, 73.985],
    '__max': [74.030, 74.010, 74.015, 74.012, 74.008, 74.008],
})
# Montgomery's orange juice cans, first 6 samples (SUM(defective), COUNT(*)), with varying inspection sizes
JUICE = pd.DataFrame({'sample': [1, 2, 3, 4, 5, 6], 'bad': [12, 15, 8, 10, 4, 7], 'cans': [50, 60, 40, 50, 60, 40]})


def _expected(result, x_column, x_values):
    frame = result.to_frame().reset_index(drop=True)
    frame.insert(frame.columns.get_loc('baseline') + 1, 'excluded', False)
    frame = frame.add_prefix('spc_')
    frame.insert(0, x_column, x_values)
    return frame


def test_xbar_r_matches_spc_core_on_the_aggregates():
    out = spc_xbar_r(RINGS, stats=STATS, x='lot')
    result = xbar_r(RINGS['__mean'], RINGS['__max'] - RINGS['__min'], RINGS['__n'])
    pd.testing.assert_frame_equal(out, _expected(result, 'lot', RINGS['lot'].to_numpy()), check_dtype=False)
    assert 'spc_n' in out.columns and out['spc_xbar_ucl'].nunique() == 3  # limits follow the three subgroup sizes


def test_xbar_r_rows_are_ordered_by_subgroup_and_options_pass_through():
    shuffled = RINGS.sample(frac=1, random_state=3)
    out = spc_xbar_r(shuffled, stats=STATS, x='lot', baseline={'mode': 'first_n', 'n': 4}, exclude={'x': [2]},
                     sigma_method='uwave', r_rules=[])
    assert out['lot'].tolist() == [1, 2, 3, 4, 5, 6]
    assert out['spc_baseline'].tolist() == [True, False, True, True, False, False]
    assert out['spc_excluded'].tolist() == [False, True, False, False, False, False]
    assert [c for c in out.columns if c.startswith('spc_r_rule')] == []
    expected = xbar_r(RINGS['__mean'], RINGS['__max'] - RINGS['__min'], RINGS['__n'],
                      baseline=[True, False, True, True, False, False], sigma_method='uwave')
    assert out['spc_xbar_cl'].iloc[0] == pytest.approx(expected.xbar.center_line)


def test_xbar_r_default_sigma_is_mvlue_and_known_values_apply():
    default = spc_xbar_r(RINGS, stats=STATS, x='lot')
    mvlue = spc_xbar_r(RINGS, stats=STATS, x='lot', sigma_method='mvlue')
    pd.testing.assert_frame_equal(default, mvlue)
    known = spc_xbar_r(RINGS, stats=STATS, x='lot', center=74.0, sigma=0.01)
    assert known['spc_xbar_ucl'].iloc[0] == pytest.approx(74.0 + 3 * 0.01 / np.sqrt(5))
    assert not known['spc_baseline'].any()


def test_xbar_r_leaves_out_subgroups_without_observations():
    empty = pd.DataFrame({'lot': [7], '__n': [0], '__mean': [np.nan], '__min': [np.nan], '__max': [np.nan]})
    out = spc_xbar_r(pd.concat([RINGS, empty]), stats=STATS, x='lot')
    assert out['lot'].tolist() == [1, 2, 3, 4, 5, 6]


def test_p_matches_spc_core_on_the_counts():
    out = spc_p(JUICE, nonconforming='bad', inspected='cans', x='sample')
    result = p_chart(JUICE['bad'], JUICE['cans'])
    pd.testing.assert_frame_equal(out, _expected(result, 'sample', JUICE['sample'].to_numpy()), check_dtype=False)
    assert out['spc_p_cl'].iloc[0] == pytest.approx(JUICE['bad'].sum() / JUICE['cans'].sum())


def test_p_known_proportion_rules_and_empty_subgroups():
    nothing_inspected = pd.DataFrame({'sample': [7], 'bad': [0], 'cans': [0]})
    out = spc_p(pd.concat([JUICE, nothing_inspected]), nonconforming='bad', inspected='cans', x='sample', p=0.2,
                rules=[1])
    assert out['sample'].tolist() == [1, 2, 3, 4, 5, 6]
    assert out['spc_p_cl'].iloc[0] == 0.2
    assert [c for c in out.columns if '_rule_' in c] == ['spc_p_rule_1']


def test_groupby_gives_each_series_its_own_limits():
    two_lines = pd.concat([JUICE.assign(line='A'), JUICE.assign(line='B', bad=JUICE['bad'] * 2)])
    out = spc_p(two_lines, nonconforming='bad', inspected='cans', x='sample', groupby=['line'])
    assert out['line'].tolist() == ['A'] * 6 + ['B'] * 6
    assert out.groupby('line')['spc_p_cl'].first().tolist() == pytest.approx(
        [JUICE['bad'].sum() / 300, 2 * JUICE['bad'].sum() / 300])


@pytest.mark.parametrize('call, message', [
    (lambda: spc_xbar_r(RINGS, stats={'n': '__n'}, x='lot'), '`stats` must name'),
    (lambda: spc_xbar_r(RINGS, stats={**STATS, 'mean': 'nope'}, x='lot'), '`stats` must name columns'),
    (lambda: spc_xbar_r(RINGS, stats=STATS, x='lot', sigma_method='median'), "sigma_method must be 'uwave' or 'mvlue'"),
    (lambda: spc_xbar_r(RINGS, stats=STATS, x='lot', xbar_rules=[7]), '`xbar_rules`'),
    (lambda: spc_p(JUICE, nonconforming='nope', inspected='cans'), '`nonconforming` must name columns'),
    (lambda: spc_p(JUICE.assign(bad=JUICE['cans'] + 1), nonconforming='bad', inspected='cans'), 'between 0 and'),
    (lambda: spc_p(JUICE, nonconforming='bad', inspected='cans', p=1.5), 'strictly between 0 and 1'),
])
def test_bad_options_raise_clear_errors(call, message):
    with pytest.raises(ValueError, match=message):
        call()
