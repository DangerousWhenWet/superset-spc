import { t } from '@apache-superset/core/translation';
import {
  ControlPanelSectionConfig,
  ControlPanelsContainerProps,
  ControlSetItem,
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

/** Known values ("standards given") the chart accepts instead of estimating them. */
export type KnownValues = 'center_sigma' | 'p';

function knownValueRows(known: KnownValues): ControlSetItem[][] {
  if (known === 'p') {
    return [[
      numberControl('known_p', t('Known proportion'), t(
        'Use this proportion nonconforming as the center line (a standard or target, between 0 and 1) instead of ' +
          'the overall proportion. Leave empty to compute it.',
      )),
    ]];
  }
  return [[
    numberControl('known_center', t('Known center'), t(
      'Use this center line instead of the average (a standard or target). Leave empty to compute it.',
    )),
    numberControl('known_sigma', t('Known sigma'), t(
      'Use this process standard deviation instead of estimating it from the ranges. Leave empty to compute it.',
    )),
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
      ...knownValueRows(known),
      ...extraRows,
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

/** The Display section (render only): lower panel toggle and height share, shading, zones, specification limits. */
export function displaySection(lower?: { control: string; name: string; upperName: string }): ControlPanelSectionConfig {
  const specDescription = t(
    'Optional. Specification limits express what the customer requires; they are not control limits and play no ' +
      'part in the signals.',
  );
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
        numberControl('lsl', t('Lower specification limit (LSL)'), specDescription, { renderTrigger: true }),
        numberControl('usl', t('Upper specification limit (USL)'), specDescription, { renderTrigger: true }),
      ],
    ],
  };
}
