'''
The form data of each SPC chart as pydantic models, built from the chart plugin's control panels (frontend/src/*/
controlPanel.ts and shared/controls.ts). The MCP tools validate their input with them, and give their JSON schema to
MCP clients. A field is a control of the chart; its name is the control's name in the saved form data.

Every advanced option is optional, as in Explore: a missing value means the control's default. The models also
reject combinations that the chart would silently ignore (for example "Compute limits from: A flag column" without the
column), because a tool's caller cannot see the control panel.

No Superset imports: this module is tested without Superset.
'''
from typing import Annotated, Any, Dict, Iterable, List, Literal, Optional, Tuple, Type, Union

from pydantic import BaseModel, ConfigDict, Field, ValidationError, ValidationInfo, model_validator

VizType = Literal['spc_xmr', 'spc_xbar_r', 'spc_xbar_s', 'spc_p', 'spc_overview']
NumberText = Union[int, float, str]  # Explore saves typed numbers as text


class AdhocColumn(BaseModel):
    '''A custom SQL column: an expression and the label of its result column.'''
    model_config = ConfigDict(extra='allow')
    sqlExpression: str = Field(description='SQL expression, e.g. "CASE WHEN serial < 50 THEN \'A\' ELSE \'B\' END"')
    label: str = Field(description='Name of the result column')
    expressionType: Literal['SQL'] = 'SQL'


Column = Annotated[Union[str, AdhocColumn], Field(description='A column of the dataset by name, or custom SQL')]


class MetricColumn(BaseModel):
    '''The dataset column of a simple metric.'''
    model_config = ConfigDict(extra='allow')
    column_name: str


class SimpleMetric(BaseModel):
    '''An aggregate of a dataset column, e.g. SUM(defective).'''
    model_config = ConfigDict(extra='allow')
    expressionType: Literal['SIMPLE']
    column: MetricColumn
    aggregate: Literal['COUNT', 'COUNT_DISTINCT', 'SUM', 'AVG', 'MIN', 'MAX']
    label: str


class SqlMetric(BaseModel):
    '''A custom SQL aggregate, e.g. SUM(CASE WHEN passed THEN 0 ELSE 1 END).'''
    model_config = ConfigDict(extra='allow')
    expressionType: Literal['SQL']
    sqlExpression: str
    label: str


Metric = Annotated[Union[str, SimpleMetric, SqlMetric],
                   Field(description='A saved metric of the dataset by name, or an adhoc metric')]


class SimpleFilter(BaseModel):
    '''A filter on a column, e.g. measurement == 'thickness'.'''
    model_config = ConfigDict(extra='allow')
    expressionType: Literal['SIMPLE']
    clause: Literal['WHERE', 'HAVING'] = 'WHERE'
    subject: str = Field(description='Column name')
    operator: str = Field(description="e.g. '==', '!=', '>', 'IN', 'IS NULL', 'TEMPORAL_RANGE'")
    comparator: Any = None


class SqlFilter(BaseModel):
    '''A custom SQL filter.'''
    model_config = ConfigDict(extra='allow')
    expressionType: Literal['SQL']
    clause: Literal['WHERE', 'HAVING'] = 'WHERE'
    sqlExpression: str


Filter = Annotated[Union[SimpleFilter, SqlFilter], Field(discriminator='expressionType')]


class _Form(BaseModel):
    '''Controls that every SPC chart has.'''
    model_config = ConfigDict(extra='forbid')

    adhoc_filters: List[Filter] = Field(default_factory=list, description='Filters of the query')
    row_limit: int = Field(500, ge=1, description='The latest N points (or subgroups) the chart shows')
    # Limits
    baseline_mode: Optional[Literal['all', 'first_n', 'x_range', 'column']] = Field(
        None, description='Which points the limits are computed from (default all). For monitoring prefer a fixed '
                          'x_range or a flag column, or known values')
    baseline_n: Optional[int] = Field(None, ge=2, description='first_n: the number of points (default 20)')
    baseline_start: Optional[NumberText] = Field(None, description='x_range: the first x value (inclusive)')
    baseline_end: Optional[NumberText] = Field(None, description='x_range: the last x value (inclusive)')
    baseline_column: Optional[Column] = Field(None, description='column: a boolean column, true for the baseline')
    exclude_mode: Optional[Literal['none', 'column', 'x']] = Field(
        None, description='Points left out of the limits but still plotted, e.g. with a known special cause')
    exclude_column: Optional[Column] = Field(None, description='column: a boolean column, true to exclude')
    exclude_x: Optional[str] = Field(None, description='x: comma-separated x values, e.g. "4, 17"')
    phase_column: Optional[Column] = Field(
        None, description='The state of the process for each row (e.g. product revision); the chart marks changes')
    phase_limits: Optional[bool] = Field(None, description='Calculate the limits for each phase (needs phase_column)')
    # Tooltip and axes
    tooltip_columns: Optional[List[Column]] = Field(
        None, description='Columns shown in the tooltip of each point, e.g. the serial number')
    y_axis_title_column: Optional[Column] = Field(
        None, description='Column whose one value is the y-axis title, e.g. `measurement` in a table of measurements')
    x_axis_title: Optional[str] = None
    y_axis_title: Optional[str] = None
    number_format: Optional[str] = Field(None, description='A d3 number format, e.g. ".3f"')
    unit: Optional[str] = Field(None, description='Shown after the values, e.g. "mm"')
    y_axis_min: Optional[NumberText] = None
    y_axis_max: Optional[NumberText] = None
    # Specification
    lsl: Optional[NumberText] = Field(None, description='Lower spec limit (or lsl_column)')
    usl: Optional[NumberText] = Field(None, description='Upper spec limit (or usl_column)')
    target: Optional[NumberText] = Field(None, description='Target (or target_column)')
    lsl_column: Optional[Column] = Field(None, description='Column with the lower spec limit of each row')
    usl_column: Optional[Column] = Field(None, description='Column with the upper spec limit of each row')
    target_column: Optional[Column] = Field(None, description='Column with the target of each row')
    # Display
    show_rule_numbers: Optional[bool] = None
    show_limits_summary: Optional[bool] = None
    x_panel_share: Optional[int] = Field(None, ge=20, le=95, description='Height of the upper panel in percent')
    shade_baseline: Optional[bool] = None
    show_zones: Optional[bool] = None

    @model_validator(mode='after')
    def _complete_options(self, info: ValidationInfo) -> '_Form':
        problems = [problem for fields, problem in _incomplete(self) if _concerns(info, fields)]
        if problems:
            raise ValueError('; '.join(problems))
        return self

    def form_data(self) -> Dict[str, Any]:
        '''The form data to save: the set fields, as JSON.'''
        return self.model_dump(mode='json', exclude_none=True)


def _concerns(info: ValidationInfo, fields: Iterable[str]) -> bool:
    '''
    Whether a rule on these fields applies: always, except in `merge`, whose validation context names the fields the
    patch changes. A saved chart may break a rule (Explore saves what its controls hold); a patch must not.
    '''
    changed = (info.context or {}).get('changed')
    return changed is None or bool(set(fields) & set(changed))


def _incomplete(form: Any) -> Iterable[Tuple[Tuple[str, ...], str]]:
    '''Options whose mode needs a value that is missing (the chart would ignore the mode): (fields, problem).'''
    needs = {
        ('baseline_mode', 'x_range'): (('baseline_start', 'baseline_end'), 'baseline_start or baseline_end'),
        ('baseline_mode', 'column'): (('baseline_column',), 'baseline_column'),
        ('exclude_mode', 'column'): (('exclude_column',), 'exclude_column'),
        ('exclude_mode', 'x'): (('exclude_x',), 'exclude_x'),
    }
    for (option, mode), (fields, wanted) in needs.items():
        if getattr(form, option, None) == mode and all(getattr(form, field, None) in (None, '') for field in fields):
            yield (option, *fields), f'{option}={mode!r} needs {wanted}'
    if getattr(form, 'phase_limits', None) and getattr(form, 'phase_column', None) is None:
        yield ('phase_limits', 'phase_column'), 'phase_limits needs phase_column'


_KNOWN_FIELDS = ('known_mode', 'known_center', 'known_sigma', 'known_center_column', 'known_sigma_column')


class _KnownCenterSigma(BaseModel):
    '''Known values of the XmR, X-bar/R and X-bar/S charts: typed, or from columns.'''
    known_mode: Optional[Literal['typed', 'columns']] = Field(
        None, description='typed: known_center / known_sigma; columns: known_center_column / known_sigma_column. '
                          'Set from the values given; the values of the other mode are kept but not used')
    known_center: Optional[NumberText] = Field(None, description='Known center line instead of the average')
    known_sigma: Optional[NumberText] = Field(None, description='Known process standard deviation')
    known_center_column: Optional[Column] = Field(
        None, description='Column with the known center line, e.g. from a table of locked limits (latest value used)')
    known_sigma_column: Optional[Column] = Field(None, description='Column with the known sigma')

    @model_validator(mode='after')
    def _known_mode(self, info: ValidationInfo) -> '_KnownCenterSigma':
        typed = self.known_center is not None or self.known_sigma is not None
        columns = self.known_center_column is not None or self.known_sigma_column is not None
        if self.known_mode is None and typed and columns and _concerns(info, _KNOWN_FIELDS):
            raise ValueError('give known_center / known_sigma or known_center_column / known_sigma_column, not both '
                             '(or known_mode)')
        if self.known_mode is None and (typed or columns):
            self.known_mode = 'columns' if columns else 'typed'
        return self


def _known_mode_of(patch: Dict[str, Any]) -> Optional[str]:
    '''The known mode a patch's known values ask for: None when it gives none, or both kinds.'''
    typed = any(patch.get(key) is not None for key in ('known_center', 'known_sigma'))
    columns = any(patch.get(key) is not None for key in ('known_center_column', 'known_sigma_column'))
    return None if typed == columns else ('columns' if columns else 'typed')


class XmrForm(_KnownCenterSigma, _Form):
    '''XmR chart (individuals and moving range) of raw records: one measured value per row.'''
    viz_type: Literal['spc_xmr'] = 'spc_xmr'
    x_column: Column = Field(description='The order of the points, e.g. a timestamp or batch number')
    value_column: Column = Field(description='One individual measurement per row. Filter the data to one process '
                                             'stream (e.g. one measurement) with adhoc_filters')
    x_rule_1: Optional[bool] = None
    x_rule_2: Optional[bool] = None
    x_rule_3: Optional[bool] = None
    x_rule_4: Optional[bool] = None
    mr_rule_1: Optional[bool] = Field(None, description='Rule 1 on the moving ranges (default true)')
    show_mr: Optional[bool] = Field(None, description='Show the moving range panel (default true)')


class _SubgroupForm(_Form):
    '''A chart of one point per subgroup, as SQL aggregates it.'''
    x_axis: Column = Field(description='Rows sharing a value form one subgroup, e.g. a lot or sample number, or a '
                                       'timestamp grouped by time_grain_sqla')
    time_grain_sqla: Optional[str] = Field(None, description='Time grain of a timestamp subgroup, e.g. "PT1H", "P1D"')
    tooltip_metrics: Optional[List[Metric]] = Field(
        None, description='Values for each subgroup in the tooltip, e.g. MIN(built_at)')


class XbarRForm(_KnownCenterSigma, _SubgroupForm):
    '''X-bar/R chart: averages and ranges of subgroups.'''
    viz_type: Literal['spc_xbar_r'] = 'spc_xbar_r'
    value_column: Column = Field(description='The measured value; the query computes COUNT, AVG, MIN and MAX of it')
    sigma_method: Optional[Literal['mvlue', 'uwave']] = None
    xbar_rule_1: Optional[bool] = None
    xbar_rule_2: Optional[bool] = None
    xbar_rule_3: Optional[bool] = None
    xbar_rule_4: Optional[bool] = None
    r_rule_1: Optional[bool] = None
    show_r: Optional[bool] = None


class XbarSForm(_KnownCenterSigma, _SubgroupForm):
    '''X-bar/S chart: averages and standard deviations of subgroups.'''
    viz_type: Literal['spc_xbar_s'] = 'spc_xbar_s'
    value_column: Column = Field(description='The measured value; the query computes COUNT, AVG and STDDEV_SAMP')
    sigma_method: Optional[Literal['mvlue', 'uwave', 'rmsdf']] = None
    xbar_rule_1: Optional[bool] = None
    xbar_rule_2: Optional[bool] = None
    xbar_rule_3: Optional[bool] = None
    xbar_rule_4: Optional[bool] = None
    s_rule_1: Optional[bool] = None
    show_s: Optional[bool] = None


class PForm(_SubgroupForm):
    '''p chart: the proportion of nonconforming items in each subgroup.'''
    viz_type: Literal['spc_p'] = 'spc_p'
    nonconforming_metric: Metric = Field(description='Nonconforming items per subgroup, e.g. SUM(defective)')
    inspected_metric: Metric = Field(description='Inspected items per subgroup, e.g. COUNT(*) (saved metric "count")')
    known_p: Optional[NumberText] = Field(None, description='Known proportion nonconforming, between 0 and 1')
    p_rule_1: Optional[bool] = None
    p_rule_2: Optional[bool] = None
    p_rule_3: Optional[bool] = None
    p_rule_4: Optional[bool] = None


class OverviewForm(_Form):
    '''SPC Overview: an XmR chart for each series (e.g. each measurement), as one table row per series.'''
    viz_type: Literal['spc_overview'] = 'spc_overview'
    row_limit: int = Field(50000, ge=1, description='Rows of all series together')
    series_column: Column = Field(description='The column naming the series, e.g. `measurement`')
    x_column: Column = Field(description='The order of the points, e.g. a timestamp')
    value_column: Column = Field(description='The individual values')
    known_center_column: Optional[Column] = Field(None, description='Column with the known center of each series')
    known_sigma_column: Optional[Column] = Field(None, description='Column with the known sigma of each series')
    recent_points: Optional[int] = Field(None, ge=1, description='Latest points the status looks at (default 25)')
    trend_points: Optional[int] = Field(None, ge=2, description='Points in the small chart (default 50)')
    only_signals: Optional[bool] = Field(None, description='Show only the series with signals')
    x_rule_1: Optional[bool] = None
    x_rule_2: Optional[bool] = None
    x_rule_3: Optional[bool] = None
    x_rule_4: Optional[bool] = None
    mr_rule_1: Optional[bool] = None


FORMS: Dict[str, Type[_Form]] = {form.model_fields['viz_type'].default: form
                                 for form in (XmrForm, XbarRForm, XbarSForm, PForm, OverviewForm)}
ChartForm = Annotated[Union[XmrForm, XbarRForm, XbarSForm, PForm, OverviewForm], Field(discriminator='viz_type')]


def form_class(viz_type: str) -> Type[_Form]:
    '''The form model of an SPC viz type; ValueError for another viz type.'''
    if viz_type not in FORMS:
        raise ValueError(f'not an SPC chart: viz_type {viz_type!r} (one of {sorted(FORMS)})')
    return FORMS[viz_type]


def error_text(error: ValidationError) -> str:
    '''A short message from a validation error: "field: problem; ..."'''
    return '; '.join(f"{'.'.join(str(part) for part in item['loc']) or 'form_data'}: {item['msg']}"
                     for item in error.errors())


def merge(params: Dict[str, Any], patch: Dict[str, Any]) -> Dict[str, Any]:
    '''
    The form data of a chart after an update: `params` (its saved form data, which may hold keys Explore adds) with the
    fields of `patch` set; a null in `patch` removes the field. Known values of one kind in `patch` switch `known_mode`
    to that kind. Raises ValueError.

    The chart's controls are validated together, so a patch cannot leave an option incomplete. A saved value that the
    patch does not change is kept as it is, even when it would not be valid input (Explore saves what its text boxes
    hold): only the patch's own values must be valid.
    '''
    viz_type = params.get('viz_type')
    if patch.get('viz_type', viz_type) != viz_type:
        raise ValueError(f'the viz_type of a chart cannot change ({viz_type} to {patch["viz_type"]}): create a new chart')
    form = form_class(viz_type)
    unknown = sorted(set(patch) - set(form.model_fields))
    if unknown:
        raise ValueError(f'unknown fields for {viz_type}: {unknown}; the fields are {sorted(form.model_fields)}')
    mode = _known_mode_of(patch)
    if mode and 'known_mode' not in patch and 'known_mode' in form.model_fields:
        patch = {**patch, 'known_mode': mode}  # a saved chart has a mode: new known values switch it
    # a null in the patch removes a key; a saved null stays (to Superset a null is not a missing key)
    merged = {key: value for key, value in {**params, **patch}.items() if not (key in patch and value is None)}
    own = {key: value for key, value in merged.items() if key in form.model_fields and value is not None}
    kept: Dict[str, Any] = {}
    while True:
        try:
            validated = form.model_validate(own, context={'changed': set(patch)}).form_data()
            break
        except ValidationError as exc:
            # saved values the patch does not change and the model does not accept: keep them, validate the rest
            saved = {item['loc'][0] for item in exc.errors()
                     if item['loc'] and item['loc'][0] in own and item['loc'][0] not in patch}
            if not saved:
                raise ValueError(error_text(exc)) from exc
            kept.update({key: own.pop(key) for key in saved})
    # other keys, and saved nulls, as they were
    others = {key: value for key, value in merged.items() if key not in form.model_fields or value is None}
    return {**others, **validated, **kept}


# --- references to dataset columns and metrics ---------------------------------------------------------------------

_COLUMN_FIELDS = ('x_column', 'value_column', 'x_axis', 'series_column', 'baseline_column', 'exclude_column',
                  'phase_column', 'known_center_column', 'known_sigma_column', 'lsl_column', 'usl_column',
                  'target_column', 'y_axis_title_column')
_METRIC_FIELDS = ('nonconforming_metric', 'inspected_metric')


def references(form_data: Dict[str, Any]) -> Tuple[List[Tuple[str, str]], List[Tuple[str, str]]]:
    '''
    The dataset columns and saved metrics that the form data names: (field, name) pairs. Custom SQL is not parsed; a
    simple metric names its column.
    '''
    columns: List[Tuple[str, str]] = []
    metrics: List[Tuple[str, str]] = []
    for field in _COLUMN_FIELDS:
        if isinstance(form_data.get(field), str):
            columns.append((field, form_data[field]))
    for column in form_data.get('tooltip_columns') or []:
        if isinstance(column, str):
            columns.append(('tooltip_columns', column))
    for field in _METRIC_FIELDS:
        _metric_reference(field, form_data.get(field), columns, metrics)
    for metric in form_data.get('tooltip_metrics') or []:
        _metric_reference('tooltip_metrics', metric, columns, metrics)
    for adhoc in form_data.get('adhoc_filters') or []:
        if adhoc.get('expressionType') == 'SIMPLE' and isinstance(adhoc.get('subject'), str):
            columns.append(('adhoc_filters', adhoc['subject']))
    return columns, metrics


def _metric_reference(field: str, metric: Any, columns: list, metrics: list) -> None:
    if isinstance(metric, str):
        metrics.append((field, metric))
    elif isinstance(metric, dict) and metric.get('expressionType') == 'SIMPLE':
        name = (metric.get('column') or {}).get('column_name')
        if name:
            columns.append((field, name))


def missing_references(form_data: Dict[str, Any], dataset_columns: Iterable[str],
                       dataset_metrics: Iterable[str]) -> List[str]:
    '''Problems with the columns and metrics the form data names: one message per missing name.'''
    known_columns, known_metrics = set(dataset_columns), set(dataset_metrics)
    columns, metrics = references(form_data)
    problems = [f'{field}: no column {name!r} in the dataset' for field, name in columns if name not in known_columns]
    problems += [f'{field}: no saved metric {name!r} in the dataset' for field, name in metrics
                 if name not in known_metrics]
    if problems:
        problems.append(f'the dataset columns are {sorted(known_columns)}'
                        + (f' and its saved metrics {sorted(known_metrics)}' if metrics else ''))
    return problems


# --- what a query result says ----------------------------------------------------------------------------------------

_PANELS = {'spc_xmr': 'x', 'spc_xbar_r': 'xbar', 'spc_xbar_s': 'xbar', 'spc_p': 'p'}


def summarize(form_data: Dict[str, Any], rows: List[Dict[str, Any]]) -> Dict[str, Any]:
    '''
    The essentials of a chart's query result: points, the latest limits, signals, and the known values the limits use
    (typed, or "from column"); for the overview, the status of the series.
    '''
    viz_type = form_data['viz_type']
    if viz_type == 'spc_overview':
        statuses: Dict[str, int] = {}
        for row in rows:
            statuses[row.get('spc_status')] = statuses.get(row.get('spc_status'), 0) + 1
        # the first column of an overview row is the series column
        return {'series': len(rows), 'statuses': statuses,
                'series_with_signals': [next(iter(row.values())) for row in rows if row.get('spc_status') == 'signal']}
    panel = _PANELS[viz_type]
    with_limits = [row for row in rows if row.get(f'spc_{panel}_cl') is not None]
    summary: Dict[str, Any] = {'points': len(rows), 'points_with_limits': len(with_limits),
                               'points_with_signals': sum(1 for row in rows if row.get('spc_any_signal') is True)}
    if with_limits:
        last = with_limits[-1]
        summary['latest_limits'] = {key: last.get(f'spc_{panel}_{key}') for key in ('lcl', 'cl', 'ucl')}
        known = _known_values(form_data, last)
        if known:
            summary['known_values'] = known
        summary['baseline_points'] = sum(1 for row in rows if row.get('spc_baseline') is True)
    return summary


def _known_values(form_data: Dict[str, Any], last: Dict[str, Any]) -> Dict[str, Any]:
    '''The known values of the latest limits: the typed value, or "from column <name>" when its row used the column.'''
    if form_data['viz_type'] == 'spc_p':
        return {} if form_data.get('known_p') in (None, '') else {'p': form_data['known_p']}
    known: Dict[str, Any] = {}
    columns = form_data.get('known_mode') == 'columns'
    for key in ('center', 'sigma'):
        if columns and last.get(f'spc_known_{key}') is True:
            column = form_data.get(f'known_{key}_column')
            known[key] = f"from column {column if isinstance(column, str) else column.get('label')}"
        elif not columns and form_data.get(f'known_{key}') not in (None, ''):
            known[key] = form_data[f'known_{key}']
    return known


__all__ = ['FORMS', 'ChartForm', 'OverviewForm', 'PForm', 'VizType', 'XbarRForm', 'XbarSForm', 'XmrForm',
           'error_text', 'form_class', 'merge', 'missing_references', 'references', 'summarize']
