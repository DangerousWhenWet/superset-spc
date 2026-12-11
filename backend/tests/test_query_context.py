'''superset_spc.query_context: the Python port of the chart plugin's buildQuery, against the shared fixtures.'''
# pylint: disable=missing-function-docstring  # test names are the documentation
import json
import pathlib as pl

import pytest

from superset_spc.query_context import build

FIXTURES_PATH = pl.Path(__file__).parents[2] / 'frontend' / 'test' / 'fixtures' / 'queryContexts.json'
FIXTURES = json.loads(FIXTURES_PATH.read_text()) if FIXTURES_PATH.exists() else []


@pytest.mark.skipif(not FIXTURES, reason='the shared fixtures are in the repository, not in the package')
@pytest.mark.parametrize('fixture', FIXTURES, ids=[fixture['name'] for fixture in FIXTURES])
def test_same_query_context_as_the_typescript(fixture):
    assert build(fixture['form_data']) == fixture['expected']


def test_the_result_is_json():
    fixture = FIXTURES[1] if FIXTURES else None
    if fixture is None:
        pytest.skip('no fixtures')
    assert json.loads(json.dumps(build(fixture['form_data']))) == fixture['expected']


def test_dataset_id_sets_the_datasource():
    context = build({'viz_type': 'spc_xmr', 'x_column': 'batch', 'value_column': 'viscosity'}, dataset_id=12)
    assert context['datasource'] == {'id': 12, 'type': 'table'}
    assert context['form_data']['datasource'] == '12__table'
    assert context['form_data']['result_type'] == 'full'


def test_the_form_data_is_not_changed():
    form_data = {'viz_type': 'spc_xmr', 'datasource': '1__table', 'x_column': 'batch', 'value_column': 'v'}
    copy = json.loads(json.dumps(form_data))
    build(form_data, dataset_id=4)
    assert form_data == copy


@pytest.mark.parametrize('form_data, message', [
    ({'viz_type': 'line', 'datasource': '1__table'}, 'viz_type must be one of'),
    ({'viz_type': 'spc_xmr'}, 'needs a datasource'),
    ({'viz_type': 'spc_xmr', 'datasource': '1__query'}, 'only table datasources'),
    ({'viz_type': 'spc_xmr', 'datasource': '1__table', 'extra_form_data': {'time_range': 'Last week'}},
     'extra_form_data'),
])
def test_rejected_form_data(form_data, message):
    with pytest.raises(ValueError, match=message):
        build(form_data)
