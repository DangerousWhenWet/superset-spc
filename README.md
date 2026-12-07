# superset-spc

Statistical process control (SPC) charts for [Apache Superset](https://superset.apache.org/), backed by
[spc-core](https://github.com/DangerousWhenWet/spc) for all of the math:

- **XmR Chart**: individual values and moving ranges, one measurement per row.
- **X̄-R Chart**: subgroup averages and ranges, with subgroups formed by a column (lot, sample) or a timestamp and a time
  grain (hour, day, ...). Limits follow each subgroup's size.
- **X̄-S Chart**: subgroup averages and standard deviations, for larger subgroups (about ten or more), formed the same
  way. The database computes each subgroup's standard deviation (`STDDEV_SAMP`): Superset supports it on a dataset
  column for PostgreSQL, MySQL, DuckDB, Redshift and SingleStore; on other databases, use a custom SQL value column.
- **p Chart**: proportion nonconforming per subgroup, from two metrics (nonconforming and inspected counts).

Each chart computes its limits from all points, the first N, an x-axis range or a flag column, or takes known values;
points with a known special cause can be left out of the limits; Western Electric rules 1-4 flag signals.

> **Status:** early development. Requires Superset 7.0 (currently built and tested on 7.0.0rc3).

## How it fits together

- **backend/**: the `superset-spc` Python package. It provides Superset post-processing operations (`spc_xmr`,
  `spc_xbar_r`, `spc_xbar_s`, `spc_p`) that compute control limits and rule signals with spc-core. Superset runs them
  through its `EXTRA_PANDAS_POSTPROCESSING_OPS` setting, new in 7.0.
- **frontend/**: the `@superset-ui/plugin-chart-spc` chart plugin. It builds each chart's query and draws the result; it
  does no math. Superset cannot load chart plugins at runtime, so the plugin is compiled into Superset's frontend.
- **deploy/**: a Docker image build and an example deployment.
- **dev/**: a local Superset development environment with both pieces wired in (see [dev/README.md](dev/README.md)).

## Installing

### Option A: the Docker image

`deploy/build.sh` builds an image from the official `apache/superset` image of the same release: it installs
superset-spc (and spc-core) from PyPI into Superset's Python environment and replaces the frontend with one rebuilt
from Superset's source with the chart plugin added. Build from a release tag, so that the frontend plugin matches the
backend version on PyPI:

```bash
git checkout v0.1.0
deploy/build.sh                      # superset-spc:7.0.0rc3-0.1.0; SUPERSET_VERSION=... for another Superset release
```

On main, between releases, the version is a development version (e.g. 0.1.1.dev0) that is not on PyPI, so the build
uses the backend from the checkout instead; see the options at the top of [deploy/build.sh](deploy/build.sh).

The frontend build needs a lot of memory (Superset allows webpack 8 GB) and takes a while the first time.

The image still needs a Superset configuration that registers the operations, alongside your usual settings:

```python
from superset_spc import OPERATIONS as SPC_OPERATIONS

EXTRA_PANDAS_POSTPROCESSING_OPS = [*SPC_OPERATIONS]
```

[deploy/superset_config.py](deploy/superset_config.py) is a complete minimal example, and
[deploy/compose.yml](deploy/compose.yml) runs it with Postgres:

```bash
export SUPERSET_SECRET_KEY=$(openssl rand -base64 42) ADMIN_PASSWORD=...   # keep the secret key
docker compose -f deploy/compose.yml up -d                                 # http://localhost:8088, user admin
```

### Option B: your own Superset build

If you already build a custom Superset image or frontend:

1. Install the backend into Superset's Python environment: `pip install superset-spc` (spc-core comes with it).
2. Add the configuration lines above. Without them, the SPC charts' data requests are rejected: the `operation`
   "Must be one of" Superset's built-in operations.
3. Copy `frontend/` to `superset-frontend/plugins/plugin-chart-spc` in your Superset source, register it with
   `python3 deploy/register_plugins.py <path to superset-frontend>`, update the lockfile
   (`npm install --package-lock-only`), and build the frontend as usual (`npm ci && npm run build`).
   [deploy/Dockerfile](deploy/Dockerfile) does exactly this.

## Releases

[CHANGELOG.md](CHANGELOG.md) lists the changes in each release; [RELEASING.md](RELEASING.md) is the release procedure.
The backend is published to PyPI as [superset-spc](https://pypi.org/project/superset-spc/); the frontend plugin is not
published, as it is compiled into Superset from source.

## License

Apache-2.0. See [LICENSE](LICENSE).
