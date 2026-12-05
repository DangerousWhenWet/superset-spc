# superset-spc

Statistical process control (SPC) charts for [Apache Superset](https://superset.apache.org/), backed by
[spc-core](https://git.home.arpa/jbechen/spc) for all of the math.

> **Status:** early development. Targets Superset 7.0.

## How it fits together

- **backend/**: the `superset-spc` Python package. It provides Superset post-processing operations (registered through
  Superset's `EXTRA_PANDAS_POSTPROCESSING_OPS` setting) that compute control limits and rule signals with spc-core.
- **frontend/**: the `superset-plugin-chart-spc` chart plugin. It builds the query and draws the chart; it does no math.
- **dev/**: configuration and scripts for running a local Superset development environment with both pieces installed.

## License

Apache-2.0. See [LICENSE](LICENSE).
