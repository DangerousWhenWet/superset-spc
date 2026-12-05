# superset-spc (backend)

Superset post-processing operations for SPC charts, computed with spc-core. Register them in `superset_config.py`:

```python
from superset_spc import OPERATIONS
EXTRA_PANDAS_POSTPROCESSING_OPS = [*OPERATIONS]
```
