'''spc_xmr post-processing operation: adapts a query result to spc_core.charts.xmr and back.'''
# pylint: disable=missing-function-docstring  # test names are the documentation
import numpy as np
import pandas as pd
import pytest

from spc_core.charts import xmr
from superset_spc import OPERATIONS, spc_p, spc_xbar_r, spc_xbar_s, spc_xmr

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
    frame = xmr(values).to_frame().reset_index(drop=True)
    frame.insert(frame.columns.get_loc('baseline') + 1, 'excluded', False)
    return frame.add_prefix('spc_')


def test_registered_under_its_function_name():
    assert [op.__name__ for op in OPERATIONS] == ['spc_xmr', 'spc_xbar_r', 'spc_xbar_s', 'spc_p', 'spc_overview']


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


def test_baseline_first_n_and_rule_selection():
    out = spc_xmr(_query_result(), value='viscosity', x='batch', baseline={'mode': 'first_n', 'n': 5},
                  x_rules=[1], mr_rules=[])
    assert out['spc_baseline'].tolist() == [True] * 5 + [False] * 5
    assert out['spc_x_cl'].iloc[0] == pytest.approx(np.mean(VISCOSITY[:5]))
    assert [c for c in out.columns if '_rule_' in c] == ['spc_x_rule_1']


def test_baseline_first_n_beyond_series_length_uses_all_points():
    out = spc_xmr(_query_result(), value='viscosity', baseline={'mode': 'first_n', 'n': 50})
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
    ({'value': 'viscosity', 'baseline': {'mode': 'first_n', 'n': 1}}, '`baseline.n`'),
    ({'value': 'viscosity', 'baseline': {'mode': 'first_n', 'n': '5'}}, '`baseline.n`'),
    ({'value': 'viscosity', 'baseline': {'mode': 'first_n', 'n': True}}, '`baseline.n`'),
    ({'value': 'viscosity', 'baseline': {'mode': 'nope'}}, '`baseline` must be an object'),
    ({'value': 'viscosity', 'baseline': 5}, '`baseline` must be an object'),
    ({'value': 'viscosity', 'baseline': {'mode': 'x_range', 'end': 5}}, 'needs the `x` option'),
    ({'value': 'viscosity', 'x': 'batch', 'baseline': {'mode': 'x_range'}}, 'needs a `start`'),
    ({'value': 'viscosity', 'baseline': {'mode': 'column', 'column': 'nope'}}, '`baseline.column`'),
    ({'value': 'viscosity', 'exclude': {'x': [4]}}, '`exclude.x`'),
    ({'value': 'viscosity', 'exclude': {'column': 'nope'}}, '`exclude.column`'),
    ({'value': 'viscosity', 'exclude': {'column': 'a', 'x': [1]}}, '`exclude` must be'),
    ({'value': 'viscosity', 'sigma': -1}, 'sigma must be a finite positive number'),
    ({'value': 'viscosity', 'x_rules': [5]}, '`x_rules`'),
    ({'value': 'viscosity', 'x': 'batch', 'groupby': ['batch']}, 'distinct'),
    ({'value': 'viscosity', 'details': ['nope']}, '`details` must name columns'),
    ({'value': 'viscosity', 'details': 'batch'}, '`details` must be a list'),
    ({'value': 'viscosity', 'details': [3]}, '`details` must be a list'),
])
def test_bad_options_raise_clear_errors(options, message):
    with pytest.raises(ValueError, match=message):
        spc_xmr(_query_result(), **options)


def test_passed_through_column_clashing_with_output_prefix_is_rejected():
    df = _query_result().rename(columns={'batch': 'spc_batch'})
    with pytest.raises(ValueError, match='must not start with'):
        spc_xmr(df, value='viscosity', x='spc_batch')


def _mean_limits(out):
    return out['spc_x_cl'].iloc[0], out['spc_mr_cl'].iloc[0]


def test_baseline_x_range_is_inclusive_and_matches_first_n():
    by_range = spc_xmr(_query_result(), value='viscosity', x='batch', baseline={'mode': 'x_range', 'end': 5})
    by_count = spc_xmr(_query_result(), value='viscosity', x='batch', baseline={'mode': 'first_n', 'n': 5})
    pd.testing.assert_frame_equal(by_range, by_count)
    middle = spc_xmr(_query_result(), value='viscosity', x='batch', baseline={'mode': 'x_range', 'start': 3, 'end': 6})
    assert middle['spc_baseline'].tolist() == [False, False, True, True, True, True, False, False, False, False]


def test_baseline_x_range_with_timestamps_given_as_strings():
    df = _query_result().assign(day=pd.date_range('2026-01-01', periods=len(VISCOSITY), freq='D'))
    out = spc_xmr(df, value='viscosity', x='day', baseline={'mode': 'x_range', 'start': '2026-01-03', 'end': '2026-01-05'})
    assert out['spc_baseline'].tolist() == [False, False, True, True, True] + [False] * 5
    assert out['spc_x_cl'].iloc[0] == pytest.approx(np.mean(VISCOSITY[2:5]))


def test_baseline_from_a_flag_column_with_missing_flags():
    df = _query_result().assign(is_baseline=[True] * 4 + [None] + [True] * 2 + [False] * 3)
    out = spc_xmr(df, value='viscosity', x='batch', baseline={'mode': 'column', 'column': 'is_baseline'})
    assert out['spc_baseline'].tolist() == [True] * 4 + [False] + [True] * 2 + [False] * 3


def test_exclude_by_x_and_by_column_agree_and_leave_points_plotted():
    by_x = spc_xmr(_query_result(), value='viscosity', x='batch', exclude={'x': [4]})
    flagged = _query_result().assign(special=[b == 4 for b in range(1, 11)])
    by_column = spc_xmr(flagged, value='viscosity', x='batch', exclude={'column': 'special'})
    pd.testing.assert_frame_equal(by_x, by_column)
    assert by_x['spc_x'].tolist() == VISCOSITY  # still plotted
    assert by_x['spc_baseline'].tolist() == [True] * 3 + [False] + [True] * 6
    assert by_x['spc_excluded'].tolist() == [b == 4 for b in range(1, 11)]
    others = [v for b, v in enumerate(VISCOSITY, start=1) if b != 4]
    assert by_x['spc_x_cl'].iloc[0] == pytest.approx(np.mean(others))
    # the moving ranges touching batch 4 (3->4 and 4->5) are left out of mR-bar
    kept_ranges = [abs(VISCOSITY[i] - VISCOSITY[i - 1]) for i in range(1, 10) if i not in (3, 4)]
    assert by_x['spc_mr_cl'].iloc[0] == pytest.approx(np.mean(kept_ranges))


def test_exclude_combines_with_baseline():
    out = spc_xmr(_query_result(), value='viscosity', x='batch', baseline={'mode': 'first_n', 'n': 6},
                  exclude={'x': [4]})
    assert out['spc_baseline'].tolist() == [True, True, True, False, True, True] + [False] * 4
    assert out['spc_excluded'].tolist() == [False, False, False, True] + [False] * 6  # excluded, not out of baseline


def test_known_values_pass_through_to_spc_core():
    out = spc_xmr(_query_result(), value='viscosity', x='batch', center=34.0, sigma=0.5)
    assert (out['spc_x_cl'].iloc[0], out['spc_x_ucl'].iloc[0], out['spc_x_lcl'].iloc[0]) == pytest.approx((34, 35.5, 32.5))
    assert not out['spc_baseline'].any()
    partly = spc_xmr(_query_result(), value='viscosity', x='batch', center=34.0)
    assert partly['spc_x_cl'].iloc[0] == 34.0 and partly['spc_baseline'].all()


def test_known_values_give_short_groupby_series_limits_too():
    df = pd.concat([_query_result().assign(line='A'), pd.DataFrame({'line': ['B'], 'batch': [1], 'viscosity': [35.0]})])
    out = spc_xmr(df, value='viscosity', x='batch', groupby=['line'], center=34.0, sigma=0.5)
    short = out[out['line'] == 'B']
    assert short['spc_x_ucl'].tolist() == [pytest.approx(35.5)]


def test_x_values_given_as_text_are_converted_for_numeric_x():
    as_text = spc_xmr(_query_result(), value='viscosity', x='batch',
                      baseline={'mode': 'x_range', 'start': '3', 'end': '6'}, exclude={'x': ['4']})
    as_numbers = spc_xmr(_query_result(), value='viscosity', x='batch',
                         baseline={'mode': 'x_range', 'start': 3, 'end': 6}, exclude={'x': [4]})
    pd.testing.assert_frame_equal(as_text, as_numbers)
    assert as_text['spc_baseline'].tolist() == [False, False, True, False, True, True, False, False, False, False]


@pytest.mark.parametrize('baseline', [{'mode': 'x_range', 'end': 'March'}, {'mode': 'x_range', 'end': 'soon'}])
def test_x_values_that_do_not_fit_the_x_column_are_rejected(baseline):
    df = _query_result().assign(day=pd.date_range('2026-01-01', periods=len(VISCOSITY), freq='D'))
    with pytest.raises(ValueError, match='cannot be compared with the x column'):
        spc_xmr(df, value='viscosity', x='day' if baseline['end'] == 'soon' else 'batch', baseline=baseline)


def _with_serials():
    return _query_result(shuffle=True).assign(serial=lambda df: [f'SN-{b:03d}' for b in df['batch']],
                                              operator=lambda df: ['A' if b % 2 else 'B' for b in df['batch']])


def test_details_are_copied_after_x_in_the_rows_order():
    out = spc_xmr(_with_serials(), value='viscosity', x='batch', details=['serial', 'operator'])
    assert list(out.columns[:3]) == ['batch', 'serial', 'operator']
    assert out['serial'].tolist() == [f'SN-{b:03d}' for b in range(1, 11)]
    assert out['operator'].tolist() == ['A', 'B'] * 5
    pd.testing.assert_frame_equal(out.drop(columns=['batch', 'serial', 'operator']), _expected(VISCOSITY))


def test_details_skip_columns_already_passed_through_and_repeats():
    out = spc_xmr(_with_serials(), value='viscosity', x='batch', details=['batch', 'serial', 'serial', 'viscosity'])
    assert list(out.columns[:3]) == ['batch', 'serial', 'viscosity']
    assert out['viscosity'].tolist() == out['spc_x'].tolist()


def test_no_details_and_empty_details_give_the_same_result():
    pd.testing.assert_frame_equal(spc_xmr(_with_serials(), value='viscosity', x='batch', details=[]),
                                  spc_xmr(_with_serials(), value='viscosity', x='batch'))


def test_details_with_groupby_stay_with_their_rows():
    df = _two_lines().assign(serial=lambda d: d['line'] + d['batch'].astype(str))
    out = spc_xmr(df, value='viscosity', x='batch', groupby=['line'], details=['serial'])
    assert list(out.columns[:3]) == ['line', 'batch', 'serial']
    assert (out['serial'] == out['line'] + out['batch'].astype(str)).all()


def test_details_must_not_use_the_result_prefix():
    with pytest.raises(ValueError, match='must not start with'):
        spc_xmr(_query_result().assign(spc_note='x'), value='viscosity', details=['spc_note'])


def test_phase_column_is_copied_after_x():
    df = _query_result().assign(revision=['A'] * 6 + ['B'] * 4, operator='Jo')
    out = spc_xmr(df, value='viscosity', x='batch', phase='revision', details=['operator', 'revision'])
    assert list(out.columns[:4]) == ['batch', 'revision', 'operator', 'spc_x']
    assert list(out['revision']) == ['A'] * 6 + ['B'] * 4


def test_phase_column_must_exist_and_be_a_name():
    with pytest.raises(ValueError, match='phase'):
        spc_xmr(_query_result(), value='viscosity', x='batch', phase='revision')
    with pytest.raises(ValueError, match='column name'):
        spc_xmr(_query_result(), value='viscosity', x='batch', phase=['revision'])


def _shifted(n_a: int = 25, n_b: int = 20) -> pd.DataFrame:
    rng = np.random.default_rng(3)
    values = np.concatenate([rng.normal(10, 1, n_a), rng.normal(15, 1, n_b)])
    return pd.DataFrame({'unit': range(n_a + n_b), 'value': values,
                         'revision': ['A'] * n_a + ['B'] * n_b})


def test_stages_give_each_phase_the_limits_of_its_own_chart():
    df = _shifted()
    out = spc_xmr(df, value='value', x='unit', phase='revision', stages=True)
    for rows in (slice(0, 25), slice(25, 45)):
        expected = spc_xmr(df.iloc[rows], value='value', x='unit')
        actual = out.iloc[rows].reset_index(drop=True)
        pd.testing.assert_frame_equal(actual.drop(columns='revision'), expected, check_dtype=False)
    assert np.isnan(out['spc_mr'].iloc[25])


def test_stages_apply_first_n_in_each_phase():
    out = spc_xmr(_shifted(), value='value', x='unit', phase='revision', stages=True,
                  baseline={'mode': 'first_n', 'n': 10})
    assert list(out['spc_baseline']) == [True] * 10 + [False] * 15 + [True] * 10 + [False] * 10


def test_stages_capability_uses_the_last_phase():
    df = _shifted()
    out = spc_xmr(df, value='value', x='unit', phase='revision', stages=True, spec={'lsl': 11, 'usl': 19})
    last = spc_xmr(df.iloc[25:], value='value', x='unit', spec={'lsl': 11, 'usl': 19})
    assert out['spc_cpk'].iloc[0] == pytest.approx(last['spc_cpk'].iloc[0])


def test_stages_on_the_subgroup_charts():
    df = pd.DataFrame({'lot': range(12), 'n': 5, 'mean': [10, 10.2, 9.9, 10.1, 10, 9.8, 12, 12.1, 11.9, 12.2, 12, 11.8],
                       'min': 9.0, 'max': 11.0, 'std': 0.5, 'tool': ['old'] * 6 + ['new'] * 6,
                       'bad': [1, 2, 1, 0, 1, 2, 5, 6, 4, 5, 6, 5], 'checked': 100})
    xr = spc_xbar_r(df, stats={'n': 'n', 'mean': 'mean', 'min': 'min', 'max': 'max'}, x='lot', phase='tool',
                    stages=True)
    assert xr['spc_xbar_cl'].iloc[0] == pytest.approx(10.0) and xr['spc_xbar_cl'].iloc[-1] == pytest.approx(12.0)
    xs = spc_xbar_s(df, stats={'n': 'n', 'mean': 'mean', 'std': 'std'}, x='lot', phase='tool', stages=True)
    assert xs['spc_xbar_cl'].nunique() == 2
    pc = spc_p(df, nonconforming='bad', inspected='checked', x='lot', phase='tool', stages=True)
    assert pc['spc_p_cl'].iloc[0] == pytest.approx(7 / 600) and pc['spc_p_cl'].iloc[-1] == pytest.approx(31 / 600)


def test_stages_need_the_phase_column():
    with pytest.raises(ValueError, match='needs the `phase`'):
        spc_xmr(_shifted(), value='value', x='unit', stages=True)
    with pytest.raises(ValueError, match='true or false'):
        spc_xmr(_shifted(), value='value', x='unit', phase='revision', stages='yes')
