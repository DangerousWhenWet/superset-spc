'''
Render the chart picker thumbnails (light and dark, 600x600) of the chart plugins from real chart results on the dev
datasets, computed with spc-core:
    XmR     viscosity (one reading per batch), limits from the trial batches, batch 4 left out of them
    X-bar/R piston rings (subgroups of 5), limits from the 25 trial samples
    X-bar/S piston rings less the 10 readings qcc's reference tests drop (subgroups of 3 to 5, so the limits step),
            limits from the 25 trial samples
    p       orange juice cans (samples of 50), limits from the 30 trial samples
    Overview  six measurements of the generated measurements dataset (dev/load_datasets.py): a status mark, bars in
            place of the text, and a small XmR chart of the latest points of each; the rows with signals first

Needs matplotlib (`pip install -e 'backend[dev]'`). Run from the repo root:  .venv/bin/python dev/make_thumbnails.py
'''
import io
import pathlib as pl
import sys
from dataclasses import dataclass
from typing import List, Sequence, Tuple

import numpy as np
import pandas as pd
from matplotlib.figure import Figure  # no pyplot: nothing is shown, and no GUI backend is needed

from spc_core.charts import Panel, p_chart, xbar_r_from_values, xbar_s_from_values, xmr

sys.path.insert(0, str(pl.Path(__file__).parent))
from load_datasets import measurements_csv  # noqa: E402  pylint: disable=wrong-import-position

DEV = pl.Path(__file__).parent
DATASETS = DEV / 'datasets'
IMAGES = DEV.parent / 'frontend' / 'src' / 'images'
# (sample, reading within the sample), 1-based, as in spc-core's tests/fixtures/qcc_reference.R
DROPPED_READINGS = [(2, 5), (5, 4), (5, 5), (9, 1), (12, 2), (12, 5), (17, 3), (21, 5), (24, 1), (24, 2)]


@dataclass(frozen=True)
class Theme:
    '''Thumbnail colors, close to Superset's light and dark themes.'''
    background: str
    ink: str
    limit: str
    center: str
    signal: str
    shade: str


THEMES = {
    '': Theme('#ffffff', '#1f2d3d', '#d1453b', '#6b7785', '#e8890c', '#e3edf8'),
    '-dark': Theme('#141a21', '#d6dee6', '#ff7a6e', '#8c99a6', '#ffb02e', '#1f2c3b'),
}


@dataclass(frozen=True)
class Thumbnail:
    '''One chart: its panels (top to bottom) with the rules each was checked against, and the baseline points.'''
    name: str
    panels: List[Tuple[Panel, Sequence[int]]]
    baseline: np.ndarray


def _step(axis, limit, count: int, **style) -> None:
    '''A limit line: straight when it is one number, a step per point when it varies.'''
    if np.ndim(limit) == 0:
        axis.axhline(limit, **style)
    else:
        edges = np.arange(count + 1) - 0.5
        edges[0], edges[-1] = -1, count  # out to the plot's edges, like a straight line
        axis.stairs(np.asarray(limit, dtype=float), edges, baseline=None, **style)


def _draw_panel(axis, panel: Panel, rules: Sequence[int], baseline: np.ndarray, theme: Theme) -> None:
    values = panel.values.to_numpy(dtype=float)
    index = np.arange(len(values))
    axis.set_facecolor(theme.background)
    for start, end in _runs(baseline):
        axis.axvspan(start - 0.5, end + 0.5, color=theme.shade, linewidth=0, zorder=0)
    for limit in (panel.ucl, panel.lcl):
        _step(axis, limit, len(values), color=theme.limit, linestyle='--', linewidth=2)
    _step(axis, panel.center_line, len(values), color=theme.center, linewidth=2)
    axis.plot(index, values, color=theme.ink, linewidth=2.2, marker='o', markersize=5, zorder=3)
    flagged = panel.signals[[f'rule_{rule}' for rule in rules]].any(axis=1).to_numpy()
    axis.scatter(index[flagged], values[flagged], s=90, color=theme.signal, zorder=4)
    beyond = panel.signals['rule_1'].to_numpy()
    axis.scatter(index[beyond], values[beyond], s=110, color=theme.limit, zorder=5)
    axis.set_xticks([])
    axis.set_yticks([])
    for spine in axis.spines.values():
        spine.set_visible(False)


def _runs(flags: np.ndarray) -> List[Tuple[int, int]]:
    '''(first, last) positions of each run of True.'''
    padded = np.concatenate([[False], flags.astype(bool), [False]])
    changes = np.flatnonzero(padded[1:] != padded[:-1])
    return [(start, end - 1) for start, end in zip(changes[::2], changes[1::2])]


def render(thumbnail: Thumbnail) -> None:
    '''Write <name>.png and <name>-dark.png into the plugin's images.'''
    ratios = [3, 2][:len(thumbnail.panels)]
    for suffix, theme in THEMES.items():
        figure = Figure(figsize=(6, 6), dpi=100)
        axes = figure.subplots(len(thumbnail.panels), 1, sharex=True, squeeze=False,
                               gridspec_kw={'height_ratios': ratios, 'hspace': 0.08})
        figure.patch.set_facecolor(theme.background)
        for axis, (panel, rules) in zip(axes[:, 0], thumbnail.panels):
            _draw_panel(axis, panel, rules, thumbnail.baseline, theme)
        axes[0, 0].set_xlim(-1, len(thumbnail.baseline))
        figure.subplots_adjust(left=0.04, right=0.96, top=0.96, bottom=0.04)
        path = IMAGES / f'{thumbnail.name}{suffix}.png'
        figure.savefig(path, facecolor=theme.background)
        print('wrote', path.relative_to(DEV.parent))


def thumbnails() -> List[Thumbnail]:
    '''The charts, from the dev datasets.'''
    viscosity = pd.read_csv(DATASETS / 'viscosity.csv')
    kept = viscosity[viscosity['batch'] != 4]  # a known special cause, left out as in the dev demo
    individuals = xmr(kept['viscosity'].reset_index(drop=True), baseline=kept['trial'].to_numpy())

    rings = pd.read_csv(DATASETS / 'pistonrings.csv')
    trial_samples = rings.groupby('sample')['trial'].first().to_numpy()
    averages = xbar_r_from_values(rings['diameter'], rings['sample'], baseline=trial_samples)
    reading = rings.groupby('sample').cumcount() + 1
    dropped = pd.Series(list(zip(rings['sample'], reading))).isin(DROPPED_READINGS).to_numpy()
    fewer = rings[~dropped]
    deviations = xbar_s_from_values(fewer['diameter'], fewer['sample'], baseline=trial_samples)

    juice = pd.read_csv(DATASETS / 'orangejuice.csv')
    proportions = p_chart(juice['defective'], juice['size'], baseline=juice['trial'].to_numpy())

    return [
        Thumbnail('xmr', [(individuals.x, (1, 2, 3, 4)), (individuals.mr, (1,))], individuals.baseline.to_numpy()),
        Thumbnail('xbar-r', [(averages.xbar, (1, 2, 3, 4)), (averages.r, (1,))], averages.baseline.to_numpy()),
        Thumbnail('xbar-s', [(deviations.xbar, (1, 2, 3, 4)), (deviations.s, (1,))], deviations.baseline.to_numpy()),
        Thumbnail('p', [(proportions.p, (1, 2, 3, 4))], proportions.baseline.to_numpy()),
    ]


OVERVIEW_ROWS = ['thickness_D', 'diameter_H', 'gap_B', 'width_I', 'flatness_B', 'thickness_A']
OVERVIEW_POINTS = 30


def _draw_overview_row(axis, values: pd.Series, theme: Theme) -> None:
    '''One row of the overview thumbnail: a status mark, two bars in place of text, and a small XmR chart.'''
    chart = xmr(values.reset_index(drop=True), baseline=np.arange(len(values)) < 100)
    latest = chart.x.values.to_numpy()[-OVERVIEW_POINTS:]
    flagged = chart.x.signals.any(axis=1).to_numpy()[-OVERVIEW_POINTS:]
    center, ucl, lcl = (float(np.asarray(limit).ravel()[-1]) for limit in
                        (chart.x.center_line, chart.x.ucl, chart.x.lcl))
    axis.set_facecolor(theme.background)
    axis.set_xlim(-26, OVERVIEW_POINTS)
    axis.set_ylim(lcl - (ucl - lcl) * 0.25, ucl + (ucl - lcl) * 0.25)
    middle = (ucl + lcl) / 2
    axis.scatter([-24], [middle], s=140, color=theme.limit if flagged.any() else theme.center)
    for start, length in ((-21, 9), (-10, 7)):  # the name and the status, as bars
        axis.plot([start, start + length], [middle, middle], color=theme.center, linewidth=7,
                  solid_capstyle='round', alpha=0.6)
    axis.axhline(center, xmin=26 / 56, color=theme.center, linewidth=1.5)
    for limit in (ucl, lcl):
        axis.axhline(limit, xmin=26 / 56, color=theme.limit, linestyle='--', linewidth=1.5)
    index = np.arange(OVERVIEW_POINTS)
    axis.plot(index, latest, color=theme.ink, linewidth=1.8)
    axis.scatter(index[flagged], latest[flagged], s=30, color=theme.limit, zorder=4)
    axis.set_xticks([])
    axis.set_yticks([])
    for spine in axis.spines.values():
        spine.set_visible(False)


def render_overview() -> None:
    '''Write overview.png and overview-dark.png: one row per measurement, as the overview chart draws them.'''
    data = pd.read_csv(io.StringIO(measurements_csv()))
    for suffix, theme in THEMES.items():
        figure = Figure(figsize=(6, 6), dpi=100)
        figure.patch.set_facecolor(theme.background)
        axes = figure.subplots(len(OVERVIEW_ROWS), 1, gridspec_kw={'hspace': 0.35})
        for axis, name in zip(axes, OVERVIEW_ROWS):
            _draw_overview_row(axis, data.loc[data['measurement'] == name, 'value'], theme)
        figure.subplots_adjust(left=0.04, right=0.96, top=0.96, bottom=0.04)
        path = IMAGES / f'overview{suffix}.png'
        figure.savefig(path, facecolor=theme.background)
        print('wrote', path.relative_to(DEV.parent))


if __name__ == '__main__':
    for chart_thumbnail in thumbnails():
        render(chart_thumbnail)
    render_overview()
