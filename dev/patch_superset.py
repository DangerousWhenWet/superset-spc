'''
Register the SPC chart plugins in the local Superset checkout (idempotent): deploy/register_plugins.py's edits to
package.json and MainPreset.ts, plus package-lock.json regenerated inside the node container, so that the container's
`npm ci` accepts the new workspace package. compose-spc.yml mounts ../frontend at plugins/plugin-chart-spc.

Run once after cloning Superset (dev/compose.sh clones it):  python3 dev/patch_superset.py
Undo:  git -C superset checkout -- superset-frontend/package.json superset-frontend/package-lock.json \\
           superset-frontend/src/visualizations/presets/MainPreset.ts
'''
import pathlib as pl
import subprocess
import sys

DEV = pl.Path(__file__).parent
FRONTEND = DEV.parent / 'superset' / 'superset-frontend'
sys.path.insert(0, str(DEV.parent / 'deploy'))
from register_plugins import patch  # pylint: disable=wrong-import-position,import-error  # shared with the image build


def regenerate_lockfile() -> None:
    '''Update package-lock.json for the new workspace package, inside the node container (Superset's Node/npm).'''
    script = 'cd /app/superset-frontend && npm install --package-lock-only --ignore-scripts --no-audit --no-fund'
    subprocess.run([str(DEV / 'compose.sh'), 'run', '--rm', '--no-deps', '--entrypoint', 'bash', 'superset-node-light',
                    '-c', script], check=True)


if __name__ == '__main__':
    if not FRONTEND.is_dir():
        sys.exit(f'{FRONTEND} not found; run dev/compose.sh once to clone Superset')
    if patch(FRONTEND):
        regenerate_lockfile()
