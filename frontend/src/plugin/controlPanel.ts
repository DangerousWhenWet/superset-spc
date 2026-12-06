import { t } from '@apache-superset/core/translation';
import {
  ControlPanelConfig,
  ControlPanelsContainerProps,
  sharedControls,
} from '@superset-ui/chart-controls';

/** Visibility helper: show a control only while another control has a given value. */
const when =
  (control: string, value: unknown) =>
  ({ controls }: ControlPanelsContainerProps) =>
    controls?.[control]?.value === value;

/** An optional single-column picker (the shared entity control requires a value). */
const optionalColumn = (label: string, description: string, visibility: ReturnType<typeof when>) => ({
  ...sharedControls.entity,
  label,
  description,
  validators: [],
  default: null,
  visibility,
});

const ruleCheckbox = (name: string, label: string, description: string) => ({
  name,
  config: { type: 'CheckboxControl', label, description, default: true },
});

const config: ControlPanelConfig = {
  controlPanelSections: [
    {
      label: t('Query'),
      expanded: true,
      controlSetRows: [
        [
          {
            name: 'x_column',
            config: {
              ...sharedControls.entity,
              label: t('X-axis'),
              description: t(
                'Column giving the order of the observations, such as a timestamp or a batch number.',
              ),
            },
          },
        ],
        [
          {
            name: 'value_column',
            config: {
              ...sharedControls.entity,
              label: t('Value'),
              description: t(
                'Column holding one individual measurement per row. The data should come from a single ' +
                  'process stream: filter to one line or machine, and clone the chart for others.',
              ),
            },
          },
        ],
        ['adhoc_filters'],
        [
          {
            name: 'row_limit',
            config: {
              ...sharedControls.row_limit,
              label: t('Latest N points'),
              default: 500,
              description: t(
                'Show the most recent N observations. When older data falls outside this window, base the ' +
                  'limits on a fixed period or on known values so they do not drift.',
              ),
            },
          },
        ],
      ],
    },
    {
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
                ['all', t('All points')],
                ['first_n', t('First N points')],
                ['x_range', t('An x-axis range')],
                ['column', t('A flag column')],
              ],
              description: t(
                'Which points the center line and limits are computed from. They are then applied to every ' +
                  'point. For ongoing monitoring prefer a fixed x-axis range or a flag column, so the limits do ' +
                  'not move as new data arrives.',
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
              label: t('Number of points'),
              default: 20,
              description: t('The first N points (in x order) set the limits.'),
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
              t('Boolean column; rows where it is true set the limits.'),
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
                'Points with a known special cause can be left out of the limit calculation. They stay on ' +
                  'the chart and are still checked against the limits.',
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
              t('Boolean column; rows where it is true are left out of the limits.'),
              when('exclude_mode', 'column'),
            ),
          },
        ],
        [
          {
            name: 'known_center',
            config: {
              type: 'TextControl',
              isFloat: true,
              label: t('Known center'),
              description: t(
                'Use this center line instead of the average (a standard or target). Leave empty to compute it.',
              ),
            },
          },
          {
            name: 'known_sigma',
            config: {
              type: 'TextControl',
              isFloat: true,
              label: t('Known sigma'),
              description: t(
                'Use this process standard deviation instead of estimating it from the moving ranges. ' +
                  'Leave empty to compute it.',
              ),
            },
          },
        ],
      ],
    },
    {
      label: t('Signals (Western Electric rules)'),
      expanded: false,
      controlSetRows: [
        [
          ruleCheckbox('x_rule_1', t('Rule 1 on X'), t('One point beyond 3 sigma (outside the control limits).')),
          ruleCheckbox('x_rule_2', t('Rule 2 on X'), t('Two of three points beyond 2 sigma, on the same side.')),
        ],
        [
          ruleCheckbox('x_rule_3', t('Rule 3 on X'), t('Four of five points beyond 1 sigma, on the same side.')),
          ruleCheckbox('x_rule_4', t('Rule 4 on X'), t('Eight points in a row on one side of the center line.')),
        ],
        [
          ruleCheckbox(
            'mr_rule_1',
            t('Rule 1 on mR'),
            t(
              'A moving range above its upper limit. Rules 2-4 do not apply to moving ranges, which are ' +
                'skewed and overlap.',
            ),
          ),
        ],
      ],
    },
    {
      label: t('Display'),
      expanded: false,
      controlSetRows: [
        [
          {
            name: 'show_mr',
            config: {
              type: 'CheckboxControl',
              label: t('Show moving range panel'),
              default: true,
              renderTrigger: true,
              description: t('Draw the moving range (mR) chart below the individuals (X) chart.'),
            },
          },
        ],
        [
          {
            name: 'x_panel_share',
            config: {
              type: 'SliderControl',
              label: t('Individuals panel height (%)'),
              min: 30,
              max: 85,
              step: 5,
              default: 60,
              renderTrigger: true,
              description: t('Share of the chart height given to the X panel; the mR panel gets the rest.'),
              visibility: when('show_mr', true),
            },
          },
        ],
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
            name: 'lsl',
            config: {
              type: 'TextControl',
              isFloat: true,
              label: t('Lower specification limit (LSL)'),
              renderTrigger: true,
              description: t(
                'Optional. Specification limits express what the customer requires; they are not control ' +
                  'limits and play no part in the signals.',
              ),
            },
          },
          {
            name: 'usl',
            config: {
              type: 'TextControl',
              isFloat: true,
              label: t('Upper specification limit (USL)'),
              renderTrigger: true,
              description: t(
                'Optional. Specification limits express what the customer requires; they are not control ' +
                  'limits and play no part in the signals.',
              ),
            },
          },
        ],
      ],
    },
  ],
};

export default config;
