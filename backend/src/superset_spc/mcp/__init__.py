'''
MCP tools for SPC charts, for Superset's MCP service: create_spc_chart, update_spc_chart and get_spc_chart_schema.

Superset loads them as an extension: the bundle in superset_spc/extension (EXTENSION_DIR) has an entrypoint
that calls `register()`. `forms` (the form data models) needs only pydantic; `tools` needs Superset and fastmcp.
'''
import importlib.util
import inspect
import logging
from pathlib import Path

logger = logging.getLogger(__name__)

EXTENSION_DIR = str(Path(__file__).resolve().parent.parent / 'extension')
'''The extension bundle (a directory with dist/manifest.json): add it to LOCAL_EXTENSIONS in superset_config.py.'''

TOOLS = ('create_spc_chart', 'update_spc_chart', 'get_spc_chart_schema')


def description(function) -> str:
    '''A tool's description from its docstring, without the indentation. MCP clients may see only the first 300
    characters (Superset's tool search cuts them), so the first paragraph says what matters.'''
    return inspect.cleandoc(function.__doc__ or '')


def register() -> list[str]:
    '''
    Register the tools with Superset's MCP service, under the extension being loaded (the tool names get its prefix).
    Returns the names registered: none when fastmcp is not installed, because Superset then keeps the stub decorator
    that raises NotImplementedError.
    '''
    if importlib.util.find_spec('fastmcp') is None:
        logger.info('superset-spc: fastmcp is not installed, no MCP tools')
        return []
    # pylint: disable=import-outside-toplevel
    from superset_core.mcp import decorators  # pylint: disable=import-error
    if decorators.tool.__module__ == decorators.__name__:
        logger.info('superset-spc: the MCP tool decorator is not initialized, no MCP tools')
        return []
    from superset_spc.mcp import tools

    read_only = decorators.ToolAnnotations(title='Get SPC chart schema', readOnlyHint=True, destructiveHint=False,
                                           openWorldHint=False)
    create = decorators.ToolAnnotations(title='Create SPC chart', readOnlyHint=False, destructiveHint=False,
                                        idempotentHint=False, openWorldHint=False)
    update = decorators.ToolAnnotations(title='Update SPC chart', readOnlyHint=False, destructiveHint=True,
                                        idempotentHint=False, openWorldHint=False)
    for function, tags, annotations in ((tools.create_spc_chart, ['mutate'], create),
                                        (tools.update_spc_chart, ['mutate'], update),
                                        (tools.get_spc_chart_schema, ['discovery'], read_only)):
        decorators.tool(tags=tags, class_permission_name='Chart', annotations=annotations,
                        description=description(function))(function)
    return list(TOOLS)
