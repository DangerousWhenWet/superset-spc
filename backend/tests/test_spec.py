'''The `spec` option: spec limits and target per row, and the capability with the latest row's spec limits.'''
# pylint: disable=missing-function-docstring  # test names are the documentation
import numpy as np
import pandas as pd
import pytest

from spc_core.capability import capability, capability_indices
from spc_core.charts import xbar_r, xbar_s, xmr
from superset_spc import spc_p, spc_xbar_r, spc_xbar_s, spc_xmr

VISCOSITY = [34.05, 34.40, 33.59, 35.96, 34.70, 33.51, 33.79, 34.04, 34.52, 33.75]
GROUPS = [[74.03, 74.00, 74.02], [73.99, 74.01, 74.00, 73.98], [74.01, 74.02], [74.00, 73.99, 74.01],
          [74.02, 74.00, 74.03], [73.98, 74.00, 73.99]]


def _individuals(**columns):
    return pd.DataFrame({'batch': range(1, len(VISCOSITY) + 1), 'viscosity': VISCOSITY, **columns})


def _subgroups():
    return pd.DataFrame({
        'lot': range(1, len(GROUPS) + 1),
        'n': [len(g) for g in GROUPS], 'mean': [np.mean(g) for g in GROUPS], 'min': [min(g) for g in GROUPS],
        'max': [max(g) for g in GROUPS], 'std': [np.std(g, ddof=1) for g in GROUPS],
    })


R_STATS = {'n': 'n', 'mean': 'mean', 'min': 'min', 'max': 'max'}
S_STATS = {'n': 'n', 'mean': 'mean', 'std': 'std'}


def test_without_spec_there_are_no_spec_columns():
    out = spc_xmr(_individuals(), value='viscosity', x='batch', spec={})
    assert not {'spc_lsl', 'spc_usl', 'spc_target', 'spc_cpk'} & set(out.columns)


def test_typed_spec_limits_are_on_each_row_with_the_capability_of_spc_core():
    out = spc_xmr(_individuals(), value='viscosity', x='batch', spec={'lsl': 32.0, 'usl': 37.0, 'target': 34.5})
    assert (out['spc_lsl'] == 32.0).all() and (out['spc_usl'] == 37.0).all() and (out['spc_target'] == 34.5).all()
    expected = capability(xmr(VISCOSITY), 32.0, 37.0)
    assert out['spc_cp'].iloc[0] == pytest.approx(expected.cp) and out['spc_cpk'].iloc[-1] == pytest.approx(expected.cpk)
    assert out['spc_pp'].iloc[0] == pytest.approx(expected.pp) and out['spc_ppk'].iloc[0] == pytest.approx(expected.ppk)
    assert out['spc_capability_signals'].iloc[0] == expected.baseline_signals


def test_spec_columns_give_each_row_its_spec_and_the_capability_uses_the_latest_row():
    usl = [36.0] * 5 + [37.0] * 5  # the spec changed at batch 6
    df = _individuals(usl=usl).sample(frac=1, random_state=3)
    out = spc_xmr(df, value='viscosity', x='batch', spec={'lsl': 32.0, 'usl_column': 'usl'})
    assert list(out['spc_usl']) == usl
    assert out['spc_cpk'].iloc[0] == pytest.approx(capability(xmr(VISCOSITY), 32.0, 37.0).cpk)


def test_a_typed_value_fills_the_rows_where_the_column_is_empty():
    target = [np.nan, 34.0, None, 34.2, 34.2, 34.2, 34.2, 34.2, 34.2, 34.2]
    out = spc_xmr(_individuals(target=target), value='viscosity', x='batch',
                  spec={'target': 33.0, 'target_column': 'target'})
    assert list(out['spc_target'][:4]) == [33.0, 34.0, 33.0, 34.2]
    assert 'spc_cpk' not in out.columns  # a target alone gives no capability


def test_one_spec_limit_gives_only_the_one_sided_indices():
    out = spc_xmr(_individuals(), value='viscosity', x='batch', spec={'usl': 37.0})
    assert 'spc_lsl' not in out.columns and out['spc_cp'].isna().all() and out['spc_pp'].isna().all()
    assert out['spc_cpk'].iloc[0] == pytest.approx(capability(xmr(VISCOSITY), usl=37.0).cpk)


def test_latest_row_without_spec_limits_gives_no_capability():
    lsl = [32.0] * 9 + [np.nan]
    out = spc_xmr(_individuals(lsl=lsl), value='viscosity', x='batch', spec={'lsl_column': 'lsl'})
    assert out['spc_cpk'].isna().all() and out['spc_lsl'].iloc[0] == 32.0


def test_spec_limits_in_the_wrong_order_in_a_column_give_no_capability():
    out = spc_xmr(_individuals(lsl=[40.0] * 10), value='viscosity', x='batch', spec={'lsl_column': 'lsl', 'usl': 37.0})
    assert out['spc_cpk'].isna().all() and (out['spc_lsl'] == 40.0).all()


def test_each_series_gets_its_own_capability():
    a = _individuals(line='A')
    b = _individuals(line='B').assign(viscosity=lambda d: d['viscosity'] + 1)
    out = spc_xmr(pd.concat([a, b]), value='viscosity', x='batch', groupby=['line'], spec={'lsl': 32.0, 'usl': 37.0})
    cpk = out.groupby('line')['spc_cpk'].first()
    assert cpk['A'] == pytest.approx(capability(xmr(VISCOSITY), 32.0, 37.0).cpk)
    assert cpk['B'] == pytest.approx(capability(xmr(np.add(VISCOSITY, 1)), 32.0, 37.0).cpk)


def test_xbar_s_capability_matches_spc_core():
    out = spc_xbar_s(_subgroups(), stats=S_STATS, x='lot', spec={'lsl': 73.95, 'usl': 74.05})
    df = _subgroups()
    expected = capability(xbar_s(df['mean'], df['std'], df['n']), 73.95, 74.05)
    assert out['spc_cpk'].iloc[0] == pytest.approx(expected.cpk) and out['spc_ppk'].iloc[0] == pytest.approx(expected.ppk)
    flat = np.concatenate(GROUPS)
    assert expected.sigma_overall == pytest.approx(flat.std(ddof=1))


def test_xbar_r_gets_pp_only_with_the_optional_std_stat():
    df = _subgroups()
    without = spc_xbar_r(df, stats=R_STATS, x='lot', spec={'lsl': 73.95, 'usl': 74.05})
    expected = capability(xbar_r(df['mean'], df['max'] - df['min'], df['n']), 73.95, 74.05)
    assert without['spc_cpk'].iloc[0] == pytest.approx(expected.cpk) and without['spc_ppk'].isna().all()
    with_std = spc_xbar_r(df, stats={**R_STATS, 'std': 'std'}, x='lot', spec={'lsl': 73.95, 'usl': 74.05})
    flat = np.concatenate(GROUPS)
    assert with_std['spc_ppk'].iloc[0] == pytest.approx(capability_indices(flat.mean(), flat.std(ddof=1), 73.95,
                                                                           74.05).k)


def test_p_chart_draws_spec_limits_without_capability():
    df = pd.DataFrame({'day': [1, 2, 3, 4], 'bad': [3, 4, 2, 5], 'all': [50, 50, 50, 50]})
    out = spc_p(df, nonconforming='bad', inspected='all', x='day', spec={'usl': 0.1})
    assert (out['spc_usl'] == 0.1).all() and 'spc_cpk' not in out.columns


@pytest.mark.parametrize('spec, message', [
    ({'lsl': 5.0, 'usl': 4.0}, 'less than'),
    ({'lsl': 'a'}, 'finite number'),
    ({'usl': float('inf')}, 'finite number'),
    ({'lsl_column': 'missing'}, 'not found'),
    ({'lsl_column': 3}, 'column name'),
    ({'tolerance': 1.0}, 'keys from'),
    ([1, 2], 'keys from'),
])
def test_bad_spec_options_raise_clear_errors(spec, message):
    with pytest.raises(ValueError, match=message):
        spc_xmr(_individuals(), value='viscosity', x='batch', spec=spec)


def test_stats_reject_unknown_optional_keys():
    with pytest.raises(ValueError, match='optionally'):
        spc_xbar_r(_subgroups(), stats={**R_STATS, 'median': 'mean'}, x='lot')


def test_a_series_too_short_for_limits_keeps_its_spec_without_capability():
    df = pd.concat([_individuals(line='A'), pd.DataFrame({'line': 'B', 'batch': [1], 'viscosity': [34.0]})])
    out = spc_xmr(df, value='viscosity', x='batch', groupby=['line'], spec={'usl': 37.0})
    short = out[out['line'] == 'B']
    assert short['spc_usl'].iloc[0] == 37.0 and short['spc_cpk'].isna().all()
    assert out[out['line'] == 'A']['spc_cpk'].notna().all()
