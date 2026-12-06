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
