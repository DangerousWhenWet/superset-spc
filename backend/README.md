# superset-spc

Statistical process control (SPC) charts for [Apache Superset](https://superset.apache.org/) 7.0: XmR, X̄-R, X̄-S
and p charts with control limits and Western Electric rule signals, computed by
[spc-core](https://pypi.org/project/spc-core/).

This package is the backend half: Superset post-processing operations that turn a chart's query result into limits
and signals. The charts themselves are a frontend plugin that has to be compiled into Superset's frontend (Superset
cannot load chart plugins at runtime). The [superset-spc repository](https://github.com/DangerousWhenWet/superset-spc)
has both, and a Docker image build that puts them together.

> **Status:** alpha. Requires Superset 7.0 (built and tested on 7.0.0rc3).

## Install

Into Superset's Python environment:

```bash
pip install superset-spc
```

Then register the operations in `superset_config.py`:

```python
from superset_spc import OPERATIONS as SPC_OPERATIONS

EXTRA_PANDAS_POSTPROCESSING_OPS = [*SPC_OPERATIONS]
```

and add the chart plugin to Superset's frontend build: see
[Installing](https://github.com/DangerousWhenWet/superset-spc#installing).

## Operations

| Operation    | Chart | Query rows                                                                        |
|--------------|-------|-----------------------------------------------------------------------------------|
| `spc_xmr`    | XmR   | one per individual value                                                          |
| `spc_xbar_r` | X̄-R   | one per subgroup: `COUNT`, `AVG`, `MIN`, `MAX` of the measurement                 |
| `spc_xbar_s` | X̄-S   | one per subgroup: `COUNT`, `AVG`, `STDDEV_SAMP` of the measurement                |
| `spc_p`      | p     | one per subgroup: nonconforming and inspected counts                              |

Each computes limits from all points, the first N, an x-axis range or a flag column, or takes known values; points
with a known special cause can be left out of the limits; series split by `groupby` columns get their own limits.
The functions' docstrings document every option.

## License

Apache-2.0. See [LICENSE](https://github.com/DangerousWhenWet/superset-spc/blob/main/LICENSE).
