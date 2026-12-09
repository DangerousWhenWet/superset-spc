'''
Render the example images of the user guide (docs/images/rule-<k>.png): one short series for each Western Electric
rule, with the center line, the 1, 2 and 3 sigma lines, and the points that spc-core flags for that rule.

Needs matplotlib (`pip install -e 'backend[dev]'`). Run from the repo root:  .venv/bin/python dev/make_guide_images.py
'''
import pathlib as pl

import numpy as np
from matplotlib.figure import Figure  # no pyplot: nothing is shown, and no GUI backend is needed

from spc_core.rules import weco_signals

IMAGES = pl.Path(__file__).parent.parent / 'docs' / 'images'
INK, CENTER, LIMIT, ZONE, SIGNAL = '#1f2d3d', '#6b7785', '#d1453b', '#b8c2cc', '#d1453b'

# values in sigma units around a center line of 0; each series breaks its rule near the end
EXAMPLES = {
    1: [0.2, -0.6, 0.9, -0.3, 0.4, -1.1, 0.5, 0.1, -0.4, 3.4, 0.3, -0.2],
    2: [0.2, -0.6, 0.9, -0.3, 0.4, -1.1, 0.5, 2.3, 0.6, 2.5, 0.1, -0.5],
    3: [0.2, -0.6, 0.9, -0.3, 0.4, -1.1, 1.3, 1.6, 0.4, 1.2, 1.5, -0.2],
    4: [0.2, -0.6, 0.9, -0.3, 0.4, 0.7, 0.2, 0.9, 0.5, 0.3, 0.8, 0.6],
}


def render(rule: int, values: list) -> pl.Path:
    '''Write rule-<rule>.png and return its path.'''
    flags = weco_signals(np.asarray(values), 0.0, 1.0, rules=[rule])[f'rule_{rule}'].to_numpy()
    figure = Figure(figsize=(6, 2.2), dpi=100)
    axis = figure.add_subplot()
    index = np.arange(len(values))
    for level in (1, 2):
        for sign in (1, -1):
            axis.axhline(sign * level, color=ZONE, linestyle=':', linewidth=1)
    axis.axhline(0, color=CENTER, linewidth=1.5)
    for sign in (1, -1):
        axis.axhline(sign * 3, color=LIMIT, linestyle='--', linewidth=1.5)
    axis.plot(index, values, color=INK, linewidth=1.5, marker='o', markersize=4, zorder=3)
    axis.scatter(index[flags], np.asarray(values)[flags], s=60, color=SIGNAL, zorder=4)
    axis.set_yticks([-3, -2, -1, 0, 1, 2, 3], ['LCL', '−2σ', '−1σ', 'CL', '+1σ', '+2σ', 'UCL'], fontsize=8)
    axis.set_ylim(-3.6, 3.8)
    axis.set_xticks([])
    for spine in axis.spines.values():
        spine.set_visible(False)
    figure.subplots_adjust(left=0.09, right=0.98, top=0.95, bottom=0.05)
    path = IMAGES / f'rule-{rule}.png'
    figure.savefig(path)
    return path


if __name__ == '__main__':
    IMAGES.mkdir(parents=True, exist_ok=True)
    for example_rule, example in EXAMPLES.items():
        print('wrote', render(example_rule, example).relative_to(IMAGES.parent.parent))
