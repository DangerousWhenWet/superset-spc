'''The form data models of the MCP tools (superset_spc.mcp.forms): no Superset needed.'''
# pylint: disable=missing-function-docstring  # test names are the documentation
import json
import pathlib as pl

import pytest

pytest.importorskip('pydantic')
from pydantic import ValidationError  # pylint: disable=wrong-import-position

from superset_spc.mcp import forms  # pylint: disable=wrong-import-position
from superset_spc.query_context import build  # pylint: disable=wrong-import-position

FIXTURES = pl.Path(__file__).resolve().parents[2] / 'frontend' / 'test' / 'fixtures' / 'queryContexts.json'
# keys of Superset's own (not controls of the SPC charts) that the fixtures carry to test the base query
SUPERSET_KEYS = {'datasource', 'annotation_layers', 'time_range', 'url_params', 'custom_params', 'granularity_sqla',
                 'order_desc', 'series_columns', 'where'}

MINIMAL = {
    'spc_xmr': {'x_column': 'batch', 'value_column': 'viscosity'},
    'spc_xbar_r': {'x_axis': 'sample', 'value_column': 'diameter'},
    'spc_xbar_s': {'x_axis': 'sample', 'value_column': 'diameter'},
    'spc_p': {'x_axis': 'sample', 'nonconforming_metric': {'expressionType': 'SIMPLE', 'column': {
        'column_name': 'defective'}, 'aggregate': 'SUM', 'label': 'SUM(defective)'}, 'inspected_metric': 'count'},
    'spc_overview': {'series_column': 'measurement', 'x_column': 'measured_at', 'value_column': 'value'},
}


@pytest.mark.parametrize('viz_type', sorted(MINIMAL))
def test_minimal_form_data_gives_a_query_context(viz_type):
    form_data = forms.form_class(viz_type).model_validate(MINIMAL[viz_type]).form_data()
    assert form_data['viz_type'] == viz_type
    assert all(value is not None for value in form_data.values())
    context = build({'datasource': '7__table', **form_data})
    assert context['datasource'] == {'id': 7, 'type': 'table'}
    assert context['queries'][0]['post_processing']


@pytest.mark.parametrize('viz_type', sorted(MINIMAL))
def test_a_required_control_is_required(viz_type):
    required = next(iter(MINIMAL[viz_type]))
    with pytest.raises(ValidationError, match=required):
        forms.form_class(viz_type).model_validate({k: v for k, v in MINIMAL[viz_type].items() if k != required})


def test_unknown_controls_are_rejected():
    with pytest.raises(ValidationError, match='colour'):
        forms.XmrForm.model_validate({**MINIMAL['spc_xmr'], 'colour': 'red'})


def _fixture_cases():
    if not FIXTURES.exists():
        pytest.skip('frontend fixtures not present')
    return json.loads(FIXTURES.read_text())


def test_every_control_explore_saves_is_a_field():
    '''The controls of the fixture cases (form data as the plugin's control panels make it) are model fields.'''
    for case in _fixture_cases():
        form = forms.FORMS[case['form_data']['viz_type']]
        assert not set(case['form_data']) - set(form.model_fields) - SUPERSET_KEYS, case['name']


def test_a_saved_chart_can_be_updated_with_its_odd_values_kept():
    '''Some fixture cases hold values that are not valid input (text in a number box): an update keeps them.'''
    for case in _fixture_cases():
        saved = case['form_data']
        if case['name'] in ('xmr without a value column', 'p chart without metrics', 'overview without x'):  # cannot run
            with pytest.raises(ValueError, match='Field required'):
                forms.merge(saved, {'row_limit': 100})
            continue
        merged = forms.merge(saved, {'row_limit': 100})
        assert merged['row_limit'] == 100, case['name']
        for key in set(saved) - {'row_limit', 'known_mode'}:
            assert key in merged, (case['name'], key)
    odd = next(case['form_data'] for case in _fixture_cases() if case['name'] == 'xmr first n and bad numbers')
    with pytest.raises(ValueError, match='baseline_n'):
        forms.merge(odd, {'baseline_n': 'many'})  # the patch's own values must be valid


@pytest.mark.parametrize('options, message', [
    ({'baseline_mode': 'column'}, 'baseline_column'),
    ({'baseline_mode': 'x_range'}, 'baseline_start or baseline_end'),
    ({'exclude_mode': 'column'}, 'exclude_column'),
    ({'exclude_mode': 'x', 'exclude_x': ''}, 'exclude_x'),
    ({'phase_limits': True}, 'phase_column'),
])
def test_an_option_without_its_value_is_rejected(options, message):
    with pytest.raises(ValidationError, match=message):
        forms.XmrForm.model_validate({**MINIMAL['spc_xmr'], **options})


def test_an_x_range_needs_only_one_end():
    form = forms.XmrForm.model_validate({**MINIMAL['spc_xmr'], 'baseline_mode': 'x_range', 'baseline_end': 20})
    assert form.form_data()['baseline_end'] == 20  # an integer stays an integer


@pytest.mark.parametrize('known, mode', [
    ({'known_center': 74}, 'typed'),
    ({'known_sigma': '0.01'}, 'typed'),
    ({'known_center_column': 'locked_center'}, 'columns'),
    ({'known_sigma_column': {'sqlExpression': 'MAX(s)', 'label': 's'}}, 'columns'),
])
def test_the_known_mode_follows_the_values_given(known, mode):
    assert forms.XbarRForm.model_validate({**MINIMAL['spc_xbar_r'], **known}).form_data()['known_mode'] == mode


def test_known_values_of_both_kinds_need_a_mode():
    with pytest.raises(ValidationError, match='not both'):
        forms.XmrForm.model_validate({**MINIMAL['spc_xmr'], 'known_center': 74, 'known_sigma_column': 's'})
    # as Explore saves them: the mode chosen, the values of the other mode left in the hidden controls
    form = forms.XmrForm.model_validate({**MINIMAL['spc_xmr'], 'known_mode': 'typed', 'known_center': 74,
                                         'known_center_column': 'c'})
    assert form.form_data()['known_mode'] == 'typed' and form.form_data()['known_center_column'] == 'c'


@pytest.mark.parametrize('saved, patch, mode', [
    ({'known_mode': 'typed', 'known_center': 34}, {'known_center_column': 'locked'}, 'columns'),
    ({'known_mode': 'columns', 'known_center_column': 'locked'}, {'known_sigma': 2}, 'typed'),
    ({'known_mode': 'columns', 'known_center_column': 'locked'}, {'known_mode': 'typed'}, 'typed'),
    ({'known_mode': 'columns', 'known_center_column': 'locked'}, {'baseline_n': 25}, 'columns'),
])
def test_merge_switches_the_known_mode_to_the_values_given(saved, patch, mode):
    assert forms.merge({**SAVED, **saved}, patch)['known_mode'] == mode


def test_rules_and_panels_belong_to_their_chart():
    assert {'x_rule_1', 'mr_rule_1', 'show_mr'} <= set(forms.XmrForm.model_fields)
    assert {'xbar_rule_4', 'r_rule_1', 'show_r'} <= set(forms.XbarRForm.model_fields)
    assert {'xbar_rule_4', 's_rule_1', 'show_s'} <= set(forms.XbarSForm.model_fields)
    assert {'p_rule_4', 'known_p'} <= set(forms.PForm.model_fields)
    fields = dict(forms.XbarRForm.model_fields)
    assert 'show_mr' not in fields and 'rmsdf' not in str(fields['sigma_method'].annotation)


def test_form_class_rejects_other_charts():
    with pytest.raises(ValueError, match='not an SPC chart'):
        forms.form_class('echarts_timeseries_line')


SAVED = {'datasource': '1__table', 'viz_type': 'spc_xmr', 'x_column': 'batch', 'value_column': 'viscosity',
         'baseline_mode': 'first_n', 'baseline_n': 20, 'row_limit': 500, 'adhoc_filters': [],
         'dashboards': [3], 'matrixify_enable': False}


def test_merge_sets_and_removes_controls_and_keeps_explores_keys():
    merged = forms.merge(SAVED, {'baseline_mode': 'x_range', 'baseline_start': '1', 'baseline_n': None,
                                 'known_center': 34})
    assert merged['baseline_mode'] == 'x_range' and merged['baseline_start'] == '1'
    assert 'baseline_n' not in merged
    assert merged['known_mode'] == 'typed'
    assert merged['dashboards'] == [3] and merged['matrixify_enable'] is False and merged['datasource'] == '1__table'
    assert SAVED['baseline_n'] == 20  # not changed in place


@pytest.mark.parametrize('patch, message', [
    ({'viz_type': 'spc_p'}, 'cannot change'),
    ({'colour': 'red'}, "unknown fields for spc_xmr: \\['colour'\\]"),
    ({'baseline_mode': 'column'}, 'baseline_column'),
    ({'value_column': None}, 'value_column'),
])
def test_merge_rejects(patch, message):
    with pytest.raises(ValueError, match=message):
        forms.merge(SAVED, patch)


def test_merge_rejects_a_chart_that_is_not_spc():
    with pytest.raises(ValueError, match='not an SPC chart'):
        forms.merge({'viz_type': 'table'}, {})


def test_references_and_missing_references():
    form_data = {**MINIMAL['spc_p'], 'tooltip_metrics': ['avg_size', {'expressionType': 'SQL', 'sqlExpression': 'x',
                                                                      'label': 'x'}],
                 'adhoc_filters': [{'expressionType': 'SIMPLE', 'subject': 'line', 'operator': '==',
                                    'comparator': 'A'}, {'expressionType': 'SQL', 'sqlExpression': 'zzz > 1'}],
                 'phase_column': {'sqlExpression': 'unparsed', 'label': 'phase'}}
    columns, metrics = forms.references(form_data)
    assert sorted(columns) == [('adhoc_filters', 'line'), ('nonconforming_metric', 'defective'), ('x_axis', 'sample')]
    assert sorted(metrics) == [('inspected_metric', 'count'), ('tooltip_metrics', 'avg_size')]
    problems = forms.missing_references(form_data, ['sample', 'defective', 'size'], ['count'])
    assert problems[:2] == ["adhoc_filters: no column 'line' in the dataset",
                            "tooltip_metrics: no saved metric 'avg_size' in the dataset"]
    assert 'the dataset columns are' in problems[-1] and "saved metrics ['count']" in problems[-1]
    assert not forms.missing_references(form_data, ['sample', 'defective', 'line'], ['count', 'avg_size'])


def _row(x, signal=False, baseline=True, **extra):
    return {'batch': x, 'spc_x': 1.0, 'spc_x_lcl': 0.0, 'spc_x_cl': 1.0, 'spc_x_ucl': 2.0, 'spc_any_signal': signal,
            'spc_baseline': baseline, **extra}


def test_summarize_a_chart():
    rows = [{'batch': 0, 'spc_x': 1.0, 'spc_x_cl': None, 'spc_any_signal': False}, _row(1), _row(2, signal=True),
            _row(3, baseline=False)]
    summary = forms.summarize({'viz_type': 'spc_xmr', 'known_center': 1}, rows)
    assert summary == {'points': 4, 'points_with_limits': 3, 'points_with_signals': 1, 'baseline_points': 2,
                       'latest_limits': {'lcl': 0.0, 'cl': 1.0, 'ucl': 2.0}, 'known_values': {'center': 1}}


def test_summarize_known_values_from_columns():
    rows = [_row(1, spc_known_center=True, spc_known_sigma=False)]
    form_data = {'viz_type': 'spc_xmr', 'known_mode': 'columns', 'known_center_column': 'locked',
                 'known_sigma_column': 's'}
    assert forms.summarize(form_data, rows)['known_values'] == {'center': 'from column locked'}
    p_rows = [{'spc_p': 0.1, 'spc_p_lcl': 0.0, 'spc_p_cl': 0.1, 'spc_p_ucl': 0.2}]
    assert forms.summarize({'viz_type': 'spc_p', 'known_p': '0.1'}, p_rows)['known_values'] == {'p': '0.1'}
    assert 'known_values' not in forms.summarize({'viz_type': 'spc_p'}, p_rows)


def test_summarize_the_overview_and_an_empty_result():
    rows = [{'measurement': 'width', 'spc_status': 'signal'}, {'measurement': 'height', 'spc_status': 'in_control'},
            {'measurement': 'depth', 'spc_status': 'signal'}]
    assert forms.summarize({'viz_type': 'spc_overview'}, rows) == {
        'series': 3, 'statuses': {'signal': 2, 'in_control': 1}, 'series_with_signals': ['width', 'depth']}
    assert forms.summarize({'viz_type': 'spc_xbar_s'}, []) == {'points': 0, 'points_with_limits': 0,
                                                              'points_with_signals': 0}


def test_every_model_has_a_json_schema():
    for viz_type, form in forms.FORMS.items():
        schema = form.model_json_schema()
        assert schema['properties']['viz_type']['default'] == viz_type
        assert set(MINIMAL[viz_type]) <= set(schema['required'])


def test_an_update_checks_the_rules_only_for_what_it_changes():
    saved = {**SAVED, 'baseline_mode': 'column', 'phase_limits': True}  # Explore saved incomplete options
    assert forms.merge(saved, {'row_limit': 50})['baseline_mode'] == 'column'
    with pytest.raises(ValueError, match="baseline_mode='column' needs baseline_column"):
        forms.merge(saved, {'baseline_mode': 'column'})
    with pytest.raises(ValueError, match='phase_limits needs phase_column'):
        forms.merge(saved, {'phase_column': None})
    assert forms.merge(saved, {'phase_column': 'revision'})['phase_column'] == 'revision'
