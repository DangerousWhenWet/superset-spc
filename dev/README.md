# Local Superset development environment

Runs Superset's lightweight Docker setup (`docker-compose-light.yml`) with superset-spc wired in. Expects the
[spc-core](https://github.com/DangerousWhenWet/spc) checkout next to this repo (`../spc`).

```bash
dev/compose.sh up -d superset-light       # first run clones apache/superset (pinned in compose.sh) and builds the image
python3 dev/load_datasets.py              # load dev/datasets into Postgres and register them in Superset
python3 dev/patch_superset.py             # register the chart plugins in the Superset checkout (once per clone)
dev/compose.sh up -d superset-node-light  # frontend dev server (webpack, ~2 min to first compile)
```

The Superset UI is then at http://localhost:9001 and the API at http://localhost:8088 (login `admin` / `admin`).
Other commands:

```bash
dev/compose.sh logs -f superset-light     # app logs
dev/compose.sh restart superset-light     # pick up Python changes in spc-core or backend/
dev/check_frontend.sh                     # lint, type-check and test the chart plugin in the frontend container
.venv/bin/python dev/make_thumbnails.py   # re-render the chart picker thumbnails from the dev datasets
dev/compose.sh down                       # stop (add -v to also delete the database volumes)
```

## How superset-spc is wired in

`compose-spc.yml` overlays Superset's compose file:

- `../spc/src` and `../backend/src` are mounted read-only and added to `PYTHONPATH`. Their only dependencies (numpy,
  pandas) ship with Superset, so nothing is pip-installed and the containers never write into the checkouts.
- `superset_config_docker.py` is mounted where Superset's dev config imports it, and registers the operations through
  `EXTRA_PANDAS_POSTPROCESSING_OPS`. It logs an error if `superset_spc` cannot be imported, because Superset otherwise
  falls back to its default config silently.
- Port 8088 is published for direct API access; Superset's example datasets are not loaded.
- `../frontend` (the chart plugin) is mounted read-only into the frontend container as the workspace package
  `superset-frontend/plugins/plugin-chart-spc`. Superset only loads plugins listed in its `package.json`,
  instantiated in `MainPreset.ts` and present in its lockfile (the container installs with `npm ci`), so
  `patch_superset.py` makes those three edits to the checkout; webpack then serves the plugin's source live.
  To undo them: `git -C superset checkout -- superset-frontend/package.json superset-frontend/package-lock.json
  superset-frontend/src/visualizations/presets/MainPreset.ts`.
  Hot reloading cannot swap the plugin registry, though: after changing the plugin (or re-running
  `patch_superset.py`), hard-reload open Superset tabs (Ctrl+Shift+R). A tab loaded before the change keeps the old
  plugin code, and new chart types then fail with a data query error. The browser console shows "Ignored an update
  to unaccepted module" when this happens.

## End-to-end tests

With the environment up and the datasets loaded:

```bash
.venv/bin/pytest dev                       # skipped automatically when Superset is not reachable
```

`SUPERSET_URL`, `SUPERSET_USERNAME` and `SUPERSET_PASSWORD` override the defaults.

### Against the Docker image

The same tests run against the example deployment of the built image (see the top-level README), with the dev
datasets loaded into its Postgres. To include unreleased spc-core changes, add `SPC_CORE_DIR=../spc` to the build. Stop the dev environment first if memory is tight (`dev/compose.sh stop`):

```bash
export IMAGE=superset-spc:dev           # build.sh tags it, compose.yml runs it
deploy/build.sh                         # a development version: backend from this checkout, spc-core from PyPI
export SUPERSET_SECRET_KEY=$(openssl rand -base64 42) ADMIN_PASSWORD=admin SUPERSET_PORT=8090
docker compose -f deploy/compose.yml up -d
export SUPERSET_URL=http://localhost:8090 \
       SPC_PSQL="docker compose -f deploy/compose.yml exec -T db psql -U superset -d superset" \
       SPC_DATA_URI=postgresql+psycopg2://superset:superset@db:5432/superset
python3 dev/load_datasets.py
.venv/bin/pytest dev
docker compose -f deploy/compose.yml down -v   # remove it again, database included
```

## Query contract for the chart plugin

The XmR chart requests raw individual values **without** a `metrics` key (or with `"metrics": null`). An empty list
(`"metrics": []`) makes Superset `GROUP BY` every selected column, which silently merges identical readings.

The X̄-R, X̄-S and p charts let the database aggregate instead: one row per subgroup, grouped by the subgroup column
(with its time grain applied). X̄-R requests `COUNT`, `AVG`, `MIN` and `MAX` of the measured column (labelled
`__spc_n`, `__spc_mean`, `__spc_min`, `__spc_max`); X̄-S requests `COUNT`, `AVG` and `STDDEV_SAMP` (`__spc_n`,
`__spc_mean`, `__spc_std`); p requests the user's Nonconforming and Inspected metrics.

These are SIMPLE metrics on a dataset column, so Superset quotes the column for the database. `STDDEV_SAMP` is one of
Superset 7.0's extended aggregates, which each database engine spec enables only once verified (PostgreSQL, MySQL,
DuckDB, Redshift, SingleStore); elsewhere Superset rejects it with "The STDDEV_SAMP aggregate is not supported on this
database". A custom SQL value column becomes SQL metrics (`STDDEV_SAMP(<expression>)`), sent to the database as
written.
