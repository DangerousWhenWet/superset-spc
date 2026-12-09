'''
Register the SPC chart plugins in a Superset frontend source tree (idempotent).

Superset's frontend only knows the chart plugins listed in its package.json and instantiated in MainPreset.ts. Given the
`superset-frontend` directory, with this repo's frontend/ placed (or mounted) at plugins/plugin-chart-spc, this script
makes those two edits:
    1. package.json: a `file:` dependency on plugins/plugin-chart-spc
    2. MainPreset.ts: import the plugins and register them under the `spc_xmr`, `spc_xbar_r`, `spc_xbar_s`, `spc_p`
       and `spc_overview` viz types
The caller then brings package-lock.json up to date (`npm install --package-lock-only`), since `npm ci` refuses a
lockfile that does not match package.json. It exits with status 0 whether or not anything changed, and prints which.

Usage:  python3 deploy/register_plugins.py <path to superset-frontend>
Used by the Docker image build (deploy/Dockerfile) and by the dev environment (dev/patch_superset.py).
'''
import json
import pathlib as pl
import re
import sys

PACKAGE = '@superset-ui/plugin-chart-spc'
PACKAGE_DIR = 'file:./plugins/plugin-chart-spc'
PLUGINS = {'spc_xmr': 'SpcXmrChartPlugin', 'spc_xbar_r': 'SpcXbarRChartPlugin', 'spc_xbar_s': 'SpcXbarSChartPlugin',
           'spc_p': 'SpcPChartPlugin', 'spc_overview': 'SpcOverviewChartPlugin'}
PRESET_IMPORT = f"import {{ {', '.join(PLUGINS.values())} }} from '{PACKAGE}';\n"
PRESET_REGISTRATION = ''.join(f"        new {plugin}().configure({{ key: '{key}' }}),\n" for key, plugin in PLUGINS.items())
# what earlier versions of this script added (fewer plugins), replaced on re-run
OLD_PRESET_LINES = re.compile(rf"^import {{ [\w, ]+ }} from '{re.escape(PACKAGE)}';\n"
                              r"|^        new Spc\w+ChartPlugin\(\)\.configure\(\{ key: 'spc_\w+' \}\),\n", re.MULTILINE)
# Superset code the additions are placed next to
IMPORT_ANCHOR = "import TimeTableChartPlugin from '../TimeTable';\n"
REGISTRATION_ANCHOR = '        ...experimentalPlugins,\n'


def patch_package_json(frontend: pl.Path) -> bool:
    '''Add the plugin package as a local dependency, keeping npm's formatting and alphabetical order.'''
    path = frontend / 'package.json'
    package = json.loads(path.read_text())
    if package['dependencies'].get(PACKAGE) == PACKAGE_DIR:
        return False
    package['dependencies'][PACKAGE] = PACKAGE_DIR
    package['dependencies'] = dict(sorted(package['dependencies'].items()))
    path.write_text(json.dumps(package, indent=2, ensure_ascii=False) + '\n')
    return True


def patch_preset(frontend: pl.Path) -> bool:
    '''Import and register the plugins in MainPreset.ts next to Superset's own plugins.'''
    preset = frontend / 'src' / 'visualizations' / 'presets' / 'MainPreset.ts'
    text = preset.read_text()
    if PRESET_IMPORT in text and PRESET_REGISTRATION in text:
        return False
    text = OLD_PRESET_LINES.sub('', text)
    for anchor, addition, after in ((IMPORT_ANCHOR, PRESET_IMPORT, True),
                                    (REGISTRATION_ANCHOR, PRESET_REGISTRATION, False)):
        if addition in text:
            continue
        if text.count(anchor) != 1:
            sys.exit(f'MainPreset.ts has changed upstream: anchor {anchor.strip()!r} not found exactly once')
        text = text.replace(anchor, anchor + addition if after else addition + anchor)
    preset.write_text(text)
    return True


def patch(frontend: pl.Path) -> bool:
    '''Both edits; True if package.json changed (so the lockfile needs updating).'''
    dependency_added = patch_package_json(frontend)
    preset_changed = patch_preset(frontend)
    print('Superset frontend patched for the SPC chart plugins' if dependency_added or preset_changed
          else 'Superset frontend already patched')
    return dependency_added


if __name__ == '__main__':
    if len(sys.argv) != 2 or not pl.Path(sys.argv[1], 'package.json').is_file():
        sys.exit(__doc__)
    FRONTEND = pl.Path(sys.argv[1])
    if not (FRONTEND / 'plugins' / 'plugin-chart-spc' / 'package.json').is_file():
        sys.exit(f'{FRONTEND}/plugins/plugin-chart-spc is missing: copy superset-spc/frontend there first')
    patch(FRONTEND)
