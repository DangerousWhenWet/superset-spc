'''
MCP tools that create and edit SPC charts. Superset registers them when it loads the superset-spc extension (see
superset_spc.mcp.register); their names get the prefix `extensions.superset-spc.charts.`.

The tools save the same chart that Explore saves: the form data as the chart's params, and the query context that
`superset_spc.query_context.build` makes from it, so `get_chart_data` and dashboards run the SPC operations. They check
the form data against the chart's controls and the dataset's columns, and run the query before they save, so a chart
that cannot run is not saved.

Permissions are those of Superset's own generate_chart and update_chart: can_write on Chart, access to the dataset,
and for an update, editorship of the chart (Superset's chart commands check both).
'''
# pylint: disable=import-error  # Superset and fastmcp are installed where Superset runs, not in this venv
from typing import Any, Literal

from fastmcp import Context
from pydantic import BaseModel, Field, ValidationError

from superset.commands.chart.create import CreateChartCommand
from superset.commands.chart.exceptions import ChartForbiddenError, ChartInvalidError
from superset.commands.chart.update import UpdateChartCommand
from superset.commands.exceptions import CommandException
from superset.daos.chart import ChartDAO
from superset.daos.dataset import DatasetDAO
from superset.exceptions import OAuth2Error, OAuth2RedirectError, SupersetException, SupersetSecurityException
from superset.extensions import event_logger
from superset.mcp_service.auth import has_dataset_access
from superset.mcp_service.utils.url_utils import get_superset_base_url
from superset.utils import json

from superset_spc.mcp.forms import FORMS, VizType, error_text, form_class, merge, missing_references, summarize
from superset_spc.query_context import build


ErrorType = Literal['InvalidFormData', 'NotFound', 'Forbidden', 'QueryFailed', 'SaveFailed']


class CreateSpcChartRequest(BaseModel):
    '''Create an SPC chart.'''
    dataset_id: int | str = Field(description='The dataset: its id or uuid')
    chart_name: str = Field(min_length=1, description='The chart title')
    viz_type: VizType = Field(
        description='spc_xmr: XmR (individuals) of one value per row; spc_xbar_r / spc_xbar_s: subgroup averages '
                    'with ranges / standard deviations; spc_p: proportion nonconforming per subgroup; spc_overview: '
                    'a table with one XmR status row per series (e.g. each measurement)')
    form_data: dict[str, Any] = Field(
        description='The chart controls. Required: spc_xmr x_column, value_column; spc_xbar_r and spc_xbar_s x_axis, '
                    'value_column; spc_p x_axis, nonconforming_metric, inspected_metric; spc_overview series_column, '
                    'x_column, value_column. Filter to one process stream with adhoc_filters, e.g. [{"expressionType": '
                    '"SIMPLE", "subject": "measurement", "operator": "==", "comparator": "thickness"}]. Get all fields '
                    'with get_spc_chart_schema')
    run_query: bool = Field(True, description='Run the chart query first; a chart whose query fails is not saved')


class UpdateSpcChartRequest(BaseModel):
    '''Change an SPC chart.'''
    chart_id: int | str = Field(description='The chart: its id or uuid')
    form_data: dict[str, Any] = Field(
        default_factory=dict, description='The controls to change; null removes a control (back to its default). '
                                          'Other controls keep their values. viz_type cannot change')
    chart_name: str | None = Field(None, min_length=1, description='A new title')
    run_query: bool = Field(True, description='Run the chart query first; a change whose query fails is not saved')


class GetSpcChartSchemaRequest(BaseModel):
    '''The controls of an SPC chart type.'''
    viz_type: VizType


class SpcChartResponse(BaseModel):
    '''The saved chart, or why it was not saved.'''
    chart_id: int | None = None
    uuid: str | None = None
    chart_name: str | None = None
    viz_type: str | None = None
    explore_url: str | None = Field(None, description='Open the chart in Explore')
    form_data: dict[str, Any] | None = Field(None, description='The saved controls')
    summary: dict[str, Any] | None = Field(
        None, description='From the chart query: points, the latest control limits, points with signals; for the '
                          'overview, the status of each series')
    warnings: list[str] = Field(default_factory=list)
    error: str | None = None
    error_type: ErrorType | None = None


class SpcChartSchemaResponse(BaseModel):
    '''The JSON schema of the form_data of one SPC chart type.'''
    viz_type: str
    description: str
    json_schema: dict[str, Any]


class _Refused(Exception):
    '''A request the tool answers with an error response.'''

    def __init__(self, error_type: ErrorType, message: str):
        super().__init__(message)
        self.error_type = error_type


def _dataset(dataset_id: int | str) -> Any:
    '''The dataset by id or uuid, if the user may access it.'''
    dataset = DatasetDAO.find_by_id_or_uuid(str(dataset_id))
    if dataset is None or not has_dataset_access(dataset):
        raise _Refused('NotFound', f'no dataset {dataset_id!r}, or no access to it')
    return dataset


def _chart(chart_id: int | str) -> Any:
    '''The chart by id or uuid (Superset's chart filter applies), if it is an SPC chart.'''
    chart = ChartDAO.find_by_id_or_uuid(str(chart_id))
    if chart is None:
        raise _Refused('NotFound', f'no chart {chart_id!r}, or no access to it')
    if chart.viz_type not in FORMS:
        raise _Refused('InvalidFormData', f'chart {chart_id!r} is a {chart.viz_type} chart, not an SPC chart')
    return chart


def _check_references(form_data: dict[str, Any], dataset: Any) -> None:
    problems = missing_references(form_data, dataset.column_names,
                                  [metric.metric_name for metric in dataset.metrics])
    if problems:
        raise _Refused('InvalidFormData', '; '.join(problems))


def _run(query_context: dict[str, Any], form_data: dict[str, Any]) -> tuple[dict[str, Any], list[str]]:
    '''Run the chart query as the user; its summary and warnings. _Refused when it fails.'''
    # pylint: disable=import-outside-toplevel
    from marshmallow import ValidationError as SchemaError

    from superset.charts.data.form_data import set_query_context_form_data
    from superset.charts.schemas import ChartDataQueryContextSchema
    from superset.commands.chart.data.get_data_command import ChartDataCommand
    try:
        context = ChartDataQueryContextSchema().load(query_context)
        set_query_context_form_data(context, query_context['datasource']['id'], 'table')
        command = ChartDataCommand(context)
        command.validate()
        result = command.run()
    except SchemaError as exc:
        raise _Refused('InvalidFormData', f'the query context is not valid: {exc.messages}') from exc
    except (OAuth2RedirectError, OAuth2Error):
        raise  # the MCP service starts the database's OAuth flow
    except SupersetSecurityException as exc:
        raise _Refused('Forbidden', f'no access to the data of the chart: {exc.message}') from exc
    except (CommandException, SupersetException) as exc:  # e.g. SQL that does not parse, a missing column
        raise _Refused('QueryFailed', f'the chart query failed: {exc.message}') from exc
    query = result['queries'][0]
    if query.get('error'):
        raise _Refused('QueryFailed', f"the chart query failed: {query['error']}")
    rows = query.get('data') or []
    warnings = [] if rows else ['the query returned no rows: check the filters']
    # through Superset's JSON encoder: numpy numbers and timestamps become JSON values, NaN null
    return json.loads(json.dumps(summarize(form_data, rows))), warnings


def _response(chart: Any, form_data: dict[str, Any], summary: dict[str, Any] | None,
              warnings: list[str]) -> SpcChartResponse:
    return SpcChartResponse(chart_id=chart.id, uuid=str(chart.uuid) if chart.uuid else None,
                            chart_name=chart.slice_name, viz_type=chart.viz_type,
                            explore_url=f'{get_superset_base_url()}/explore/?slice_id={chart.id}',
                            form_data=form_data, summary=summary, warnings=warnings)


def _refused(exc: Exception) -> SpcChartResponse:
    if isinstance(exc, _Refused):
        return SpcChartResponse(error=str(exc), error_type=exc.error_type)
    if isinstance(exc, ChartForbiddenError):
        return SpcChartResponse(error='only an editor of the chart can change it', error_type='Forbidden')
    if isinstance(exc, ChartInvalidError):
        return SpcChartResponse(error=f'the chart is not valid: {exc.normalized_messages()}',
                                error_type='InvalidFormData')
    return SpcChartResponse(error=f'the chart was not saved: {exc}', error_type='SaveFailed')


async def create_spc_chart(request: CreateSpcChartRequest, ctx: Context) -> SpcChartResponse:
    '''
    Create an SPC (statistical process control) chart: XmR, X-bar/R, X-bar/S, p or SPC Overview, with control limits
    and rule signals. For control charts use this, not generate_chart (its charts lack the SPC query). Fields:
    get_spc_chart_schema. Returns the chart id, Explore URL, limits and signals.

    The query runs before the chart is saved; a chart whose query fails, or that names columns the dataset does not
    have, is not saved.
    '''
    await ctx.info(f'Creating SPC chart: viz_type={request.viz_type} dataset_id={request.dataset_id}')
    try:
        form = form_class(request.viz_type).model_validate({**request.form_data, 'viz_type': request.viz_type})
        with event_logger.log_context(action='mcp.create_spc_chart.validation'):
            dataset = _dataset(request.dataset_id)
            form_data = {'datasource': f'{dataset.id}__table', **form.form_data()}
            _check_references(form_data, dataset)
            query_context = build(form_data, dataset.id)
        summary, warnings = None, []
        if request.run_query:
            with event_logger.log_context(action='mcp.create_spc_chart.query'):
                summary, warnings = _run(query_context, form_data)
        with event_logger.log_context(action='mcp.create_spc_chart.db_write'):
            chart = CreateChartCommand({
                'slice_name': request.chart_name, 'viz_type': request.viz_type, 'datasource_id': dataset.id,
                'datasource_type': 'table', 'params': json.dumps(form_data),
                'query_context': json.dumps(query_context), 'query_context_generation': True,
            }).run()
    except ValidationError as exc:
        await ctx.warning(f'Invalid form data: {error_text(exc)}')
        return SpcChartResponse(error=error_text(exc), error_type='InvalidFormData')
    except (_Refused, CommandException) as exc:
        await ctx.warning(f'SPC chart not created: {exc}')
        return _refused(exc)
    await ctx.info(f'Created SPC chart {chart.id}')
    return _response(chart, form_data, summary, warnings)


async def update_spc_chart(request: UpdateSpcChartRequest, ctx: Context) -> SpcChartResponse:
    '''
    Change an SPC control chart (viz_type spc_xmr, spc_xbar_r, spc_xbar_s, spc_p, spc_overview): its baseline,
    known limits, spec limits, filters or title. For SPC charts use this, not update_chart. Give only the controls to change; null
    resets one. Returns the new limits and signals.

    Only an editor of the chart can change it. The change is saved with its query context, as Explore saves it.
    '''
    await ctx.info(f'Updating SPC chart {request.chart_id}: {sorted(request.form_data)}')
    try:
        with event_logger.log_context(action='mcp.update_spc_chart.validation'):
            chart = _chart(request.chart_id)
            dataset = _dataset(chart.datasource_id)
            form_data = merge(json.loads(chart.params or '{}'), request.form_data)
            form_data['datasource'] = f'{dataset.id}__table'
            _check_references(form_data, dataset)
            query_context = build(form_data, dataset.id)
        summary, warnings = None, []
        if request.run_query:
            with event_logger.log_context(action='mcp.update_spc_chart.query'):
                summary, warnings = _run(query_context, form_data)
        properties = {'params': json.dumps(form_data), 'query_context': json.dumps(query_context),
                      'query_context_generation': True}
        if request.chart_name:
            properties['slice_name'] = request.chart_name
        with event_logger.log_context(action='mcp.update_spc_chart.db_write'):
            chart = UpdateChartCommand(chart.id, properties).run()
    except ValueError as exc:  # merge: unknown fields, a changed viz_type, invalid form data
        await ctx.warning(f'Invalid form data: {exc}')
        return SpcChartResponse(error=str(exc), error_type='InvalidFormData')
    except (_Refused, CommandException) as exc:
        await ctx.warning(f'SPC chart not updated: {exc}')
        return _refused(exc)
    await ctx.info(f'Updated SPC chart {chart.id}')
    return _response(chart, form_data, summary, warnings)


async def get_spc_chart_schema(request: GetSpcChartSchemaRequest, ctx: Context) -> SpcChartSchemaResponse:
    '''
    The form_data fields of an SPC control chart type (spc_xmr, spc_xbar_r, spc_xbar_s, spc_p, spc_overview) for
    create_spc_chart and update_spc_chart, as a JSON schema: names, types, defaults and descriptions.
    '''
    await ctx.debug(f'SPC chart schema: viz_type={request.viz_type}')
    form = form_class(request.viz_type)
    return SpcChartSchemaResponse(viz_type=request.viz_type, description=(form.__doc__ or '').strip(),
                                  json_schema=form.model_json_schema())
