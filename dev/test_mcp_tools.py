'''
End-to-end tests of the MCP tools of the superset-spc extension, through Superset's MCP server.

Needs the dev environment up with the MCP server (`dev/compose.sh --profile mcp up -d superset-mcp-light`) and the
datasets loaded (dev/load_datasets.py); skipped otherwise. The charts the tests create are deleted at the end.
'''
# pylint: disable=missing-function-docstring,redefined-outer-name  # test names are the documentation; pytest fixtures
import json
import os
import urllib.error
import urllib.request

import pytest

from superset_spc.query_context import build

from superset_api import SupersetClient, SupersetError, is_reachable

MCP_URL = os.environ.get('SPC_MCP_URL', 'http://localhost:5008/mcp')
PREFIX = 'extensions.superset-spc.charts.'


def _post(payload: dict) -> dict:
    request = urllib.request.Request(MCP_URL, json.dumps(payload).encode(), {
        'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream'})
    with urllib.request.urlopen(request, timeout=300) as response:
        text = response.read().decode()
    events = [line[len('data: '):] for line in text.splitlines() if line.startswith('data: ')]
    return json.loads(events[-1] if events else text)


def _mcp_reachable() -> bool:
    try:
        return 'result' in _post({'jsonrpc': '2.0', 'id': 1, 'method': 'tools/list'})
    except (urllib.error.URLError, OSError, ValueError):
        return False


pytestmark = pytest.mark.skipif(not (is_reachable() and _mcp_reachable()),
                                reason='no dev Superset with its MCP server reachable')


def call(tool: str, request: dict) -> dict:
    '''Call a tool through the call_tool proxy (Superset's tool search hides the others), as an MCP client does.'''
    reply = _post({'jsonrpc': '2.0', 'id': 1, 'method': 'tools/call',
                   'params': {'name': 'call_tool', 'arguments': {'name': tool, 'arguments': {'request': request}}}})
    result = reply['result']
    text = result['content'][0]['text']
    assert not result.get('isError'), text
    return result.get('structuredContent') or json.loads(text)


@pytest.fixture(scope='module')
def client():
    return SupersetClient()


@pytest.fixture(scope='module')
def datasets(client):
    found = {d['table_name']: d['id'] for d in client.request(
        'GET', '/api/v1/dataset/?q=(page_size:100,columns:!(id,table_name))')['result']}
    if not {'viscosity', 'pistonrings', 'orangejuice', 'measurements'} <= set(found):
        pytest.skip('datasets not registered; run dev/load_datasets.py')
    return found


@pytest.fixture(scope='module')
def created(client):
    ids: list = []
    yield ids
    for chart_id in ids:
        try:
            client.request('DELETE', f'/api/v1/chart/{chart_id}')
        except SupersetError:
            pass


def create(created, **request) -> dict:
    response = call(PREFIX + 'create_spc_chart', request)
    if response.get('chart_id'):
        created.append(response['chart_id'])
    return response


def chart_count(client) -> int:
    return client.request('GET', '/api/v1/chart/?q=(page_size:1)')['count']


def test_tool_search_finds_the_tools():
    reply = _post({'jsonrpc': '2.0', 'id': 1, 'method': 'tools/call',
                   'params': {'name': 'search_tools', 'arguments': {'query': 'create an SPC control chart'}}})
    text = reply['result']['content'][0]['text']
    names = [tool['name'] for tool in json.loads(text)]
    assert names[0] == PREFIX + 'create_spc_chart'
    assert {PREFIX + 'update_spc_chart', PREFIX + 'get_spc_chart_schema'} <= set(names)


SUM_DEFECTIVE = {'expressionType': 'SIMPLE', 'column': {'column_name': 'defective'}, 'aggregate': 'SUM',
                 'label': 'SUM(defective)'}
MAX_SIZE = {'expressionType': 'SIMPLE', 'column': {'column_name': 'size'}, 'aggregate': 'MAX', 'label': 'MAX(size)'}
CHARTS = {
    'spc_xmr': ('viscosity', {'x_column': 'batch', 'value_column': 'viscosity', 'baseline_mode': 'first_n',
                              'baseline_n': 20}),
    'spc_xbar_r': ('pistonrings', {'x_axis': 'sample', 'value_column': 'diameter', 'baseline_mode': 'column',
                                   'baseline_column': 'trial'}),
    'spc_xbar_s': ('pistonrings', {'x_axis': 'sample', 'value_column': 'diameter', 'baseline_mode': 'column',
                                   'baseline_column': 'trial', 'sigma_method': 'rmsdf'}),
    'spc_p': ('orangejuice', {'x_axis': 'sample', 'nonconforming_metric': SUM_DEFECTIVE,
                              'inspected_metric': MAX_SIZE, 'baseline_mode': 'column', 'baseline_column': 'trial'}),
    'spc_overview': ('measurements', {'series_column': 'measurement', 'x_column': 'measured_at',
                                      'value_column': 'value', 'baseline_mode': 'column', 'baseline_column': 'trial',
                                      'lsl_column': 'lsl', 'usl_column': 'usl'}),
}


@pytest.mark.parametrize('viz_type', sorted(CHARTS))
def test_create_a_chart_that_runs_like_one_from_explore(client, datasets, created, viz_type):
    dataset, form_data = CHARTS[viz_type]
    response = create(created, dataset_id=datasets[dataset], chart_name=f'MCP e2e {viz_type}', viz_type=viz_type,
                      form_data=form_data)
    assert response['error'] is None, response['error']
    assert response['explore_url'].endswith(f"/explore/?slice_id={response['chart_id']}")
    summary = response['summary']
    if viz_type == 'spc_overview':
        assert summary['series'] == 50 and 'thickness_D' in summary['series_with_signals']
    else:
        assert summary['points_with_limits'] == summary['points'] > 20
        assert summary['baseline_points'] > 0
        assert summary['latest_limits']['lcl'] < summary['latest_limits']['cl'] < summary['latest_limits']['ucl']

    saved = client.request('GET', f"/api/v1/chart/{response['chart_id']}")['result']
    params = json.loads(saved['params'])
    assert params == response['form_data'] and params['datasource'] == f'{datasets[dataset]}__table'
    assert json.loads(saved['query_context']) == build(params)  # as Explore saves it

    # Superset's own MCP tool runs the chart from its saved query context, with the SPC operations
    # without `limit`: it would replace the chart's row limit, and the limits would come from fewer points
    data = call('get_chart_data', {'identifier': response['chart_id']})
    assert data.get('error') is None, data
    assert any(column['name'].startswith('spc_') for column in data['columns'])


def test_update_a_chart(client, datasets, created):
    thickness = [{'expressionType': 'SIMPLE', 'subject': 'measurement', 'operator': '==',
                  'comparator': 'thickness_D'}]
    response = create(created, dataset_id=datasets['measurements'], chart_name='MCP e2e update', viz_type='spc_xmr',
                      form_data={'x_column': 'measured_at', 'value_column': 'value', 'adhoc_filters': thickness,
                                 'known_center': 2.6})
    assert response['error'] is None, response['error']
    assert response['summary']['known_values'] == {'center': 2.6}
    assert response['summary']['latest_limits']['cl'] == pytest.approx(2.6)
    chart_id = response['chart_id']

    updated = call(PREFIX + 'update_spc_chart', {
        'chart_id': chart_id, 'chart_name': 'MCP e2e update (locked limits)',
        'form_data': {'known_center_column': {'expressionType': 'SQL', 'sqlExpression': '2.5', 'label': 'locked'},
                      'baseline_mode': 'column', 'baseline_column': 'trial'}})
    assert updated['error'] is None, updated['error']
    assert updated['chart_name'] == 'MCP e2e update (locked limits)'
    assert updated['form_data']['known_mode'] == 'columns'  # switched by the column given
    assert updated['form_data']['adhoc_filters'] == [{**thickness[0], 'clause': 'WHERE'}]  # the default added
    assert updated['form_data']['known_center'] == 2.6  # kept, not used
    assert updated['summary']['known_values'] == {'center': 'from column locked'}
    assert updated['summary']['latest_limits']['cl'] == pytest.approx(2.5)

    saved = client.request('GET', f'/api/v1/chart/{chart_id}')['result']
    assert saved['slice_name'] == 'MCP e2e update (locked limits)'
    assert json.loads(saved['query_context']) == build(json.loads(saved['params']))

    reset = call(PREFIX + 'update_spc_chart', {'chart_id': response['uuid'],  # by uuid
                                               'form_data': {'known_center_column': None, 'known_mode': None,
                                                             'known_center': None}})
    assert reset['error'] is None, reset['error']
    assert 'known_values' not in reset['summary']


@pytest.mark.parametrize('request_, error_type, message', [
    ({'form_data': {'x_column': 'batch', 'value_column': 'viscositee'}}, 'InvalidFormData',
     "value_column: no column 'viscositee'"),
    ({'form_data': {'x_column': 'batch'}}, 'InvalidFormData', 'value_column: Field required'),
    ({'form_data': {'x_column': 'batch', 'value_column': 'viscosity', 'exclude_mode': 'x'}}, 'InvalidFormData',
     "exclude_mode='x' needs exclude_x"),
    ({'form_data': {'x_column': 'batch', 'value_column': {'sqlExpression': 'viscosity +* 2', 'label': 'v'}}},
     'QueryFailed', 'the chart query failed'),
    ({'dataset_id': 999999, 'form_data': {'x_column': 'batch', 'value_column': 'viscosity'}}, 'NotFound',
     'no dataset 999999'),
])
def test_create_refuses_and_saves_nothing(client, datasets, created, request_, error_type, message):  # pylint: disable=too-many-positional-arguments
    before = chart_count(client)
    response = create(created, **{'dataset_id': datasets['viscosity'], 'chart_name': 'MCP e2e refused',
                                  'viz_type': 'spc_xmr', **request_})
    assert response['error_type'] == error_type and message in response['error'], response['error']
    assert response['chart_id'] is None and chart_count(client) == before


def test_update_refuses(datasets, created):
    response = create(created, dataset_id=datasets['viscosity'], chart_name='MCP e2e refused update',
                      viz_type='spc_xmr', form_data=CHARTS['spc_xmr'][1], run_query=False)
    assert response['summary'] is None and response['chart_id']
    for form_data, message in [({'viz_type': 'spc_p'}, 'cannot change'), ({'colour': 'red'}, 'unknown fields'),
                               ({'value_column': 'nope'}, "no column 'nope'")]:
        refused = call(PREFIX + 'update_spc_chart', {'chart_id': response['chart_id'], 'form_data': form_data})
        assert refused['error_type'] == 'InvalidFormData' and message in refused['error'], refused['error']
    missing = call(PREFIX + 'update_spc_chart', {'chart_id': 999999, 'form_data': {}})
    assert missing['error_type'] == 'NotFound'


def test_schema_of_each_chart():
    for viz_type, (_, form_data) in CHARTS.items():
        response = call(PREFIX + 'get_spc_chart_schema', {'viz_type': viz_type})
        assert response['json_schema']['properties']['viz_type']['default'] == viz_type
        assert set(form_data) <= set(response['json_schema']['properties'])
