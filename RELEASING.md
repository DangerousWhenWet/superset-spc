# Releasing superset-spc

What gets released: the backend, as the `superset-spc` package on PyPI, and a `vX.Y.Z` tag on GitHub for the whole
repo. The frontend plugin is not published anywhere (it is compiled into Superset from source, see the README), but
it shares the release version: `frontend/package.json` is set at each release only, since changing it means
regenerating the lockfile of every Superset checkout it is built into.

Between releases, main carries a development version: the next patch's (`0.1.1.dev0` after 0.1.0), or the next minor's
(`0.2.0.dev0`) once main has a new feature or a change that breaks the API. It sorts after the last release and before
the next, so nothing built from main is mistaken for a release; deploy/build.sh then uses the backend from the checkout
instead of PyPI.

Release [spc-core](https://github.com/DangerousWhenWet/spc/blob/main/RELEASING.md) first when this release needs a
new spc-core, and widen the `spc-core` requirement in `backend/pyproject.toml` if it is a new minor version (0.x
minor versions may break the API, hence the `<0.2`-style upper bound). A lower bound on a development version
(`>=0.1.1.dev0`) becomes the release version (`>=0.1.1`).

spc-core's RELEASING.md explains wheels, sdists, twine and API tokens, and the one-time setup (PyPI account, token,
the `~/.venvs/release` tool virtualenv) is the same for both packages. PyPI never accepts the same version twice, so
the built files are checked thoroughly before uploading.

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

5. **Push to GitHub**, so the links on the PyPI page resolve. There is no `github` remote here (day-to-day pushes go
   to Gitea); push explicitly, from your checkout (not the shallow release clone):

   ```bash
   git push git@github.com:DangerousWhenWet/superset-spc.git main v0.1.0
   ```

6. **Upload to PyPI** from the release clone's `backend/`, then check https://pypi.org/project/superset-spc/ and a
   plain `pip install superset-spc` in a clean virtualenv:

   ```bash
   ~/.venvs/release/bin/twine upload dist/*
   ```

7. **After the first release only:** replace the entire-account token with tokens scoped to each project (one for
   spc-core, one for superset-spc), as in spc-core's RELEASING.md.

8. Optionally, a GitHub release for the tag, with the CHANGELOG entry as its notes.

9. **Open the next version**, committed straight to main: set `__version__` to the next patch's development version
   (`0.1.1.dev0` after 0.1.0) and add an empty `## Unreleased` CHANGELOG section.

## If something is wrong after uploading

Fix it and release the next patch version. If the broken version must not be installed, yank it on PyPI.
