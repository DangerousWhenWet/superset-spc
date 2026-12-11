'''
The chart data query of an SPC chart from its form data: a port of the chart plugin's buildQuery (frontend/src/*/
buildQuery.ts) and of the parts of Superset's buildQueryContext that a saved chart uses.

Explore saves this query context with a chart. Without one, a chart that is created without a browser (by a script, or
by an MCP tool) cannot be run by Superset's MCP `get_chart_data`: Superset's fallback builds a query from the form data
that knows nothing of the SPC post-processing operations. `build` gives the query context that Explore would save:

    from superset_spc.query_context import build
    query_context = build(form_data, dataset_id=12)
    # Slice(params=json.dumps(form_data), query_context=json.dumps(query_context), ...)

The shared fixtures in frontend/test/fixtures/queryContexts.json keep this port and the TypeScript the same: jest
checks the TypeScript against them, and backend/tests/test_query_context.py checks this module.

Explore also adds `slice_id` to the form data of the query context when it overwrites a saved chart; `build` does not.

Not supported: `extra_form_data` and `extra_filters` (a dashboard adds them when it runs a chart; a saved chart has
none), and datasources other than tables.
'''
import math
from typing import Any, Callable, Dict, Iterable, List, Optional, Tuple

JsonDict = Dict[str, Any]

VIZ_TYPES = ('spc_xmr', 'spc_xbar_r', 'spc_xbar_s', 'spc_p', 'spc_overview')
WECO_RULES = (1, 2, 3, 4)

# result labels, as in frontend/src (options.ts, axisTitle.ts, xbarR/buildQuery.ts, xbarS/buildQuery.ts)
PHASE_METRIC_LABEL = '__spc_phase'
SPEC_NAMES = ('lsl', 'usl', 'target')
SPEC_METRIC_LABELS = {'lsl': '__spc_lsl', 'usl': '__spc_usl', 'target': '__spc_target'}
SPEC_AGGREGATES = {'lsl': 'MAX', 'usl': 'MIN', 'target': 'MAX'}
KNOWN_NAMES = ('center', 'sigma')
KNOWN_METRIC_LABELS = {'center': '__spc_known_center', 'sigma': '__spc_known_sigma'}
TITLE_MIN, TITLE_MAX = '__title_min', '__title_max'
LIST_SEPARATOR = ', '
XBAR_R_STATS = {'n': '__spc_n', 'mean': '__spc_mean', 'min': '__spc_min', 'max': '__spc_max'}
XBAR_R_AGGREGATES = {'n': 'COUNT', 'mean': 'AVG', 'min': 'MIN', 'max': 'MAX'}
XBAR_R_STATS_WITH_STD = {**XBAR_R_STATS, 'std': '__spc_std'}
XBAR_R_AGGREGATES_WITH_STD = {**XBAR_R_AGGREGATES, 'std': 'STDDEV_SAMP'}
XBAR_S_STATS = {'n': '__spc_n', 'mean': '__spc_mean', 'std': '__spc_std'}
XBAR_S_AGGREGATES = {'n': 'COUNT', 'mean': 'AVG', 'std': 'STDDEV_SAMP'}
S_SIGMA_METHODS = ('mvlue', 'uwave', 'rmsdf')
UNARY_OPERATORS = ('IS NOT NULL', 'IS NULL')
# a key that the form data does not have: in the TypeScript `undefined`, which JSON leaves out (unlike null)
MISSING: Any = object()


# --- JavaScript semantics -------------------------------------------------------------------------------------------
# The TypeScript leaves values `undefined` (JSON.stringify drops them) and tests them for truthiness; these helpers
# give the same results on form data decoded from JSON.

def _truthy(value: Any) -> bool:
    '''JavaScript truthiness: objects and arrays (even empty ones) are true.'''
    if value is None or value is False or value == '':
        return False
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return value != 0 and not math.isnan(value)
    return True


_JS_INFINITY = {'infinity': math.inf, '+infinity': math.inf, '-infinity': -math.inf}


def _js_number_text(text: str) -> float:
    '''JavaScript Number(text): blank is 0; Python-only spellings (1_000, inf, nan) are NaN.'''
    text = text.strip().lower()
    if text in _JS_INFINITY:
        return _JS_INFINITY[text]
    if '_' in text or 'inf' in text or 'nan' in text:
        return math.nan
    try:
        return float(int(text, 0)) if text.startswith(('0x', '0o', '0b')) else float(text or 0)
    except ValueError:
        return math.nan


def _js_number(value: Any) -> float:
    '''JavaScript Number(value) for JSON values (NaN when it is not a number).'''
    if isinstance(value, (bool, int, float)):
        return float(value)
    return _js_number_text(value) if isinstance(value, str) else math.nan


def _js_string(value: Any) -> str:
    '''JavaScript String(value) for JSON values.'''
    if isinstance(value, bool):
        return 'true' if value else 'false'
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)


def _plain(number: float) -> Any:
    '''A number as JSON writes it: whole numbers without a fraction.'''
    return int(number) if float(number).is_integer() else number


def _ensure_list(value: Any) -> list:
    if value is None:
        return []
    return value if isinstance(value, list) else [value]


# --- columns and metrics (superset-ui-core) ----------------------------------------------------------------------------

def _is_physical(column: Any) -> bool:
    return isinstance(column, str)


def _is_adhoc(column: Any) -> bool:
    return (isinstance(column, dict) and 'sqlExpression' in column and 'label' in column
            and column.get('expressionType') in (None, 'SQL'))


def _is_query_form_column(column: Any) -> bool:
    return _is_physical(column) or _is_adhoc(column)


def column_label(column: Any) -> str:
    '''getColumnLabel: a dataset column's name, or an adhoc column's label (else its SQL).'''
    if _is_physical(column):
        return column
    return column.get('label') or column.get('sqlExpression')


def metric_label(metric: Any) -> str:
    '''getMetricLabel: a saved metric's name, or an adhoc metric's label (else e.g. "AVG(value)").'''
    if isinstance(metric, str):
        return metric
    if metric.get('label'):
        return metric['label']
    if metric.get('expressionType') == 'SIMPLE':
        column = metric.get('column') or {}
        return f"{metric.get('aggregate')}({column.get('columnName') or column.get('column_name')})"
    return metric.get('sqlExpression')


def _unique(items: Iterable[Any], label: Callable[[Any], str]) -> list:
    '''Items without duplicates (by label), keeping the first; missing (None) items are dropped.'''
    seen = set()
    result = []
    for item in items:
        if item is None:
            continue
        key = label(item)
        if key not in seen:
            seen.add(key)
            result.append(item)
    return result


def _unique_columns(columns: Iterable[Any]) -> list:
    return _unique(columns, column_label)


def _unique_metrics(metrics: Iterable[Any]) -> list:
    return _unique(metrics, metric_label)


# --- shared options (frontend/src/shared/options.ts) -----------------------------------------------------------------

def parse_number(value: Any) -> Optional[float]:
    '''parseNumber: a finite number from a text control, or None when it is empty or not a number.'''
    if value is None or value == '':
        return None
    number = _js_number(value)
    return number if math.isfinite(number) else None


def _text(value: Any) -> Optional[str]:
    trimmed = '' if value is None else _js_string(value).strip()
    return None if trimmed == '' else trimmed


def checked_rules(form_data: JsonDict, prefix: str, available: Iterable[int] = WECO_RULES) -> List[int]:
    '''The WECO rules whose checkboxes `<prefix>_rule_<k>` are not unticked (absent counts as ticked).'''
    return [rule for rule in available if form_data.get(f'{prefix}_rule_{rule}') is not False]


def _baseline_option(form_data: JsonDict) -> Optional[JsonDict]:
    mode = form_data.get('baseline_mode')
    if mode == 'first_n':
        n = parse_number(form_data.get('baseline_n'))
        return None if n is None else {'mode': 'first_n', 'n': math.trunc(n)}
    if mode == 'x_range':
        start, end = _text(form_data.get('baseline_start')), _text(form_data.get('baseline_end'))
        return None if start is None and end is None else {'mode': 'x_range', 'start': start, 'end': end}
    if mode == 'column':
        column = form_data.get('baseline_column')
        return {'mode': 'column', 'column': column_label(column)} if _truthy(column) else None
    return None


def _exclude_option(form_data: JsonDict) -> Optional[JsonDict]:
    if form_data.get('exclude_mode') == 'column' and _truthy(form_data.get('exclude_column')):
        return {'column': column_label(form_data['exclude_column'])}
    if form_data.get('exclude_mode') == 'x':
        values = [value.strip() for value in (_text(form_data.get('exclude_x')) or '').split(',')]
        values = [value for value in values if value != '']
        return {'x': values} if values else None
    return None


def phase_key(form_data: JsonDict, subgroups: bool) -> Optional[str]:
    '''The result column with the phase of each point, or None without a phase column.'''
    if not _truthy(form_data.get('phase_column')):
        return None
    return PHASE_METRIC_LABEL if subgroups else column_label(form_data['phase_column'])


def spec_columns(form_data: JsonDict) -> Dict[str, Any]:
    '''The spec columns the chart reads, by name (only those that are set).'''
    return {name: form_data.get(f'{name}_column') for name in SPEC_NAMES if _truthy(form_data.get(f'{name}_column'))}


def has_spec_limit(form_data: JsonDict) -> bool:
    '''True when the chart has a spec limit (typed or from a column): the X-bar/R query then adds STDDEV_SAMP.'''
    columns = spec_columns(form_data)
    return (parse_number(form_data.get('lsl')) is not None or parse_number(form_data.get('usl')) is not None
            or 'lsl' in columns or 'usl' in columns)


def _spec_option(form_data: JsonDict, subgroups: bool) -> Optional[JsonDict]:
    spec: JsonDict = {}
    columns = spec_columns(form_data)
    for name in SPEC_NAMES:
        value = parse_number(form_data.get(name))
        if value is not None:
            spec[name] = _plain(value)
        if name in columns:
            spec[f'{name}_column'] = SPEC_METRIC_LABELS[name] if subgroups else column_label(columns[name])
    return spec or None


def known_columns(form_data: JsonDict) -> Dict[str, Any]:
    '''The known-value columns the chart reads, by name: only with "From columns", and only those that are set.'''
    if form_data.get('known_mode') != 'columns':
        return {}
    return {name: form_data.get(f'known_{name}_column') for name in KNOWN_NAMES
            if _truthy(form_data.get(f'known_{name}_column'))}


def _known_options(form_data: JsonDict, subgroups: bool) -> JsonDict:
    if form_data.get('known_mode') == 'columns':
        return {f'{name}_column': KNOWN_METRIC_LABELS[name] if subgroups else column_label(column)
                for name, column in known_columns(form_data).items()}
    options = {}
    for name in KNOWN_NAMES:
        value = parse_number(form_data.get(f'known_{name}'))
        if value is not None:
            options[name] = _plain(value)
    return options


def _tooltip_fields(form_data: JsonDict, subgroups: bool, x_label: str,
                    grouped: Iterable[str] = ()) -> List[JsonDict]:
    '''tooltipFields: the tooltip columns, then (subgroup charts) the tooltip metrics; not x, and no repeated label.'''
    seen = {x_label}
    grouped = list(grouped)
    fields = []
    for column in _ensure_list(form_data.get('tooltip_columns')):
        key = column_label(column)
        if key not in seen:
            seen.add(key)
            fields.append({'key': key, 'column': column, 'list': subgroups and key not in grouped})
    if subgroups:
        for metric in _ensure_list(form_data.get('tooltip_metrics')):
            key = metric_label(metric)
            if key not in seen:
                seen.add(key)
                fields.append({'key': key, 'metric': metric, 'list': False})
    return fields


def _title_column(form_data: JsonDict) -> Any:
    return form_data.get('y_axis_title_column')


def _title_details(form_data: JsonDict, subgroups: bool) -> List[str]:
    column = _title_column(form_data)
    if not _truthy(column):
        return []
    return [TITLE_MIN, TITLE_MAX] if subgroups else [column_label(column)]


def _shared_options(form_data: JsonDict, x_column: Any, subgroups: bool = False) -> JsonDict:
    '''sharedOperationOptions: x, baseline, exclude, details, phase, stages and spec (unset ones are left out).'''
    x = column_label(x_column)
    baseline, exclude = _baseline_option(form_data), _exclude_option(form_data)
    spec, phase = _spec_option(form_data, subgroups), phase_key(form_data, subgroups)
    keys = [field['key'] for field in _tooltip_fields(form_data, subgroups, x)] + _title_details(form_data, subgroups)
    details = [key for key in dict.fromkeys(keys) if key != x]
    options: JsonDict = {'x': x}
    if baseline:
        options['baseline'] = baseline
    if exclude:
        options['exclude'] = exclude
    if details:
        options['details'] = details
    if phase:
        options['phase'] = phase
        if _truthy(form_data.get('phase_limits')):
            options['stages'] = True
    if spec:
        options['spec'] = spec
    return options


def flag_columns(form_data: JsonDict) -> list:
    '''Flag columns the baseline or exclusion reads, which the query must also return.'''
    columns = [form_data.get('baseline_column') if form_data.get('baseline_mode') == 'column' else None,
               form_data.get('exclude_column') if form_data.get('exclude_mode') == 'column' else None]
    return [column for column in columns if column is not None]


# --- tooltip, title and subgroup query parts (tooltip.ts, axisTitle.ts, subgroup.ts) ---------------------------------

def _column_sql(column: Any) -> str:
    if _is_physical(column):
        return '"' + column.replace('"', '""') + '"'
    return f"({column['sqlExpression']})"


def _list_metric(column: Any) -> JsonDict:
    '''The distinct values of a column in each subgroup, sorted, as one text (PostgreSQL STRING_AGG).'''
    text = f'CAST({_column_sql(column)} AS TEXT)'
    return {'expressionType': 'SQL', 'sqlExpression': f"STRING_AGG(DISTINCT {text}, '{LIST_SEPARATOR}' ORDER BY {text})",
            'label': column_label(column)}


def _tooltip_metrics(fields: List[JsonDict]) -> list:
    metrics = []
    for field in fields:
        if 'metric' in field:
            metrics.append(field['metric'])
        elif field['list'] and 'column' in field:
            metrics.append(_list_metric(field['column']))
    return metrics


def _tooltip_columns(fields: List[JsonDict]) -> list:
    return [field['column'] for field in fields if 'column' in field]


def _aggregate_metrics(column: Any, labels: Dict[str, str], aggregates: Dict[str, str]) -> List[JsonDict]:
    '''One metric per stat: SIMPLE on a dataset column, SQL wrapping a custom SQL column's expression.'''
    if _is_physical(column):
        return [{'expressionType': 'SIMPLE', 'column': {'column_name': column}, 'aggregate': aggregates[stat],
                 'label': labels[stat]} for stat in labels]
    return [{'expressionType': 'SQL', 'sqlExpression': f"{aggregates[stat]}({column['sqlExpression']})",
             'label': labels[stat]} for stat in labels]


def _title_columns(form_data: JsonDict) -> list:
    column = _title_column(form_data)
    return [column] if _truthy(column) else []


def _title_metrics(form_data: JsonDict) -> list:
    column = _title_column(form_data)
    if not _truthy(column):
        return []
    return _aggregate_metrics(column, {'min': TITLE_MIN, 'max': TITLE_MAX}, {'min': 'MIN', 'max': 'MAX'})


def subgroup_column(x_axis: Any, time_grain: Any = MISSING) -> JsonDict:
    '''
    The subgroup column as the query selects it: the x-axis column with the time grain applied (`time_grain`:
    the form data's time_grain_sqla, MISSING when it has none).
    '''
    column: JsonDict = {} if time_grain is MISSING else {'timeGrain': time_grain}
    column['columnType'] = 'BASE_AXIS'
    if _is_physical(x_axis):
        column.update(sqlExpression=x_axis, label=x_axis, expressionType='SQL', isColumnReference=True)
    else:
        column.update(x_axis)
    return column


def _subgroup_tooltip_fields(form_data: JsonDict, subgroup: Any) -> List[JsonDict]:
    grouped = [column_label(column) for column in [subgroup, *flag_columns(form_data)]]
    return _tooltip_fields(form_data, True, column_label(subgroup), grouped)


def _spec_metrics(form_data: JsonDict) -> list:
    return [metric for name, column in spec_columns(form_data).items()
            for metric in _aggregate_metrics(column, {name: SPEC_METRIC_LABELS[name]}, {name: SPEC_AGGREGATES[name]})]


def _phase_metrics(form_data: JsonDict) -> list:
    column = form_data.get('phase_column')
    return _aggregate_metrics(column, {'phase': PHASE_METRIC_LABEL}, {'phase': 'MAX'}) if _truthy(column) else []


def _known_metrics(form_data: JsonDict) -> list:
    return [metric for name, column in known_columns(form_data).items()
            for metric in _aggregate_metrics(column, {name: KNOWN_METRIC_LABELS[name]}, {name: 'MAX'})]


def _subgroup_extra_metrics(form_data: JsonDict, subgroup: Optional[JsonDict]) -> list:
    '''Tooltip and title metrics of a subgroup query (only with a subgroup column).'''
    if subgroup is None:
        return []
    return [*_tooltip_metrics(_subgroup_tooltip_fields(form_data, subgroup)), *_title_metrics(form_data)]


def _rule(operation: str, options: JsonDict) -> JsonDict:
    return {'operation': operation, 'options': options}


# --- the five charts' buildQuery ---------------------------------------------------------------------------------------

def _xmr(form_data: JsonDict, base: JsonDict) -> JsonDict:
    x_column, value_column = form_data.get('x_column'), form_data.get('value_column')
    tooltip = _tooltip_columns(_tooltip_fields(form_data, False, column_label(x_column) if _truthy(x_column) else ''))
    query = {**base, 'columns': _unique_columns([
        x_column, value_column, *flag_columns(form_data), form_data.get('phase_column'),
        *spec_columns(form_data).values(), *known_columns(form_data).values(), *tooltip, *_title_columns(form_data)])}
    query.pop('metrics', None)  # metrics undefined: an empty list makes Superset GROUP BY every column
    query['orderby'] = [[x_column, False]] if _truthy(x_column) else []
    query['post_processing'] = [_rule('spc_xmr', {
        'value': column_label(value_column), **_shared_options(form_data, x_column),
        'x_rules': checked_rules(form_data, 'x'), 'mr_rules': checked_rules(form_data, 'mr', [1]),
        **_known_options(form_data, False)})] if _truthy(x_column) and _truthy(value_column) else []
    return query


def _subgroup_query(form_data: JsonDict, base: JsonDict, metrics: Callable[[Optional[JsonDict]], list],
                    ready: bool, rule: Callable[[JsonDict], JsonDict]) -> JsonDict:
    '''The query of a subgroup chart: GROUP BY the subgroup (and flag columns), newest subgroup first.'''
    x_axis = form_data.get('x_axis')
    subgroup = subgroup_column(x_axis, form_data.get('time_grain_sqla', MISSING)) if _truthy(x_axis) else None
    return {**base, 'columns': _unique_columns([subgroup, *flag_columns(form_data)]), 'metrics': metrics(subgroup),
            'orderby': [[subgroup, False]] if subgroup is not None else [],
            'post_processing': [rule(subgroup)] if subgroup is not None and ready else []}


def _xbar_r(form_data: JsonDict, base: JsonDict) -> JsonDict:
    value_column = form_data.get('value_column')
    with_std = has_spec_limit(form_data)

    def metrics(subgroup: Optional[JsonDict]) -> list:
        if not _truthy(value_column):
            return []
        stats = (_aggregate_metrics(value_column, XBAR_R_STATS_WITH_STD, XBAR_R_AGGREGATES_WITH_STD) if with_std
                 else _aggregate_metrics(value_column, XBAR_R_STATS, XBAR_R_AGGREGATES))
        return _unique_metrics([*stats, *_spec_metrics(form_data), *_phase_metrics(form_data),
                                *_known_metrics(form_data), *_subgroup_extra_metrics(form_data, subgroup)])

    def rule(subgroup: JsonDict) -> JsonDict:
        return _rule('spc_xbar_r', {
            'stats': XBAR_R_STATS_WITH_STD if with_std else XBAR_R_STATS, **_shared_options(form_data, subgroup, True),
            'sigma_method': 'uwave' if form_data.get('sigma_method') == 'uwave' else 'mvlue',
            'xbar_rules': checked_rules(form_data, 'xbar'), 'r_rules': checked_rules(form_data, 'r', [1]),
            **_known_options(form_data, True)})

    return _subgroup_query(form_data, base, metrics, _truthy(value_column), rule)


def _xbar_s(form_data: JsonDict, base: JsonDict) -> JsonDict:
    value_column = form_data.get('value_column')

    def metrics(subgroup: Optional[JsonDict]) -> list:
        if not _truthy(value_column):
            return []
        return _unique_metrics([*_aggregate_metrics(value_column, XBAR_S_STATS, XBAR_S_AGGREGATES),
                                *_spec_metrics(form_data), *_phase_metrics(form_data), *_known_metrics(form_data),
                                *_subgroup_extra_metrics(form_data, subgroup)])

    def rule(subgroup: JsonDict) -> JsonDict:
        method = form_data.get('sigma_method')
        return _rule('spc_xbar_s', {
            'stats': XBAR_S_STATS, **_shared_options(form_data, subgroup, True),
            'sigma_method': method if method in S_SIGMA_METHODS else 'mvlue',
            'xbar_rules': checked_rules(form_data, 'xbar'), 's_rules': checked_rules(form_data, 's', [1]),
            **_known_options(form_data, True)})

    return _subgroup_query(form_data, base, metrics, _truthy(value_column), rule)


def _p(form_data: JsonDict, base: JsonDict) -> JsonDict:
    nonconforming, inspected = form_data.get('nonconforming_metric'), form_data.get('inspected_metric')

    def metrics(subgroup: Optional[JsonDict]) -> list:
        return _unique_metrics([nonconforming, inspected, *_spec_metrics(form_data), *_phase_metrics(form_data),
                                *_subgroup_extra_metrics(form_data, subgroup)])

    def rule(subgroup: JsonDict) -> JsonDict:
        p = parse_number(form_data.get('known_p'))
        return _rule('spc_p', {
            'nonconforming': metric_label(nonconforming), 'inspected': metric_label(inspected),
            **_shared_options(form_data, subgroup, True), 'rules': checked_rules(form_data, 'p'),
            **({'p': _plain(p)} if p is not None else {})})

    return _subgroup_query(form_data, base, metrics, _truthy(nonconforming) and _truthy(inspected), rule)


def _overview(form_data: JsonDict, base: JsonDict) -> JsonDict:
    series, x_column, value_column = (form_data.get(key) for key in ('series_column', 'x_column', 'value_column'))
    optional = {'center_column': form_data.get('known_center_column'),
                'sigma_column': form_data.get('known_sigma_column'),
                'lsl': form_data.get('lsl_column'), 'usl': form_data.get('usl_column')}
    query = {**base, 'columns': _unique_columns([series, x_column, value_column, *flag_columns(form_data),
                                                 *optional.values()])}
    query.pop('metrics', None)
    query['orderby'] = [[x_column, False]] if _truthy(x_column) else []
    query['post_processing'] = []
    if _truthy(series) and _truthy(x_column) and _truthy(value_column):
        shared = _shared_options(form_data, x_column)
        recent, points = parse_number(form_data.get('recent_points')), parse_number(form_data.get('trend_points'))
        options: JsonDict = {'series': column_label(series), 'value': column_label(value_column), 'x': shared['x']}
        options.update({key: shared[key] for key in ('baseline', 'exclude') if key in shared})
        options.update({option: column_label(column) for option, column in optional.items() if _truthy(column)})
        if recent is not None and recent >= 1:
            options['recent'] = math.trunc(recent)
        if points is not None and points >= 2:
            options['points'] = math.trunc(points)
        options.update(x_rules=checked_rules(form_data, 'x'), mr_rules=checked_rules(form_data, 'mr', [1]))
        query['post_processing'] = [_rule('spc_overview', options)]
    return query


CHARTS: Dict[str, Callable[[JsonDict, JsonDict], JsonDict]] = {
    'spc_xmr': _xmr, 'spc_xbar_r': _xbar_r, 'spc_xbar_s': _xbar_s, 'spc_p': _p, 'spc_overview': _overview}


# --- Superset's buildQueryContext ----------------------------------------------------------------------------------

def _convert_filter(adhoc: JsonDict) -> JsonDict:
    clause = {'col': adhoc.get('subject'), 'op': adhoc.get('operator')}
    if adhoc.get('operator') not in UNARY_OPERATORS and 'comparator' in adhoc:
        clause['val'] = adhoc['comparator']
    return clause


def _sanitize_clause(clause: str) -> str:
    return f'({clause}\n)' if '--' in clause else f'({clause})'


def _filters_and_extras(form_data: JsonDict) -> Tuple[List[JsonDict], JsonDict]:
    '''extractExtras and processFilters: adhoc filters become filters (SIMPLE WHERE) and extras (free-form SQL).'''
    extras: JsonDict = {}
    if 'time_grain_sqla' in form_data:
        extras['time_grain_sqla'] = form_data['time_grain_sqla']
    filters: List[JsonDict] = []
    where = [form_data['where']] if _truthy(form_data.get('where')) else []
    having: List[str] = []
    for adhoc in form_data.get('adhoc_filters') or []:
        if adhoc.get('expressionType') == 'SIMPLE':
            if adhoc.get('clause') == 'WHERE':
                filters.append(_convert_filter(adhoc))
        elif adhoc.get('clause') == 'WHERE':
            where.append(adhoc.get('sqlExpression'))
        else:
            having.append(adhoc.get('sqlExpression'))
    extras['having'] = ' AND '.join(_sanitize_clause(clause) for clause in having)
    extras['where'] = ' AND '.join(_sanitize_clause(clause) for clause in where)
    return filters, extras



def _limits(form_data: JsonDict) -> JsonDict:
    '''The row and series limits of buildQueryObject (a limit that is not a number is left out).'''
    limits: JsonDict = {}
    for key in ('row_limit', 'row_offset'):
        value = form_data.get(key)
        if value is not None and not math.isnan(_js_number(value)):
            limits[key] = _plain(_js_number(value))
    if 'series_columns' in form_data:
        limits['series_columns'] = form_data['series_columns']
    limit = form_data.get('limit')
    if form_data.get('series_limit') is not None:
        limits['series_limit'] = form_data['series_limit']
    elif limit is not None:
        number = _js_number(limit)
        limits['series_limit'] = None if math.isnan(number) else _plain(number)
    else:
        limits['series_limit'] = 0
    limit_metric = form_data.get('series_limit_metric')
    if not _is_query_form_metric(limit_metric):
        limit_metric = form_data.get('timeseries_limit_metric')
    if limit_metric is not None:
        limits['series_limit_metric'] = limit_metric
    return limits


def _base_query(form_data: JsonDict) -> JsonDict:
    '''buildQueryObject for a saved chart's form data (no extra_form_data).'''
    filters, extras = _filters_and_extras(form_data)
    query: JsonDict = {}
    for key in ('time_range', 'since', 'until'):
        if _truthy(form_data.get(key)):
            query[key] = form_data[key]
    # extractExtras: granularity || granularity_sqla, kept even when that is null
    if _truthy(form_data.get('granularity')):
        query['granularity'] = form_data['granularity']
    elif 'granularity_sqla' in form_data:
        query['granularity'] = form_data['granularity_sqla']
    query.update(filters=filters, extras=extras, applied_time_extras={}, columns=[], metrics=[], orderby=[],
                 annotation_layers=form_data.get('annotation_layers', []))
    query.update(_limits(form_data))
    others = form_data.get('group_others_when_limit_reached')
    query['group_others_when_limit_reached'] = False if others is None else others
    query['order_desc'] = form_data.get('order_desc', True)
    url_params = form_data.get('url_params', MISSING)
    url_params = {} if url_params is MISSING else url_params
    if _truthy(url_params):
        query['url_params'] = url_params
    query['custom_params'] = form_data.get('custom_params', {})
    query['custom_form_data'] = {}
    return query


def _is_query_form_metric(metric: Any) -> bool:
    return isinstance(metric, str) or (isinstance(metric, dict) and metric.get('expressionType') in ('SIMPLE', 'SQL'))


def _is_x_axis(column: Any, x_axis: Any) -> bool:
    '''The x-axis column as the query selects it: the same dataset column, or a custom column with its SQL.'''
    if _is_physical(column) and _is_physical(x_axis):
        return column == x_axis
    return _is_adhoc(column) and _is_adhoc(x_axis) and column['sqlExpression'] == x_axis['sqlExpression']


def _normalize_time_column(form_data: JsonDict, query: JsonDict) -> JsonDict:
    '''normalizeTimeColumn: the x-axis column, when the query selects it as is, becomes the BASE_AXIS column.'''
    x_axis = form_data.get('x_axis')
    if not _is_query_form_column(x_axis):
        return query
    columns = query.get('columns')
    if not isinstance(columns, list):
        return query
    for index, column in enumerate(columns):
        if _is_x_axis(column, x_axis):
            grain = query.get('extras', {}).get('time_grain_sqla', MISSING)
            normalized: JsonDict = {} if grain is MISSING else {'timeGrain': grain}
            normalized['columnType'] = 'BASE_AXIS'
            if _is_adhoc(column):
                normalized.update(column)
            else:
                normalized.update(sqlExpression=x_axis, label=x_axis, expressionType='SQL', isColumnReference=True)
            query = {key: value for key, value in query.items() if key != 'is_timeseries'}
            query['columns'] = [*columns[:index], normalized, *columns[index + 1:]]
            return query
    return query


def build(form_data: JsonDict, dataset_id: Optional[int] = None) -> JsonDict:
    '''
    The query context that Explore saves with an SPC chart (the JSON of `Slice.query_context`), from its form data
    (`Slice.params`). `dataset_id` sets the form data's `datasource` ("<id>__table"); without it the form data must
    have one. Raises ValueError for a viz type that is not an SPC chart, or for dashboard-only form data.
    '''
    viz_type = form_data.get('viz_type')
    if viz_type not in CHARTS:
        raise ValueError(f'viz_type must be one of {list(VIZ_TYPES)}; got {viz_type!r}')
    if form_data.get('extra_form_data') or form_data.get('extra_filters'):
        raise ValueError('extra_form_data and extra_filters are not supported: a saved chart has none')
    if dataset_id is not None:
        form_data = {**form_data, 'datasource': f'{int(dataset_id)}__table'}
    datasource = form_data.get('datasource')
    if not isinstance(datasource, str) or '__' not in datasource:
        raise ValueError(f'the form data needs a datasource such as "12__table", or give dataset_id; got {datasource!r}')
    identifier, kind = datasource.split('__')[:2]
    if kind != 'table':
        raise ValueError(f'only table datasources are supported; got {datasource!r}')
    # as Explore's save: the form data of the query context also has these
    form_data = {**form_data, 'force': False, 'result_format': 'json', 'result_type': 'full'}
    query = CHARTS[viz_type](form_data, _base_query(form_data))
    query = _normalize_time_column(form_data, query)
    return {
        'datasource': {'id': int(identifier), 'type': 'table'},
        'force': False,
        'queries': [query],
        'form_data': form_data,
        'result_format': 'json',
        'result_type': 'full',
    }


__all__ = ['VIZ_TYPES', 'build', 'column_label', 'metric_label']
