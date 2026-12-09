# Development datasets

| File | Contents | Source |
|---|---|---|
| `viscosity.csv` | Aircraft primer paint viscosity, 35 batches, one reading each; `trial` marks the 20 preliminary batches | Montgomery, D.C. (2005), *Introduction to Statistical Quality Control*, 5th ed., pp. 232-235; as distributed in the `viscosity` dataset of the R package [qcc](https://github.com/luca-scr/qcc) (GPL-2 \| GPL-3) |
| `pistonrings.csv` | Inside diameter of forged piston rings: 40 samples of 5; `trial` marks the first 25. `measured_at` is synthetic (one sample per hour, readings 10 minutes apart) so subgroups can also be formed by time grain | Montgomery (2005), Example 6.1, Tables 6.3-6.4; as the `pistonrings` dataset of qcc |
| `orangejuice.csv` | Orange juice cans inspected in samples of 50: `defective` cans per sample; `trial` marks the first 30 samples | Montgomery (2005), Example 7.1, Tables 7.1-7.2; as the `orangejuice` dataset of qcc |

`dev/load_datasets.py` loads these files into the dev database. It also makes the table `measurements`: 50
synthetic measurements of the same 500 units, one row per measured value, with spec limits and a `trial` flag for the
first 100 units. Some measurements have a shift, an outlier or a drift near the end. The spec limits of the width
measurements are tightened from unit 300 on (a spec revision). It is the demo and test data of the SPC Overview chart
and of the spec limits from columns.
