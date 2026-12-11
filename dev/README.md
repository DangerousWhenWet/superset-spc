# Local Superset development environment

This environment runs the lightweight Docker setup of Superset (`docker-compose-light.yml`) with superset-spc added.
It needs the [spc-core](https://github.com/DangerousWhenWet/spc) repository next to this repository, at `../spc`.

## Start

```bash
dev/compose.sh up -d superset-light       # The first run clones apache/superset and builds the image.
python3 dev/load_datasets.py              # Loads dev/datasets into Postgres and adds the datasets to Superset.
python3 dev/patch_superset.py             # Registers the chart plugins in the Superset clone. Do this once for each clone.
dev/compose.sh up -d superset-node-light  # Starts the frontend development server. The first compile takes approximately 2 minutes.
```

The Superset version is set in `dev/compose.sh`.

| Address               | Use                  |
|-----------------------|----------------------|
| http://localhost:9001 | Superset UI          |
| http://localhost:8088 | Superset API         |

User name and password: `admin` / `admin`.

## Other commands

```bash
dev/compose.sh logs -f superset-light      # Show the application log.
dev/compose.sh restart superset-light      # Load changes to the Python code in spc-core or backend/.
dev/check_frontend.sh                      # Lint, type-check and test the chart plugin in the frontend container.
.venv/bin/python dev/make_thumbnails.py    # Make the thumbnails of the chart picker again from the dev datasets.
.venv/bin/python dev/make_guide_images.py  # Make the rule examples of the user guide (docs/images) again.
dev/compose.sh down                        # Stop the environment. Add -v to also delete the database volumes.
```

## Memory

The frontend tools need a lot of memory: the webpack dev server up to 4 GB, the type check in
`dev/check_frontend.sh` up to 4 GB more, and an image build (`deploy/build.sh`) up to 8 GB. If a computer runs out
of memory, Linux can thrash: the desktop freezes, and only a hard reset helps. Thus:

- The frontend container is limited to 8 GB (`mem_limit` in `compose-spc.yml`). If it needs more, a process in the
  container is stopped, not the computer.
- `dev/check_frontend.sh` does not start with less than 6 GiB available, and `deploy/build.sh` does not start with
  less than 9 GiB. Set `SPC_SKIP_MEMORY_CHECK=1` to skip these checks.
- Before an image build, stop the frontend container: `dev/compose.sh stop superset-node-light`.
- On a computer with 16 GB of memory or less, a user-space OOM killer such as `earlyoom` is a good protection for the
  whole system.

## MCP server

The `mcp` profile runs Superset's MCP server with the superset-spc extension (`dev/superset_config_docker.py` adds
it to `LOCAL_EXTENSIONS`). The server runs the tools as the user `admin` (`MCP_DEV_USERNAME`), without a token:

```bash
dev/compose.sh --profile mcp up -d superset-mcp-light   # http://localhost:5008/mcp (streamable HTTP)
dev/compose.sh restart superset-mcp-light               # Load changes to backend/ (the tools are in superset_spc.mcp).
```

`dev/test_mcp_tools.py` calls the tools through this server; it is skipped when the server is not running. An MCP
client such as Claude Code can use it too: `claude mcp add --transport http superset-dev http://localhost:5008/mcp`.

## Scheduled reports

The `reports` profile adds what Superset needs to send scheduled reports (Alerts & Reports):

| Service                 | Use                                                                          |
|-------------------------|------------------------------------------------------------------------------|
| `redis-reports`         | The Celery broker.                                                           |
| `superset-worker-light` | Runs the reports. A headless Chromium makes the screenshots.                 |
| `superset-beat-light`   | Starts the reports at the times of their schedules (checks each minute).     |
| `mail-sink`             | Receives the report emails and saves them in `dev/reports/out`. Sends none. |

```bash
dev/compose.sh --profile reports build superset-worker-light   # One time: adds Playwright and Chromium (about 1.2 GB).
dev/compose.sh --profile reports up -d
```

Then make a report in Superset: **Settings > Alerts & reports > Reports**, or **Set up an email report** in the menu
of a chart or a dashboard. Use any email address. After the report runs, `dev/reports/out` has the message (`.eml`)
and its image or CSV file. The worker log shows errors: `dev/compose.sh logs -f superset-worker-light`.

The worker and the scheduler use the configuration in `dev/reports/superset_config_reports.py`. The web server does
not, and it continues without Celery. The worker needs about 1 GB of memory more. To stop the services:
`dev/compose.sh --profile reports stop`.

Notes:

- A screenshot of the SPC overview shows the rows that fit: in a dashboard, the rows of its tile, as on the screen;
  in a chart report, the rows that fit in 1200 pixels (about 33). The series with signals are first. A CSV report has
  all rows.
- The links in the emails go to http://localhost:9001.

## How superset-spc is added

`compose-spc.yml` adds these changes to the compose file of Superset:

- Python code. `../spc/src` and `../backend/src` are mounted read-only and added to `PYTHONPATH`. Their dependencies
  (numpy and pandas) are already in Superset. Thus pip installs nothing, and the containers do not write to the
  repositories.
- Configuration. `superset_config_docker.py` is mounted at the location that the dev configuration of Superset
  imports. It registers the operations through `EXTRA_PANDAS_POSTPROCESSING_OPS`. If Superset cannot import
  `superset_spc`, this file logs an error. Without this error, you would not know about the problem, because Superset
  then uses its default configuration.
- Ports. Port 8088 is published for direct API access. The Superset example datasets are not loaded.
- Chart plugin. `../frontend` is mounted read-only into the frontend container at
  `superset-frontend/plugins/plugin-chart-spc`. Superset loads a plugin only if the plugin is in these three locations:

  - `superset-frontend/package.json`
  - `superset-frontend/package-lock.json` (the container installs with `npm ci`)
  - `superset-frontend/src/visualizations/presets/MainPreset.ts`

  `patch_superset.py` adds the plugin to these three files. Then webpack serves the source of the plugin directly.
  To remove the changes:

  ```bash
  git -C superset checkout -- superset-frontend/package.json superset-frontend/package-lock.json \
      superset-frontend/src/visualizations/presets/MainPreset.ts
  ```

### Reload after plugin changes

Hot reloading cannot replace the plugin registry. After you change the plugin, or run `patch_superset.py` again, do a
hard reload of all open Superset tabs (Ctrl+Shift+R). A tab that you loaded before the change keeps the old plugin
code. In that tab, new chart types show a data query error, and the browser console shows "Ignored an update to
unaccepted module".

## End-to-end tests

Start the environment and load the datasets. Then run:

```bash
.venv/bin/pytest dev                       # The tests are skipped if Superset is not available.
```

To use a different server or user, set `SUPERSET_URL`, `SUPERSET_USERNAME` and `SUPERSET_PASSWORD`.

### Test the Docker image

You can run the same tests on the example deployment of the Docker image. Refer to the top-level README. The tests
need the dev datasets in the Postgres database of the deployment.

If your computer has 16 GB of memory or less, stop the dev environment first: `dev/compose.sh stop`.

```bash
export IMAGE=superset-spc:dev           # build.sh gives the image this tag. compose.yml runs this image.
deploy/build.sh                         # A development version: the backend from this repository, spc-core from PyPI.
export SUPERSET_SECRET_KEY=$(openssl rand -base64 42) ADMIN_PASSWORD=admin SUPERSET_PORT=8090
docker compose -f deploy/compose.yml up -d
export SUPERSET_URL=http://localhost:8090 \
       SPC_PSQL="docker compose -f deploy/compose.yml exec -T db psql -U superset -d superset" \
       SPC_DATA_URI=postgresql+psycopg2://superset:superset@db:5432/superset
python3 dev/load_datasets.py
.venv/bin/pytest dev
docker compose -f deploy/compose.yml down -v   # Remove the deployment and its database.
```

To test changes to spc-core that are not released, add `SPC_CORE_DIR=../spc` to the `deploy/build.sh` command.

## Query contract for the chart plugin

The XmR chart requests the individual values without a `metrics` key, or with `"metrics": null`. Do not send an empty
list (`"metrics": []`). With an empty list, Superset adds `GROUP BY` for all selected columns. This merges identical
readings into one row, and there is no error.

The X̄-R, X̄-S and p charts let the database aggregate the data. The result has one row for each subgroup, grouped by
the subgroup column, with the time grain applied.

| Chart | Metrics                                                       | Labels                                            |
|-------|---------------------------------------------------------------|---------------------------------------------------|
| X̄-R  | `COUNT`, `AVG`, `MIN` and `MAX` of the measured column        | `__spc_n`, `__spc_mean`, `__spc_min`, `__spc_max` |
| X̄-S  | `COUNT`, `AVG` and `STDDEV_SAMP` of the measured column       | `__spc_n`, `__spc_mean`, `__spc_std`              |
| p     | The Nonconforming and Inspected metrics that the user selects | The labels of these metrics                       |

These metrics are SIMPLE metrics on a dataset column. Thus Superset quotes the column name correctly for the database.

`STDDEV_SAMP` is one of the extended aggregates of Superset 7.0. The engine spec of each database enables it only
after it is verified: PostgreSQL, MySQL, DuckDB, Redshift and SingleStore. On other databases, Superset rejects it
with the error "The STDDEV_SAMP aggregate is not supported on this database". If the value is a custom SQL column,
the chart sends SQL metrics, for example `STDDEV_SAMP(<expression>)`. Superset sends SQL metrics to the database
without changes.
