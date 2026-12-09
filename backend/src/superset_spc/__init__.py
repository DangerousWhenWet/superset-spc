'''
Superset post-processing operations for SPC charts.

Register them in superset_config.py:

    from superset_spc import OPERATIONS
    EXTRA_PANDAS_POSTPROCESSING_OPS = [*OPERATIONS]
'''
from superset_spc.operations import spc_p, spc_xbar_r, spc_xbar_s, spc_xmr
from superset_spc.overview import spc_overview

__version__ = '0.2.0.dev0'

OPERATIONS = [spc_xmr, spc_xbar_r, spc_xbar_s, spc_p, spc_overview]

__all__ = ['OPERATIONS', 'spc_overview', 'spc_p', 'spc_xbar_r', 'spc_xbar_s', 'spc_xmr']
