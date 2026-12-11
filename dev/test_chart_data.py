'''
End-to-end: chart data requests through a running dev Superset using the SPC post-processing operations.

Needs the dev environment up and the datasets loaded (dev/load_datasets.py); skipped otherwise.
'''
# pylint: disable=missing-function-docstring,redefined-outer-name  # test names are the documentation; pytest fixtures
import io
import json
import math
import pathlib as pl
import time

import numpy as np
import pandas as pd
import pytest

from load_datasets import measurements_csv
from superset_api import SupersetClient, SupersetError, is_reachable
from superset_spc import spc_overview, spc_p, spc_xbar_r, spc_xbar_s, spc_xmr
from superset_spc.query_context import build

pytestmark = pytest.mark.skipif(not is_reachable(), reason='no dev Superset reachable at SUPERSET_URL')
VISCOSITY_CSV = pl.Path(__file__).parent / 'datasets' / 'viscosity.csv'


@pytest.fixture(scope='module')
def client():
    return SupersetClient()


@pytest.fixture(scope='module')
def dataset_id(client):
    dataset = client.find('dataset', table_name='viscosity')
    if dataset is None:
        pytest.skip('viscosity dataset not registered; run dev/load_datasets.py')
    return dataset['id']


def chart_data(client, dataset_id, operation='spc_xmr', filters=(), columns=('batch', 'viscosity'), **options):
    '''
    Raw-records query of `columns`, post-processed by `operation` with `options`. `metrics` is deliberately
    omitted: an empty metrics list makes Superset GROUP BY every column, silently merging identical readings.
    '''
    payload = {
        'datasource': {'id': dataset_id, 'type': 'table'},
        'force': True,
        'queries': [{
            'columns': list(columns),
            'filters': list(filters),
            'orderby': [['batch', True]],
            'row_limit': 10000,
            'post_processing': [{'operation': operation, 'options': options}],
        }],
        'result_format': 'json',
        'result_type': 'full',
    }
    return client.request('POST', '/api/v1/chart/data', payload)['result'][0]


def _plain(value):
    '''numpy scalar -> plain Python value (what JSON decoding gives the response side).'''
    return value.item() if isinstance(value, np.generic) else value


def _same(a, b):
    if isinstance(b, float) and math.isnan(b):
        return a is None
    if isinstance(b, float):
        return a == pytest.approx(b, rel=1e-12)
    return a == b


@pytest.mark.parametrize('columns, options', [
    (('batch', 'viscosity'), {'value': 'viscosity', 'x': 'batch'}),
    (('trial', 'batch', 'viscosity'), {'value': 'viscosity', 'x': 'batch', 'groupby': ['trial'],
                                       'baseline': {'mode': 'first_n', 'n': 10}}),
    (('trial', 'batch', 'viscosity'), {'value': 'viscosity', 'x': 'batch',
                                       'baseline': {'mode': 'column', 'column': 'trial'}, 'exclude': {'x': [4]}}),
    (('batch', 'viscosity'), {'value': 'viscosity', 'x': 'batch', 'baseline': {'mode': 'x_range', 'end': 20},
                              'center': 34.0}),
    (('batch', 'viscosity'), {'value': 'viscosity', 'x': 'batch', 'center': 34.0, 'sigma': 0.45}),
])
def test_response_matches_spc_xmr_run_locally(client, dataset_id, columns, options):
    result = chart_data(client, dataset_id, columns=columns, **options)
    expected = spc_xmr(pd.read_csv(VISCOSITY_CSV), **options)
    assert result['colnames'] == list(expected.columns)
    assert len(result['data']) == len(expected)
    for row, (_, want) in zip(result['data'], expected.iterrows()):
        mismatches = {k: (row[k], want[k]) for k in expected.columns if not _same(row[k], _plain(want[k]))}
        assert not mismatches, f'batch {want["batch"]}: {mismatches}'


def test_raw_records_query_does_not_group(client, dataset_id):
    result = chart_data(client, dataset_id, value='viscosity', x='batch')
    assert 'GROUP BY' not in result['query'].upper()
    assert result['rowcount'] == 35


def test_qcc_viscosity_example_through_superset(client, dataset_id):
    # qcc vignette, third individuals example: batch 4 removed, limits from the 19 remaining trial batches
    result = chart_data(client, dataset_id, filters=[{'col': 'batch', 'op': '!=', 'val': 4}],
                        value='viscosity', x='batch', baseline={'mode': 'first_n', 'n': 19})
    rows = result['data']
    assert len(rows) == 34
    assert round(rows[0]['spc_x_cl'], 5) == 33.98947
    assert [group for group, row in enumerate(rows, start=1) if row['spc_any_signal']] == list(range(27, 35))


def test_xmr_details_are_returned_with_their_rows(client, dataset_id):
    result = chart_data(client, dataset_id, columns=('batch', 'viscosity', 'trial'), value='viscosity', x='batch',
                        details=['trial'])
    assert result['colnames'][:3] == ['batch', 'trial', 'spc_x']
    trial = pd.read_csv(VISCOSITY_CSV).set_index('batch')['trial']
    assert {row['batch']: row['trial'] for row in result['data']} == trial.to_dict()


def test_bad_option_is_a_clean_400(client, dataset_id):
    with pytest.raises(SupersetError) as excinfo:
        chart_data(client, dataset_id, value='no_such_column')
    assert excinfo.value.status == 400
    assert '`value` must name columns' in excinfo.value.body


def test_unregistered_operation_is_rejected(client, dataset_id):
    with pytest.raises(SupersetError) as excinfo:
        chart_data(client, dataset_id, operation='spc_no_such_chart', value='viscosity')
    assert excinfo.value.status == 400


# ---------------------------------------------------------------------------------------------------------------------
# Subgroup charts: SQL aggregates one row per subgroup, as the chart plugin requests it
# ---------------------------------------------------------------------------------------------------------------------

DATASETS = pl.Path(__file__).parent / 'datasets'
XBAR_R_STATS = {'n': '__spc_n', 'mean': '__spc_mean', 'min': '__spc_min', 'max': '__spc_max'}
XBAR_S_STATS = {'n': '__spc_n', 'mean': '__spc_mean', 'std': '__spc_std'}


def _metric(column, aggregate, label):
    return {'expressionType': 'SIMPLE', 'column': {'column_name': column}, 'aggregate': aggregate, 'label': label}


def _dataset(client, table):
    dataset = client.find('dataset', table_name=table)
    if dataset is None:
        pytest.skip(f'{table} dataset not registered; run dev/load_datasets.py')
    return dataset['id']


def aggregated(client, table, subgroup, metrics, *, operation, options):
    '''One row per subgroup, newest first, post-processed by `operation`.'''
    payload = {
        'datasource': {'id': _dataset(client, table), 'type': 'table'},
        'force': True,
        'queries': [{
            'columns': [subgroup],
            'metrics': metrics,
            'orderby': [[subgroup, False]],
            'row_limit': 1000,
            'post_processing': [{'operation': operation, 'options': options}],
        }],
        'result_format': 'json',
        'result_type': 'full',
    }
    return client.request('POST', '/api/v1/chart/data', payload)['result'][0]


RING_METRICS = [_metric('diameter', 'COUNT', '__spc_n'), _metric('diameter', 'AVG', '__spc_mean'),
                _metric('diameter', 'MIN', '__spc_min'), _metric('diameter', 'MAX', '__spc_max')]


def _local_ring_stats(by):
    rings = pd.read_csv(DATASETS / 'pistonrings.csv', parse_dates=['measured_at'])
    return rings.groupby(by)['diameter'].agg(__spc_n='count', __spc_mean='mean', __spc_min='min',
                                             __spc_max='max').reset_index()


def test_xbar_r_from_sql_aggregates_matches_local(client):
    options = {'stats': XBAR_R_STATS, 'x': 'sample', 'baseline': {'mode': 'first_n', 'n': 25}}
    result = aggregated(client, 'pistonrings', 'sample', RING_METRICS, operation='spc_xbar_r', options=options)
    expected = spc_xbar_r(_local_ring_stats('sample'), **options)
    assert result['colnames'] == list(expected.columns)
    for row, (_, want) in zip(result['data'], expected.iterrows()):
        mismatches = {k: (row[k], want[k]) for k in expected.columns if not _same(row[k], _plain(want[k]))}
        assert not mismatches, f'sample {want["sample"]}: {mismatches}'
    # Montgomery / qcc: the 25 trial samples give a grand mean of 74.00118
    assert round(result['data'][0]['spc_xbar_cl'], 5) == 74.00118


def test_xbar_r_with_time_grain_subgroups(client):
    hour = {'timeGrain': 'PT1H', 'columnType': 'BASE_AXIS', 'sqlExpression': 'measured_at', 'label': 'measured_at',
            'expressionType': 'SQL'}
    options = {'stats': XBAR_R_STATS, 'x': 'measured_at'}
    result = aggregated(client, 'pistonrings', hour, RING_METRICS, operation='spc_xbar_r', options=options)
    by_sample = aggregated(client, 'pistonrings', 'sample', RING_METRICS, operation='spc_xbar_r',
                           options={**options, 'x': 'sample'})
    assert result['rowcount'] == 40  # one subgroup per hour
    assert [r['spc_xbar'] for r in result['data']] == pytest.approx([r['spc_xbar'] for r in by_sample['data']])
    assert result['data'][0]['spc_xbar_ucl'] == pytest.approx(by_sample['data'][0]['spc_xbar_ucl'])


S_METRICS = [_metric('diameter', 'COUNT', '__spc_n'), _metric('diameter', 'AVG', '__spc_mean'),
             _metric('diameter', 'STDDEV_SAMP', '__spc_std')]


def _assert_rows_match(result, expected, x):
    assert result['colnames'] == list(expected.columns)
    assert result['rowcount'] == len(expected)
    for row, (_, want) in zip(result['data'], expected.iterrows()):
        mismatches = {k: (row[k], want[k]) for k in expected.columns
                      if not (_same(row[k], _plain(want[k])) or row[k] == pytest.approx(_plain(want[k]), rel=1e-9))}
        assert not mismatches, f'{x} {want[x]}: {mismatches}'


def test_xbar_s_from_sql_aggregates_matches_local_and_qcc(client):
    options = {'stats': XBAR_S_STATS, 'x': 'sample', 'baseline': {'mode': 'first_n', 'n': 25}, 'sigma_method': 'uwave'}
    result = aggregated(client, 'pistonrings', 'sample', S_METRICS, operation='spc_xbar_s', options=options)
    rings = pd.read_csv(DATASETS / 'pistonrings.csv')
    local = rings.groupby('sample')['diameter'].agg(__spc_n='count', __spc_mean='mean', __spc_std='std').reset_index()
    # the database's STDDEV_SAMP and pandas' std differ in the last bits, hence the relative tolerance
    _assert_rows_match(result, spc_xbar_s(local, **options), 'sample')
    # qcc (UWAVE-SD) on the 25 trial samples: s-bar 0.00924, X-bar UCL 74.01436
    assert round(result['data'][0]['spc_s_cl'], 5) == 0.00924
    assert round(result['data'][0]['spc_xbar_ucl'], 5) == 74.01436


def test_xbar_s_single_reading_subgroups_and_custom_sql_value(client):
    # each sample's 40-minute reading becomes a subgroup of its own: Postgres gives its STDDEV_SAMP as NULL
    split = {'sqlExpression': "sample + CASE WHEN EXTRACT(MINUTE FROM measured_at) = 40 THEN 0.5 ELSE 0 END",
             'label': 'subgroup', 'expressionType': 'SQL'}
    microns = [{'expressionType': 'SQL', 'sqlExpression': f'{aggregate}(diameter * 1000)', 'label': label}
               for aggregate, label in (('COUNT', '__spc_n'), ('AVG', '__spc_mean'), ('STDDEV_SAMP', '__spc_std'))]
    options = {'stats': XBAR_S_STATS, 'x': 'subgroup'}
    result = aggregated(client, 'pistonrings', split, microns, operation='spc_xbar_s', options=options)
    assert result['rowcount'] == 80
    singles = [row for row in result['data'] if row['spc_n'] == 1]
    assert len(singles) == 40
    assert all(row['spc_s'] is None and row['spc_s_ucl'] is None and row['spc_xbar_ucl'] is not None
               for row in singles)
    fours = [row for row in result['data'] if row['spc_n'] == 4]
    assert len(fours) == 40 and all(row['spc_s'] is not None for row in fours)
    assert 73_990 < result['data'][0]['spc_xbar_cl'] < 74_010  # in microns


def test_p_from_sql_aggregates_matches_local(client):
    metrics = [_metric('defective', 'SUM', 'bad'), _metric('size', 'SUM', 'cans')]
    options = {'nonconforming': 'bad', 'inspected': 'cans', 'x': 'sample', 'baseline': {'mode': 'first_n', 'n': 30}}
    result = aggregated(client, 'orangejuice', 'sample', metrics, operation='spc_p', options=options)
    juice = pd.read_csv(DATASETS / 'orangejuice.csv').rename(columns={'defective': 'bad', 'size': 'cans'})
    expected = spc_p(juice[['sample', 'bad', 'cans']], **options)
    for row, (_, want) in zip(result['data'], expected.iterrows()):
        mismatches = {k: (row[k], want[k]) for k in expected.columns if not _same(row[k], _plain(want[k]))}
        assert not mismatches, f'sample {want["sample"]}: {mismatches}'
    # Montgomery / qcc: the 30 trial samples give p-bar = 0.2313
    assert round(result['data'][0]['spc_p_cl'], 4) == 0.2313


def _list_metric(column):
    '''The metric the chart plugin sends for a tooltip column of a subgroup chart (frontend/src/shared/tooltip.ts).'''
    text = f'CAST("{column}" AS TEXT)'
    return {'expressionType': 'SQL', 'sqlExpression': f"STRING_AGG(DISTINCT {text}, ', ' ORDER BY {text})",
            'label': column}


def test_subgroup_tooltip_list_from_postgres(client):
    options = {'stats': XBAR_R_STATS, 'x': 'sample', 'details': ['measured_at']}
    result = aggregated(client, 'pistonrings', 'sample', RING_METRICS + [_list_metric('measured_at')],
                        operation='spc_xbar_r', options=options)
    assert result['colnames'][:2] == ['sample', 'measured_at']
    rings = pd.read_csv(DATASETS / 'pistonrings.csv')
    times = rings.groupby('sample')['measured_at'].agg(lambda values: ', '.join(sorted(set(values))))
    assert {row['sample']: row['measured_at'] for row in result['data']} == times.to_dict()


def _drill_rows(client, table, drill_filter):
    '''The rows Superset's "Drill to detail" shows for a filter of the form the chart plugin sends (shared/drill.ts).'''
    path = f'/datasource/samples?datasource_type=table&datasource_id={_dataset(client, table)}&force=true&per_page=100&page=1'
    payload = {'filters': [drill_filter], 'extras': {}, 'granularity': None, 'time_range': None}
    return client.request('POST', path, payload)['result']['data']


def test_drill_to_detail_selects_the_rows_of_a_point(client):
    rings = pd.read_csv(DATASETS / 'pistonrings.csv', parse_dates=['measured_at'])
    sample_6 = rings[rings['sample'] == 6]
    by_sample = _drill_rows(client, 'pistonrings', {'col': 'sample', 'op': '==', 'val': 6})
    assert sorted(row['diameter'] for row in by_sample) == sorted(sample_6['diameter'])
    # an hourly subgroup: the x value is the start of the hour, and the grain selects the whole hour
    hour = sample_6['measured_at'].min().floor('h')
    in_hour = rings[rings['measured_at'].dt.floor('h') == hour]
    by_hour = _drill_rows(client, 'pistonrings', {'col': 'measured_at', 'op': '==', 'grain': 'PT1H',
                                                  'val': int(hour.tz_localize('UTC').timestamp() * 1000)})
    assert sorted(row['diameter'] for row in by_hour) == sorted(in_hour['diameter'])
    assert len(_drill_rows(client, 'viscosity', {'col': 'batch', 'op': '==', 'val': 4})) == 1


def test_y_axis_title_column_through_superset(client):
    # the chart plugin's title metrics (shared/axisTitle.ts) on a custom SQL column with two values: A for samples 1-20
    label = "CASE WHEN sample <= 20 THEN 'A' ELSE 'B' END"
    metrics = RING_METRICS + [{'expressionType': 'SQL', 'sqlExpression': f'{aggregate}({label})', 'label': name}
                              for aggregate, name in (('MIN', '__title_min'), ('MAX', '__title_max'))]
    options = {'stats': XBAR_R_STATS, 'x': 'sample', 'details': ['__title_min', '__title_max']}
    result = aggregated(client, 'pistonrings', 'sample', metrics, operation='spc_xbar_r', options=options)
    assert result['colnames'][:3] == ['sample', '__title_min', '__title_max']
    titles = {row['sample']: (row['__title_min'], row['__title_max']) for row in result['data']}
    assert titles == {sample: ('A', 'A') if sample <= 20 else ('B', 'B') for sample in range(1, 41)}


def overview(client, *, result_format='json', **options):
    '''The overview of the generated measurements dataset: all its rows, post-processed by spc_overview.'''
    columns = ['measurement', 'measured_at', 'value', 'lsl', 'usl', 'trial']
    payload = {
        'datasource': {'id': _dataset(client, 'measurements'), 'type': 'table'},
        'force': True,
        'queries': [{
            'columns': columns,
            'orderby': [['measured_at', False]],
            'row_limit': 50000,
            'post_processing': [{'operation': 'spc_overview', 'options': {
                'series': 'measurement', 'value': 'value', 'x': 'measured_at', **options}}],
        }],
        'result_format': result_format,
        'result_type': 'full',
    }
    if result_format == 'csv':
        return client.request('POST', '/api/v1/chart/data', payload, raw=True)
    return client.request('POST', '/api/v1/chart/data', payload)['result'][0]


OVERVIEW_OPTIONS = {'baseline': {'mode': 'column', 'column': 'trial'}, 'lsl': 'lsl', 'usl': 'usl'}


def _same_cell(got, want):
    if isinstance(want, list):
        return len(got) == len(want) and all(_same_cell(a, b) for a, b in zip(got, want))
    if isinstance(want, pd.Timestamp):
        return got == int(want.tz_localize('UTC').timestamp() * 1000)
    return _same(got, want)


def test_overview_matches_spc_overview_run_locally(client):
    result = overview(client, **OVERVIEW_OPTIONS)
    data = pd.read_csv(io.StringIO(measurements_csv()), parse_dates=['measured_at'])
    expected = spc_overview(data, series='measurement', value='value', x='measured_at', **OVERVIEW_OPTIONS)
    assert result['colnames'] == list(expected.columns)
    assert len(result['data']) == 50
    for row, (_, want) in zip(result['data'], expected.iterrows()):
        mismatches = {k: (row[k], want[k]) for k in expected.columns if not _same_cell(row[k], _plain(want[k]))}
        assert not mismatches, f'{want["measurement"]}: {mismatches}'
    # the generated shifts, outlier and drift are found, and come first
    signals = {row['measurement'] for row in result['data'] if row['spc_status'] == 'signal'}
    assert {'thickness_D', 'width_H', 'diameter_J', 'thickness_I', 'gap_B'} <= signals
    assert [row['spc_status'] for row in result['data']] == sorted(
        (row['spc_status'] for row in result['data']), key=['signal', 'in_control', 'no_limits'].index)


def test_overview_csv_has_one_row_per_series(client):
    frame = pd.read_csv(io.StringIO(overview(client, result_format='csv', **OVERVIEW_OPTIONS)))
    assert len(frame) == 50
    assert frame['measurement'].is_unique
    assert {'spc_status', 'spc_signals', 'spc_center', 'spc_cpk'} <= set(frame.columns)


def test_overview_of_50_series_of_500_points_is_fast(client):
    started = time.perf_counter()
    result = overview(client, **OVERVIEW_OPTIONS)
    elapsed = time.perf_counter() - started
    assert sum(row['spc_points'] for row in result['data']) == 25000
    assert elapsed < 5, f'the overview query took {elapsed:.1f} s'


def _assert_frames_match(result, expected, key):
    assert result['colnames'] == list(expected.columns)
    assert len(result['data']) == len(expected)
    for row, (_, want) in zip(result['data'], expected.iterrows()):
        mismatches = {k: (row[k], want[k]) for k in expected.columns if not _same_cell(row[k], _plain(want[k]))}
        assert not mismatches, f'{key} {want[key]}: {mismatches}'


def test_xmr_spec_columns_and_capability_match_local(client):
    options = {'value': 'value', 'x': 'measured_at', 'baseline': {'mode': 'column', 'column': 'trial'},
               'spec': {'lsl_column': 'lsl', 'usl_column': 'usl', 'target': 2.5}}
    payload = {
        'datasource': {'id': _dataset(client, 'measurements'), 'type': 'table'},
        'force': True,
        'queries': [{
            'columns': ['measured_at', 'value', 'lsl', 'usl', 'trial'],
            'filters': [{'col': 'measurement', 'op': '==', 'val': 'thickness_D'}],
            'orderby': [['measured_at', False]],
            'row_limit': 10000,
            'post_processing': [{'operation': 'spc_xmr', 'options': options}],
        }],
        'result_format': 'json',
        'result_type': 'full',
    }
    result = client.request('POST', '/api/v1/chart/data', payload)['result'][0]
    data = pd.read_csv(io.StringIO(measurements_csv()), parse_dates=['measured_at'])
    expected = spc_xmr(data[data['measurement'] == 'thickness_D'], **options)
    _assert_frames_match(result, expected, 'measured_at')
    assert {'spc_lsl', 'spc_usl', 'spc_target', 'spc_cp', 'spc_cpk', 'spc_pp', 'spc_ppk'} <= set(result['colnames'])
    assert result['data'][-1]['spc_cpk'] > 0


def test_xbar_r_spec_with_the_std_stat_gives_pp_from_postgres(client):
    metrics = [*RING_METRICS, _metric('diameter', 'STDDEV_SAMP', '__spc_std')]
    options = {'stats': {**XBAR_R_STATS, 'std': '__spc_std'}, 'x': 'sample', 'baseline': {'mode': 'first_n', 'n': 25},
               'spec': {'lsl': 73.95, 'usl': 74.05}}
    result = aggregated(client, 'pistonrings', 'sample', metrics, operation='spc_xbar_r', options=options)
    rings = pd.read_csv(DATASETS / 'pistonrings.csv')
    local = rings.groupby('sample')['diameter'].agg(__spc_n='count', __spc_mean='mean', __spc_min='min',
                                                    __spc_max='max', __spc_std='std').reset_index()
    _assert_frames_match(result, spc_xbar_r(local, **options), 'sample')
    overall = rings['diameter'].std(ddof=1)
    mean = rings['diameter'].mean()
    assert result['data'][0]['spc_ppk'] == pytest.approx(min(74.05 - mean, mean - 73.95) / (3 * overall))


def test_phase_from_a_sql_case_is_copied_to_the_result(client, dataset_id):
    revision = {'sqlExpression': "CASE WHEN batch < 20 THEN 'Rev A' ELSE 'Rev B' END", 'label': 'revision',
                'expressionType': 'SQL'}
    result = chart_data(client, dataset_id, columns=('batch', 'viscosity', revision), value='viscosity', x='batch',
                        phase='revision')
    assert result['colnames'][:3] == ['batch', 'revision', 'spc_x']
    phases = [row['revision'] for row in result['data']]
    assert phases == ['Rev A'] * 19 + ['Rev B'] * (len(phases) - 19)


def test_limits_for_each_phase_from_postgres(client, dataset_id):
    revision = {'sqlExpression': "CASE WHEN batch < 20 THEN 'Rev A' ELSE 'Rev B' END", 'label': 'revision',
                'expressionType': 'SQL'}
    result = chart_data(client, dataset_id, columns=('batch', 'viscosity', revision), value='viscosity', x='batch',
                        phase='revision', stages=True, baseline={'mode': 'first_n', 'n': 10})
    rows = result['data']
    a, b = rows[:19], rows[19:]
    assert len({row['spc_x_cl'] for row in a}) == 1 and len({row['spc_x_cl'] for row in b}) == 1
    assert a[0]['spc_x_cl'] == pytest.approx(sum(row['spc_x'] for row in a[:10]) / 10)
    assert b[0]['spc_x_cl'] == pytest.approx(sum(row['spc_x'] for row in b[:10]) / 10)
    assert b[0]['spc_mr'] is None
    assert [row['spc_baseline'] for row in rows] == [True] * 10 + [False] * 9 + [True] * 10 + [False] * (len(b) - 10)


def _sql_column(expression, label):
    return {'sqlExpression': expression, 'label': label, 'expressionType': 'SQL'}


def test_xmr_known_values_from_columns_without_baseline_rows(client):
    # locked limits joined to the data, and a filter that leaves none of the baseline (trial) rows in the query
    locked = [_sql_column("CASE WHEN measurement = 'thickness_D' THEN 2.5 END", 'locked_center'),
              _sql_column('0.1', 'locked_sigma')]
    options = {'value': 'value', 'x': 'measured_at', 'baseline': {'mode': 'column', 'column': 'trial'},
               'center_column': 'locked_center', 'sigma_column': 'locked_sigma'}
    payload = {
        'datasource': {'id': _dataset(client, 'measurements'), 'type': 'table'},
        'force': True,
        'queries': [{
            'columns': ['measured_at', 'value', 'trial', *locked],
            'filters': [{'col': 'measurement', 'op': '==', 'val': 'thickness_D'},
                        {'col': 'trial', 'op': '==', 'val': False}],
            'orderby': [['measured_at', False]],
            'row_limit': 10000,
            'post_processing': [{'operation': 'spc_xmr', 'options': options}],
        }],
        'result_format': 'json',
        'result_type': 'full',
    }
    rows = client.request('POST', '/api/v1/chart/data', payload)['result'][0]['data']
    assert rows and not any(row['spc_baseline'] for row in rows)
    for row in rows:
        assert (row['spc_x_cl'], row['spc_x_ucl'], row['spc_x_lcl']) == pytest.approx((2.5, 2.8, 2.2))
    assert all(row['spc_known_center'] and row['spc_known_sigma'] for row in rows)


def test_xbar_r_known_values_from_columns_as_subgroup_metrics(client):
    metrics = [*RING_METRICS, {'expressionType': 'SQL', 'sqlExpression': 'MAX(74.0)', 'label': '__spc_known_center'}]
    options = {'stats': XBAR_R_STATS, 'x': 'sample', 'center_column': '__spc_known_center'}
    result = aggregated(client, 'pistonrings', 'sample', metrics, operation='spc_xbar_r', options=options)
    _assert_frames_match(result, spc_xbar_r(_local_ring_stats('sample').assign(__spc_known_center=74.0), **options),
                         'sample')
    assert {row['spc_xbar_cl'] for row in result['data']} == {74.0}
    with pytest.raises(SupersetError, match='not both'):
        aggregated(client, 'pistonrings', 'sample', metrics, operation='spc_xbar_r', options={**options, 'center': 74})


def _saved_spc_charts(client):
    charts = client.request('GET', '/api/v1/chart/?q=(page_size:100,columns:!(id,viz_type))')['result']
    saved = [client.request('GET', f"/api/v1/chart/{chart['id']}")['result'] for chart in charts
             if chart['viz_type'].startswith('spc_')]
    if not saved:
        pytest.skip('no SPC charts saved in the dev Superset')
    return saved


def test_query_context_from_form_data_matches_the_one_explore_saved(client):
    compared = 0
    for chart in _saved_spc_charts(client):
        if not chart.get('query_context'):
            continue
        stored = json.loads(chart['query_context'])
        built = build(json.loads(chart['params']))
        stored['form_data'].pop('slice_id', None)  # Explore adds it when it overwrites a chart
        assert built == stored, chart['slice_name']
        compared += 1
    assert compared


def test_query_context_from_form_data_runs(client):
    for chart in _saved_spc_charts(client):
        context = build(json.loads(chart['params']))
        result = client.request('POST', '/api/v1/chart/data', context)['result'][0]
        assert result['rowcount'] > 0 and any(name.startswith('spc_') for name in result['colnames']), \
            chart['slice_name']
