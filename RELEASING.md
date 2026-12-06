# Releasing superset-spc

What gets released: the backend, as the `superset-spc` package on PyPI, and a `vX.Y.Z` tag on GitHub for the whole
repo. The frontend plugin is not published anywhere (it is compiled into Superset from source, see the README), but
it shares the version: keep `frontend/package.json` in step.

Release [spc-core](https://github.com/DangerousWhenWet/spc/blob/main/RELEASING.md) first when this release needs a
new spc-core, and widen the `spc-core` requirement in `backend/pyproject.toml` if it is a new minor version (0.x
minor versions may break the API, hence the `<0.2`-style upper bound).

spc-core's RELEASING.md explains wheels, sdists, twine and API tokens, and the one-time setup (accounts, `~/.pypirc`,
the `~/.venvs/release` tool virtualenv) is the same for both packages. PyPI never accepts the same version twice, so
rehearse on TestPyPI first.

## Each release

1. **Prepare** on a branch: set `__version__` in `backend/src/superset_spc/__init__.py` and `version` in
   `frontend/package.json`, date the version's CHANGELOG.md entry, and update the image tag default in
   `deploy/compose.yml`. Merge into main on Gitea.

2. **Tag** the merge commit on main and push the tag to Gitea:

   ```bash
   git checkout main && git pull
   git tag -a v0.1.0 -m "superset-spc 0.1.0"
   git push origin v0.1.0
   ```

3. **Build** the backend from a fresh clone of the tag:

   ```bash
   rm -rf /tmp/superset-spc-release
   git clone --branch v0.1.0 --depth 1 "$(git remote get-url origin)" /tmp/superset-spc-release
   cd /tmp/superset-spc-release/backend
   ~/.venvs/release/bin/python -m build
   ~/.venvs/release/bin/twine check dist/*
   ```

4. **Check** the built files: the sdist's tests against the installed wheel, with Superset's own pandas/numpy pins on
   each Python Superset supports, and with the lowest declared versions. From the clone's root:

   ```bash
   dev/check_dist.sh                                       # spc-core from PyPI
   SPC_CORE_DIST=/tmp/spc-release/dist dev/check_dist.sh   # or spc-core built by its RELEASING.md, not yet on PyPI
   ```

5. **Push to GitHub**, so the links on the PyPI page resolve (there is no `github` remote here; pushes are explicit):

   ```bash
   git push git@github.com:DangerousWhenWet/superset-spc.git main v0.1.0
   ```

6. **Rehearse on TestPyPI**, then install from it in a clean virtualenv (dependencies, spc-core included, come from
   the real PyPI unless the same spc-core version is on TestPyPI too):

   ```bash
   ~/.venvs/release/bin/twine upload --repository testpypi dist/*
   python3 -m venv /tmp/superset-spc-test && /tmp/superset-spc-test/bin/pip install \
       --index-url https://test.pypi.org/simple/ --extra-index-url https://pypi.org/simple/ superset-spc==0.1.0
   /tmp/superset-spc-test/bin/python -c "from superset_spc import OPERATIONS; print([op.__name__ for op in OPERATIONS])"
   ```

7. **Upload to PyPI**, then check https://pypi.org/project/superset-spc/:

   ```bash
   ~/.venvs/release/bin/twine upload dist/*
   ```

8. **After the first release only:** replace the entire-account tokens with tokens scoped to superset-spc (spc-core
   has its own), as in spc-core's RELEASING.md.

9. Optionally, a GitHub release for the tag, with the CHANGELOG entry as its notes.

## If something is wrong after uploading

Fix it and release the next patch version. If the broken version must not be installed, yank it on PyPI.
