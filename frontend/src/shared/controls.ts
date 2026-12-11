import { t } from '@apache-superset/core/translation';
import {
  ControlPanelSectionConfig,
  ControlPanelsContainerProps,
  ControlSetItem,
  D3_FORMAT_DOCS,
  D3_FORMAT_OPTIONS,
  sharedControls,
} from '@superset-ui/chart-controls';

/** Visibility helper: show a control only while another control has a given value. */
export const when =
  (control: string, value: unknown) =>
  ({ controls }: ControlPanelsContainerProps) =>
    controls?.[control]?.value === value;

/** An optional single-column picker (the shared entity control requires a value). */
export const optionalColumn = (label: string, description: string, visibility: ReturnType<typeof when>) => ({
  ...sharedControls.entity,
  label,
  description,
  validators: [],
  default: null,
  visibility,
});

const numberControl = (name: string, label: string, description: string, extra: Record<string, unknown> = {}) => ({
  name,
  config: { type: 'TextControl', isFloat: true, label, description, ...extra },
});

/** How the chart's points are called in control texts: individual observations, or subgroups. */
export interface PointWords {
  /** "points" or "subgroups" */
  plural: string;
  /** Extra sentence for flag columns, e.g. that the flag must not vary within a subgroup. */
  flagNote?: string;
}

/**
 * Known values ("standards given") the chart accepts instead of estimating them: typed values, or columns with the
 * values of each series (the overview).
 */
export type KnownValues = 'center_sigma' | 'p' | 'columns';

/** Visibility of the typed known values: also on older charts, which have no Known values control. */
const knownTyped = ({ controls }: ControlPanelsContainerProps) => controls?.known_mode?.value !== 'columns';

/**
 * Known center and sigma: typed, or from columns (for example a join with a table of locked limits, so that a chart
 * whose measurement a dashboard filter picks gets the limits of that measurement).
 */
function knownCenterSigmaRows(words: PointWords): ControlSetItem[][] {
  const subgroupNote = words.flagNote ? t(' A subgroup gets the largest value of its rows.') : '';
  return [
    [
      {
        name: 'known_mode',
        config: {
          type: 'SelectControl',
          label: t('Known values'),
          default: 'typed',
          clearable: false,
          choices: [
            ['typed', t('Typed')],
            ['columns', t('From columns')],
          ],
          description: t(
            'Typed: one center line and sigma for the chart. From columns: columns with the values, for example ' +
              'from a table of locked limits joined to the data. Then a chart whose measurement a dashboard filter ' +
              'picks gets the limits of that measurement, also when the filter removes the points of its baseline.',
          ),
        },
      },
    ],
    [
      numberControl('known_center', t('Known center'), t(
        'Use this center line instead of the average (a standard or target). Leave empty to compute it.',
      ), { visibility: knownTyped }),
      numberControl('known_sigma', t('Known sigma'), t(
        'Use this process standard deviation instead of estimating it from the ranges. Leave empty to compute it.',
      ), { visibility: knownTyped }),
    ],
    [
      {
        name: 'known_center_column',
        config: optionalColumn(
          t('Known center column'),
          t(
            'Optional. A column with the center line. The chart uses its latest value; with limits for each phase, ' +
              'the latest value of each phase. Where it is empty, the center line is the average.',
          ) + subgroupNote,
          when('known_mode', 'columns'),
        ),
      },
      {
        name: 'known_sigma_column',
        config: optionalColumn(
          t('Known sigma column'),
          t(
            'Optional. A column with the process standard deviation, used like the center column. Where it is ' +
              'empty, sigma is estimated from the ranges.',
          ) + subgroupNote,
          when('known_mode', 'columns'),
        ),
      },
    ],
  ];
}

function knownValueRows(known: KnownValues, words: PointWords): ControlSetItem[][] {
  if (known === 'columns') {
    return [[
      {
        name: 'known_center_column',
        config: optionalColumn(
          t('Known center column'),
          t(
            'Optional. A column with the center line of each series, for example from a table of locked limits. ' +
              'Empty for a series: its center line is the average.',
          ),
          () => true,
        ),
      },
      {
        name: 'known_sigma_column',
        config: optionalColumn(
          t('Known sigma column'),
          t(
            'Optional. A column with the process standard deviation of each series. Empty for a series: it is ' +
              'estimated from the moving ranges.',
          ),
          () => true,
        ),
      },
    ]];
  }
  if (known === 'p') {
    return [[
      numberControl('known_p', t('Known proportion'), t(
        'Use this proportion nonconforming as the center line (a standard or target, between 0 and 1) instead of ' +
          'the overall proportion. Leave empty to compute it.',
      )),
    ]];
  }
  return knownCenterSigmaRows(words);
}

/** The phase column: the state of the process for each row; the chart marks where it changes. */
function phaseRows(words: PointWords): ControlSetItem[][] {
  const subgroupNote = words.flagNote ? t(' A subgroup gets the largest value of its rows.') : '';
  return [[
    {
      name: 'phase_column',
      config: optionalColumn(
        t('Phase column'),
        t(
          'Optional. A column with the state of the process for each row, for example the product revision, from a ' +
            "SQL CASE (CASE WHEN serial < 50 THEN 'Rev A' ELSE 'Rev B' END) or a join with a table of changes. " +
            'The chart draws a labelled line where the value changes.',
        ) + subgroupNote,
        () => true,
      ),
    },
  ], [
    {
      name: 'phase_limits',
      config: {
        type: 'CheckboxControl',
        label: t('Calculate limits for each phase'),
        default: false,
        description: t(
          'Each phase gets its own center line and limits, from its own %s, so new limits after a process change ' +
            'do not change the past. The limit options above apply in each phase, for example the first N %s of ' +
            'each phase. The rules restart at each phase. The limits summary and the capability are those of the ' +
            'last phase.',
          words.plural,
          words.plural,
        ),
        visibility: ({ controls }: ControlPanelsContainerProps) => Boolean(controls?.phase_column?.value),
      },
    },
  ]];
}

/** The Limits section: which points set the limits, exclusions, and known values. */
export function limitsSection(words: PointWords, known: KnownValues, extraRows: ControlSetItem[][] = []): ControlPanelSectionConfig {
  const flagNote = words.flagNote ? ` ${words.flagNote}` : '';
  return {
    label: t('Limits'),
    expanded: true,
    controlSetRows: [
      [
        {
          name: 'baseline_mode',
          config: {
            type: 'SelectControl',
            label: t('Compute limits from'),
            default: 'all',
            clearable: false,
            choices: [
              ['all', t('All %s', words.plural)],
              ['first_n', t('First N %s', words.plural)],
              ['x_range', t('An x-axis range')],
              ['column', t('A flag column')],
            ],
            description: t(
              'Which %s the center line and limits are computed from. They are then applied to all of them. For ' +
                'ongoing monitoring prefer a fixed x-axis range or a flag column, so the limits do not move as new ' +
                'data arrives.',
              words.plural,
            ),
          },
        },
      ],
      [
        {
          name: 'baseline_n',
          config: {
            type: 'TextControl',
            isInt: true,
            label: t('Number of %s', words.plural),
            default: 20,
            description: t('The first N %s (in x order) set the limits.', words.plural),
            visibility: when('baseline_mode', 'first_n'),
          },
        },
      ],
      [
        {
          name: 'baseline_start',
          config: {
            type: 'TextControl',
            label: t('From x'),
            description: t('First x value of the baseline (inclusive). Leave empty to start at the beginning.'),
            visibility: when('baseline_mode', 'x_range'),
          },
        },
        {
          name: 'baseline_end',
          config: {
            type: 'TextControl',
            label: t('To x'),
            description: t('Last x value of the baseline (inclusive). Leave empty to run to the end.'),
            visibility: when('baseline_mode', 'x_range'),
          },
        },
      ],
      [
        {
          name: 'baseline_column',
          config: optionalColumn(
            t('Baseline flag column'),
            t('Boolean column; rows where it is true set the limits.') + flagNote,
            when('baseline_mode', 'column'),
          ),
        },
      ],
      [
        {
          name: 'exclude_mode',
          config: {
            type: 'SelectControl',
            label: t('Exclude from limits'),
            default: 'none',
            clearable: false,
            choices: [
              ['none', t('Nothing')],
              ['x', t('Listed x values')],
              ['column', t('Rows flagged in a column')],
            ],
            description: t(
              '%s with a known special cause can be left out of the limit calculation. They stay on the chart and ' +
                'are still checked against the limits.',
              words.plural.charAt(0).toUpperCase() + words.plural.slice(1),
            ),
          },
        },
      ],
      [
        {
          name: 'exclude_x',
          config: {
            type: 'TextControl',
            label: t('X values to exclude'),
            description: t('Comma-separated x values, e.g. 4, 17.'),
            visibility: when('exclude_mode', 'x'),
          },
        },
      ],
      [
        {
          name: 'exclude_column',
          config: optionalColumn(
            t('Exclusion flag column'),
            t('Boolean column; rows where it is true are left out of the limits.') + flagNote,
            when('exclude_mode', 'column'),
          ),
        },
      ],
      ...knownValueRows(known, words),
      ...extraRows,
      ...(known === 'columns' ? [] : phaseRows(words)),
    ],
  };
}

/** A WECO rule checkbox, ticked by default. */
export const ruleCheckbox = (name: string, label: string, description: string): ControlSetItem => ({
  name,
  config: { type: 'CheckboxControl', label, description, default: true },
});

const RULE_DESCRIPTIONS = [
  t('One point beyond 3 sigma (outside the control limits).'),
  t('Two of three points beyond 2 sigma, on the same side.'),
  t('Four of five points beyond 1 sigma, on the same side.'),
  t('Eight points in a row on one side of the center line.'),
];

/** The Signals section: rules 1-4 on the upper panel (`<upper>_rule_<k>`), and rule 1 on the lower panel if any. */
export function signalsSection(upper: { prefix: string; name: string }, lower?: { prefix: string; name: string }) {
  const upperRules = RULE_DESCRIPTIONS.map((description, index) =>
    ruleCheckbox(`${upper.prefix}_rule_${index + 1}`, t('Rule %s on %s', index + 1, upper.name), description),
  );
  const rows: ControlSetItem[][] = [upperRules.slice(0, 2), upperRules.slice(2, 4)];
  if (lower) {
    rows.push([
      ruleCheckbox(
        `${lower.prefix}_rule_1`,
        t('Rule 1 on %s', lower.name),
        t(
          'A %s above its upper limit. Rules 2-4 do not apply to ranges, which are skewed (and, for moving ranges, ' +
            'overlap).',
          lower.name,
        ),
      ),
    ]);
  }
  return { label: t('Signals (Western Electric rules)'), expanded: false, controlSetRows: rows };
}

const textControl = (name: string, label: string, description: string) => ({
  name,
  config: { type: 'TextControl', label, description, default: '', renderTrigger: true },
});

function yRangeDescription(percent: boolean): string {
  return t(
    'Optional. A fixed range of the upper panel, so that charts of the same measurement use the same scale%s. The ' +
      'range grows when a point, a limit or a specification limit is outside it, so that no point is hidden.',
    percent ? t(' (a proportion: 0.05 for 5%%)') : '',
  );
}

/**
 * The Axes section: axis titles (empty keeps the default title), the Y-axis title from a column, the number format and
 * unit of the values, and a fixed Y-axis range. All are optional.
 */
export function axesSection(lower?: { name: string }, percent = false): ControlPanelSectionConfig {
  const rows: ControlSetItem[][] = [
    [
      textControl('x_axis_title', t('X-axis title'), t('Leave empty to use the name of the x-axis column.')),
      textControl('y_axis_title', t('Y-axis title'), t('Leave empty to use the name of the values.')),
    ],
  ];
  if (lower) {
    rows.push([
      textControl('lower_axis_title', t('%s panel title', lower.name), t('Leave empty to use "%s".', lower.name)),
    ]);
  }
  rows.push(
    [
      {
        name: 'y_axis_title_column',
        config: optionalColumn(
          t('Y-axis title from column'),
          t(
            'Optional. A column that names what is measured, for example `measurement` in a table with one row per ' +
              'measured value. When the chart shows one value of the column (for example with a filter on it), ' +
              'that value is the Y-axis title. When it shows more than one, the chart shows a warning: limits from ' +
              'different measurements together are wrong.',
          ),
          () => true,
        ),
      },
    ],
    [
      {
        name: 'number_format',
        config: {
          type: 'SelectControl',
          freeForm: true,
          clearable: true,
          label: t('Number format'),
          default: null,
          renderTrigger: true,
          choices: D3_FORMAT_OPTIONS,
          description: `${t(
            'Format of the values on the axis, in the tooltip and on the limit labels. Leave empty for 5 ' +
              'significant digits%s.',
            percent ? t(' (percentages on this chart)') : '',
          )} ${D3_FORMAT_DOCS}`,
        },
      },
      textControl('unit', t('Unit'), t('Optional. Shown after the values and in the Y-axis title, for example "mm".')),
    ],
    [
      numberControl('y_axis_min', t('Y-axis minimum'), yRangeDescription(percent), { renderTrigger: true }),
      numberControl('y_axis_max', t('Y-axis maximum'), yRangeDescription(percent), { renderTrigger: true }),
    ],
  );
  return { label: t('Axes'), expanded: false, controlSetRows: rows };
}

/**
 * The Specification section: spec limits and target, typed or from columns. With a spec limit, the limits summary of a
 * variables chart shows the capability (`capability`); the p chart only draws the lines.
 */
export function specSection(capability: boolean): ControlPanelSectionConfig {
  const limitDescription =
    t(
      'Optional. Specification limits express what the customer requires; they are not control limits and play no ' +
        'part in the signals.',
    ) + (capability ? '' : t(' A proportion: 0.05 is 5%.'));
  const capabilityNote = capability
    ? t(' With a spec limit, the limits summary shows Cp, Cpk, Pp and Ppk, from the spec limits of the latest point.')
    : '';
  const columnDescription = (name: string) =>
    t(
      'Optional. A column with the %s of each row, as it was when the unit was made: a change of the spec does not ' +
        'change the past. It replaces the typed value; the typed value fills the rows where the column is empty.',
      name,
    );
  return {
    label: t('Specification'),
    expanded: false,
    description: t('Spec limits and target, typed or from columns. Leave empty to draw none.') + capabilityNote,
    controlSetRows: [
      [
        numberControl('lsl', t('Lower specification limit (LSL)'), limitDescription),
        numberControl('usl', t('Upper specification limit (USL)'), limitDescription),
      ],
      [
        numberControl(
          'target',
          t('Target'),
          t('Optional. The nominal value of the design, for example 2.50 in "2.50 ± 0.05". Drawn as a line.'),
        ),
      ],
      [
        { name: 'lsl_column', config: optionalColumn(t('LSL column'), columnDescription(t('LSL')), () => true) },
        { name: 'usl_column', config: optionalColumn(t('USL column'), columnDescription(t('USL')), () => true) },
      ],
      [
        {
          name: 'target_column',
          config: optionalColumn(t('Target column'), columnDescription(t('target')), () => true),
        },
      ],
    ],
  };
}

/** The Display section (render only): lower panel toggle and height share, shading, zones, rule numbers, summary. */
export function displaySection(lower?: { control: string; name: string; upperName: string }): ControlPanelSectionConfig {
  return {
    label: t('Display'),
    expanded: false,
    controlSetRows: [
      ...(lower
        ? [
            [
              {
                name: lower.control,
                config: {
                  type: 'CheckboxControl',
                  label: t('Show %s panel', lower.name),
                  default: true,
                  renderTrigger: true,
                  description: t('Draw the %s chart below the %s chart.', lower.name, lower.upperName),
                },
              },
            ],
            [
              {
                name: 'x_panel_share',
                config: {
                  type: 'SliderControl',
                  label: t('%s panel height (%%)', lower.upperName),
                  min: 30,
                  max: 85,
                  step: 5,
                  default: 60,
                  renderTrigger: true,
                  description: t('Share of the chart height given to the %s panel; the %s panel gets the rest.',
                    lower.upperName, lower.name),
                  visibility: when(lower.control, true),
                },
              },
            ],
          ]
        : []),
      [
        {
          name: 'shade_baseline',
          config: {
            type: 'CheckboxControl',
            label: t('Shade the baseline'),
            default: true,
            renderTrigger: true,
            description: t('Shade the points the limits were computed from.'),
          },
        },
        {
          name: 'show_zones',
          config: {
            type: 'CheckboxControl',
            label: t('Show 1 and 2 sigma zones'),
            default: false,
            renderTrigger: true,
            description: t('Draw the zone lines the Western Electric rules 2 and 3 refer to.'),
          },
        },
      ],
      [
        {
          name: 'show_rule_numbers',
          config: {
            type: 'CheckboxControl',
            label: t('Show rule numbers'),
            default: true,
            renderTrigger: true,
            description: t('Write the numbers of the rules a point breaks next to it, for example "1" or "2,4".'),
          },
        },
        {
          name: 'show_limits_summary',
          config: {
            type: 'CheckboxControl',
            label: t('Show the limits summary'),
            default: true,
            renderTrigger: true,
            description: t(
              'A line above the chart with the center line and limits of each panel, the sigma the limits use, and ' +
                'the points they come from. Copy these values into the known values to lock the limits.',
            ),
          },
        },
      ],
    ],
  };
}
