'''
Entrypoint of the superset-spc extension. Superset imports it while it loads the extension; it registers the MCP tools
of the installed superset-spc package (superset_spc.mcp), which get the extension's prefix. The code is in the
package, so this bundle stays the same between versions.
'''
from superset_spc.mcp import register

register()
