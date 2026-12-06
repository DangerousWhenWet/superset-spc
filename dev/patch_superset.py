'''
Register the SPC chart plugins in the local Superset checkout (idempotent).

Superset's frontend only knows the chart plugins listed in its package.json and instantiated in MainPreset.ts, and the
dev container installs from the lockfile with `npm ci`. This script makes the three matching edits to superset/:
    1. package.json: a `file:` dependency on plugins/plugin-chart-spc (where compose-spc.yml mounts ../frontend)
    2. MainPreset.ts: import the plugins and register them under the `spc_xmr`, `spc_xbar_r` and `spc_p` viz types
    3. package-lock.json: regenerated inside the node container, so `npm ci` accepts the new workspace package

Run once after cloning Superset (dev/compose.sh clones it):  python3 dev/patch_superset.py
Undo:  git -C superset checkout -- superset-frontend/package.json superset-frontend/package-lock.json \\
           superset-frontend/src/visualizations/presets/MainPreset.ts
'''
import json
import pathlib as pl
import subprocess
import sys

DEV = pl.Path(__file__).parent
FRONTEND = DEV.parent / 'superset' / 'superset-frontend'
PACKAGE = '@superset-ui/plugin-chart-spc'
PACKAGE_DIR = 'file:./plugins/plugin-chart-spc'
PRESET = FRONTEND / 'src' / 'visualizations' / 'presets' / 'MainPreset.ts'
PLUGINS = {'spc_xmr': 'SpcXmrChartPlugin', 'spc_xbar_r': 'SpcXbarRChartPlugin', 'spc_p': 'SpcPChartPlugin'}
PRESET_IMPORT = f"import {{ {', '.join(PLUGINS.values())} }} from '{PACKAGE}';\n"
PRESET_REGISTRATION = ''.join(f"        new {plugin}().configure({{ key: '{key}' }}),\n" for key, plugin in PLUGINS.items())
# what earlier versions of this script added, replaced on re-run
OLD_PRESET_LINES = (f"import {{ SpcXmrChartPlugin }} from '{PACKAGE}';\n",
                    "        new SpcXmrChartPlugin().configure({ key: 'spc_xmr' }),\n")


def patch_package_json() -> bool:
    '''Add the plugin as a local dependency, keeping npm's formatting and alphabetical order.'''
    path = FRONTEND / 'package.json'
    package = json.loads(path.read_text())
    if package['dependencies'].get(PACKAGE) == PACKAGE_DIR:
        return False
    package['dependencies'][PACKAGE] = PACKAGE_DIR
    package['dependencies'] = dict(sorted(package['dependencies'].items()))
    path.write_text(json.dumps(package, indent=2, ensure_ascii=False) + '\n')
    return True


def patch_preset() -> bool:
    '''Import and register the plugins in MainPreset.ts next to Superset's own plugins.'''
    text = PRESET.read_text()
    if PRESET_IMPORT in text and PRESET_REGISTRATION in text:
        return False
    for line in OLD_PRESET_LINES:
        text = text.replace(line, '')
    for anchor, addition, after in (("import TimeTableChartPlugin from '../TimeTable';\n", PRESET_IMPORT, True),
                                    ('        ...experimentalPlugins,\n', PRESET_REGISTRATION, False)):
        if addition in text:
            continue
        if text.count(anchor) != 1:
            sys.exit(f'MainPreset.ts has changed upstream: anchor {anchor.strip()!r} not found exactly once')
        text = text.replace(anchor, anchor + addition if after else addition + anchor)
    PRESET.write_text(text)
    return True


def regenerate_lockfile() -> None:
    '''Update package-lock.json for the new workspace package, inside the node container (Superset's Node/npm).'''
    script = 'cd /app/superset-frontend && npm install --package-lock-only --ignore-scripts --no-audit --no-fund'
    subprocess.run([str(DEV / 'compose.sh'), 'run', '--rm', '--no-deps', '--entrypoint', 'bash', 'superset-node-light',
                    '-c', script], check=True)


if __name__ == '__main__':
    if not FRONTEND.is_dir():
        sys.exit(f'{FRONTEND} not found; run dev/compose.sh once to clone Superset')
    dependency_added = patch_package_json()
    changed = patch_preset() or dependency_added
    if dependency_added:
        regenerate_lockfile()
    print('Superset checkout patched for the SPC chart plugins' if changed else 'Superset checkout already patched')
