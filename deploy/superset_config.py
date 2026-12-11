'''
Example Superset configuration for the SPC image (deploy/compose.yml mounts it at /app/pythonpath/superset_config.py).

Only the last block is SPC-specific: copy it into your own superset_config.py. The rest is the minimum to run Superset.
'''
import os

SECRET_KEY = os.environ['SUPERSET_SECRET_KEY']
SQLALCHEMY_DATABASE_URI = os.environ['SUPERSET_DATABASE_URI']

# --- SPC charts -------------------------------------------------------------------------------------------------------
# Register the operations the XmR, X-bar/R and p charts query.
from superset_spc import OPERATIONS as SPC_OPERATIONS  # pylint: disable=wrong-import-position

EXTRA_PANDAS_POSTPROCESSING_OPS = [*SPC_OPERATIONS]

# Optional: the MCP tools for SPC charts (create_spc_chart, update_spc_chart, get_spc_chart_schema), for Superset's MCP
# service (`superset mcp run`, with this configuration too). Refer to "MCP tools" in the README.
# from superset_spc.mcp import EXTENSION_DIR as SPC_EXTENSION
# FEATURE_FLAGS = {'ENABLE_EXTENSIONS': True}
# LOCAL_EXTENSIONS = [SPC_EXTENSION]
