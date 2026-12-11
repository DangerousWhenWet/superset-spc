'''Known values from columns (center_column, sigma_column) on spc_xmr, spc_xbar_r and spc_xbar_s.'''
# pylint: disable=missing-function-docstring  # test names are the documentation
import numpy as np
import pandas as pd
import pytest

from superset_spc import spc_xbar_r, spc_xbar_s, spc_xmr

VALUES = [34.05, 34.40, 33.59, 35.96, 34.70, 33.51, 33.79, 34.04, 34.52, 33.75]


def _locked(center=34.0, sigma=0.5, **columns) -> pd.DataFrame:
    '''One measurement with its locked limits repeated on each row, as a join with a table of locked limits gives.'''
    return pd.DataFrame({'batch': range(1, len(VALUES) + 1), 'value': VALUES, 'locked_center': center,
                         'locked_sigma': sigma, 'reference': False, **columns})


KNOWN_FLAGS = ['spc_known_center', 'spc_known_sigma']


def _x_limits(out: pd.DataFrame, row: int = 0) -> tuple:
    return tuple(out[f'spc_x_{key}'].iloc[row] for key in ('cl', 'ucl', 'lcl'))


def test_columns_give_the_same_chart_as_typed_values():
    columns = spc_xmr(_locked(), value='value', x='batch', center_column='locked_center', sigma_column='locked_sigma')
    typed = spc_xmr(_locked(), value='value', x='batch', center=34.0, sigma=0.5)
    pd.testing.assert_frame_equal(columns.drop(columns=KNOWN_FLAGS), typed)
    assert list(columns.columns[-2:]) == KNOWN_FLAGS and columns[KNOWN_FLAGS].all().all()
    assert _x_limits(columns) == pytest.approx((34.0, 35.5, 32.5))
    assert not columns['spc_baseline'].any()


def test_columns_give_limits_when_the_baseline_has_no_rows_in_the_query():
    # a dashboard filter removed the reference rows: without known values there would be nothing to compute from
    df = _locked()
    with pytest.raises(ValueError):
        spc_xmr(df, value='value', x='batch', baseline={'mode': 'column', 'column': 'reference'})
    out = spc_xmr(df, value='value', x='batch', baseline={'mode': 'column', 'column': 'reference'},
                  center_column='locked_center', sigma_column='locked_sigma')
    assert _x_limits(out, -1) == pytest.approx((34.0, 35.5, 32.5))


def test_the_last_number_of_the_column_is_used():
    df = _locked(center=[33.0] * 9 + [34.0], sigma=[0.5] * 5 + [None] * 5)
    out = spc_xmr(df.sample(frac=1, random_state=2), value='value', x='batch', center_column='locked_center',
                  sigma_column='locked_sigma')
    assert _x_limits(out) == pytest.approx((34.0, 35.5, 32.5))


def test_an_empty_column_computes_that_value_from_the_baseline():
    computed = spc_xmr(_locked(), value='value', x='batch')
    out = spc_xmr(_locked(center=None, sigma=None), value='value', x='batch', center_column='locked_center',
                  sigma_column='locked_sigma')
    pd.testing.assert_frame_equal(out.drop(columns=KNOWN_FLAGS), computed)
    assert out['spc_baseline'].all() and not out[KNOWN_FLAGS].any().any()


def test_only_one_known_value_estimates_the_other():
    computed = spc_xmr(_locked(), value='value', x='batch')
    center_only = spc_xmr(_locked(), value='value', x='batch', center_column='locked_center')
    assert center_only['spc_x_cl'].iloc[0] == 34.0 and 'spc_known_sigma' not in center_only.columns
    assert (center_only['spc_x_ucl'] - center_only['spc_x_cl']).iloc[0] == pytest.approx(
        (computed['spc_x_ucl'] - computed['spc_x_cl']).iloc[0])
    sigma_only = spc_xmr(_locked(), value='value', x='batch', sigma_column='locked_sigma')
    assert sigma_only['spc_x_cl'].iloc[0] == pytest.approx(np.mean(VALUES))
    assert (sigma_only['spc_x_ucl'] - sigma_only['spc_x_cl']).iloc[0] == pytest.approx(1.5)


def test_a_column_and_a_typed_value_combine():
    out = spc_xmr(_locked(), value='value', x='batch', center=35.0, sigma_column='locked_sigma')
    assert _x_limits(out) == pytest.approx((35.0, 36.5, 33.5))


def test_each_groupby_series_gets_its_own_values():
    df = pd.concat([_locked().assign(measurement='viscosity'),
                    _locked(center=10.0, sigma=np.nan).assign(measurement='density', value=np.linspace(9, 11, 10))])
    out = spc_xmr(df.sample(frac=1, random_state=4), value='value', x='batch', groupby=['measurement'],
                  center_column='locked_center', sigma_column='locked_sigma')
    viscosity, density = out[out['measurement'] == 'viscosity'], out[out['measurement'] == 'density']
    assert _x_limits(viscosity) == pytest.approx((34.0, 35.5, 32.5))
    assert density['spc_x_cl'].iloc[0] == 10.0 and density['spc_baseline'].all()  # sigma estimated


def test_each_stage_gets_its_own_values():
    df = _locked(center=[34.0] * 5 + [35.0] * 5, sigma=[0.5] * 5 + [0.25] * 5, revision=['A'] * 5 + ['B'] * 5)
    out = spc_xmr(df, value='value', x='batch', phase='revision', stages=True, center_column='locked_center',
                  sigma_column='locked_sigma')
    assert _x_limits(out, 0) == pytest.approx((34.0, 35.5, 32.5))
    assert _x_limits(out, -1) == pytest.approx((35.0, 35.75, 34.25))


def test_a_stage_without_values_computes_its_own():
    df = _locked(center=[34.0] * 5 + [None] * 5, sigma=[0.5] * 5 + [None] * 5, revision=['A'] * 5 + ['B'] * 5)
    out = spc_xmr(df, value='value', x='batch', phase='revision', stages=True, center_column='locked_center',
                  sigma_column='locked_sigma')
    assert _x_limits(out, 0) == pytest.approx((34.0, 35.5, 32.5))
    assert out['spc_x_cl'].iloc[-1] == pytest.approx(np.mean(VALUES[5:]))
    assert out['spc_baseline'].tolist() == [False] * 5 + [True] * 5
    assert out['spc_known_center'].tolist() == [True] * 5 + [False] * 5


@pytest.mark.parametrize('name', ['center', 'sigma'])
def test_a_typed_value_and_a_column_for_the_same_value_are_rejected(name):
    with pytest.raises(ValueError, match=f'give `{name}` or `{name}_column`, not both'):
        spc_xmr(_locked(), value='value', x='batch', **{name: 1.0, f'{name}_column': f'locked_{name}'})


def test_a_missing_column_is_rejected():
    with pytest.raises(ValueError, match='`sigma_column` must name columns'):
        spc_xmr(_locked(), value='value', x='batch', sigma_column='frozen_sigma')


@pytest.mark.parametrize('sigma', [0.0, -1.0])
def test_a_sigma_from_a_column_must_be_positive(sigma):
    with pytest.raises(ValueError, match="known sigma from column 'locked_sigma' must be a finite positive"):
        spc_xmr(_locked(sigma=sigma), value='value', x='batch', sigma_column='locked_sigma')


def test_a_bad_value_in_one_groupby_series_shows_it_without_limits():
    df = pd.concat([_locked().assign(line='A'), _locked(sigma=0.0).assign(line='B')])
    out = spc_xmr(df, value='value', x='batch', groupby=['line'], sigma_column='locked_sigma')
    assert out.loc[out['line'] == 'A', 'spc_x_cl'].notna().all()
    assert out.loc[out['line'] == 'B', 'spc_x_cl'].isna().all()


RINGS = pd.DataFrame({
    'lot': [1, 2, 3, 4, 5, 6],
    'n': [5, 5, 5, 5, 5, 5],
    'mean': [74.0102, 74.0006, 74.0080, 74.0030, 74.0034, 73.9956],
    'min': [73.992, 73.995, 73.998, 73.988, 74.000, 73.985],
    'max': [74.030, 74.010, 74.015, 74.012, 74.008, 74.008],
    'std': [0.014771, 0.006107, 0.007348, 0.009138, 0.004163, 0.008562],
    'locked_center': 74.0,
    'locked_sigma': 0.01,
})


@pytest.mark.parametrize('operation, stats', [
    (spc_xbar_r, {'n': 'n', 'mean': 'mean', 'min': 'min', 'max': 'max'}),
    (spc_xbar_s, {'n': 'n', 'mean': 'mean', 'std': 'std'}),
])
def test_subgroup_charts_take_known_values_from_columns(operation, stats):
    columns = operation(RINGS, stats=stats, x='lot', center_column='locked_center', sigma_column='locked_sigma')
    typed = operation(RINGS, stats=stats, x='lot', center=74.0, sigma=0.01)
    pd.testing.assert_frame_equal(columns.drop(columns=KNOWN_FLAGS), typed)
    assert columns[KNOWN_FLAGS].all().all()
    assert columns['spc_xbar_ucl'].iloc[0] == pytest.approx(74.0 + 3 * 0.01 / np.sqrt(5))
    with pytest.raises(ValueError, match='not both'):
        operation(RINGS, stats=stats, x='lot', center=74.0, center_column='locked_center')
