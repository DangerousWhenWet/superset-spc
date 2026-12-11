'''
Superset configuration additions for local development: register the SPC post-processing operations.

Superset's dev config imports this module (mounted at /app/pythonpath) and silently falls back to its defaults if the
import raises ImportError, so a missing superset_spc is caught here and logged loudly instead.
'''
import logging

try:
    from superset_spc import OPERATIONS as _SPC_OPERATIONS
except ImportError as exc:
    logging.getLogger(__name__).error('superset-spc: could not import superset_spc, SPC charts will not work: %s', exc)
    _SPC_OPERATIONS = []

EXTRA_PANDAS_POSTPROCESSING_OPS = [*_SPC_OPERATIONS]

# The MCP tools for SPC charts, as a local extension (extensions are on in Superset's dev config). The MCP server
# (`dev/compose.sh --profile mcp up -d`) runs the tools as the dev user admin: never set MCP_DEV_USERNAME in production.
try:
    from superset_spc.mcp import EXTENSION_DIR as _SPC_EXTENSION
except ImportError:
    _SPC_EXTENSION = None
LOCAL_EXTENSIONS = [_SPC_EXTENSION] if _SPC_EXTENSION else []
MCP_DEV_USERNAME = 'admin'
