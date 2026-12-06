# Local Superset development environment

Runs Superset's lightweight Docker setup (`docker-compose-light.yml`) with superset-spc wired in. Expects the
[spc-core](https://git.home.arpa/jbechen/spc) checkout next to this repo (`../spc`).

```bash
dev/compose.sh up -d superset-light       # first run clones apache/superset (pinned in compose.sh) and builds the image
python3 dev/load_datasets.py              # load dev/datasets into Postgres and register them in Superset
```

The Superset API is then at http://localhost:8088 (login `admin` / `admin`). Other commands:

```bash
dev/compose.sh logs -f superset-light     # app logs
dev/compose.sh restart superset-light     # pick up Python changes in spc-core or backend/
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

## End-to-end tests

With the environment up and the datasets loaded:

```bash
.venv/bin/pytest dev                       # skipped automatically when Superset is not reachable
```

`SUPERSET_URL`, `SUPERSET_USERNAME` and `SUPERSET_PASSWORD` override the defaults.

## Query contract for the chart plugin

Raw individual values must be requested **without** a `metrics` key (or with `"metrics": null`). An empty list
(`"metrics": []`) makes Superset `GROUP BY` every selected column, which silently merges identical readings.
