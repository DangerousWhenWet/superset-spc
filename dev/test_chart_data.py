'''
End-to-end: chart data requests through a running dev Superset using the spc_xmr post-processing operation.

Needs the dev environment up and the datasets loaded (dev/load_datasets.py); skipped otherwise.
'''
# pylint: disable=missing-function-docstring,redefined-outer-name  # test names are the documentation; pytest fixtures
import math
import pathlib as pl

import numpy as np
import pandas as pd
import pytest

from superset_api import SupersetClient, SupersetError, is_reachable
from superset_spc import spc_xmr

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


def test_bad_option_is_a_clean_400(client, dataset_id):
    with pytest.raises(SupersetError) as excinfo:
        chart_data(client, dataset_id, value='no_such_column')
    assert excinfo.value.status == 400
    assert '`value` must name columns' in excinfo.value.body


def test_unregistered_operation_is_rejected(client, dataset_id):
    with pytest.raises(SupersetError) as excinfo:
        chart_data(client, dataset_id, operation='spc_no_such_chart', value='viscosity')
    assert excinfo.value.status == 400
