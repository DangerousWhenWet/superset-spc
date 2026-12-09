import { t } from '@apache-superset/core/translation';
import { ControlPanelConfig, D3_FORMAT_DOCS, D3_FORMAT_OPTIONS, sharedControls } from '@superset-ui/chart-controls';
import { limitsSection, optionalColumn, signalsSection } from '../shared/controls';
import { DRILL_METRICS_CONTROL } from '../shared/drill';
import { DEFAULT_RECENT, DEFAULT_TREND } from './buildQuery';

const entity = (name: string, label: string, description: string) => ({
  name,
  config: { ...sharedControls.entity, label, description },
});

const integer = (name: string, label: string, defaultValue: number, description: string, renderTrigger = false) => ({
  name,
  config: { type: 'TextControl', isInt: true, label, default: defaultValue, description, renderTrigger },
});

const config: ControlPanelConfig = {
  controlPanelSections: [
    {
      label: t('Query'),
      expanded: true,
      controlSetRows: [
        [
          entity(
            'series_column',
            t('Series'),
            t(
              'Column that names what is measured, for example `measurement` in a table with one row per measured ' +
                'value. The chart makes an XmR chart for each value of this column, with its own limits.',
            ),
          ),
        ],
        [
          entity(
            'x_column',
            t('X-axis'),
            t('Column giving the order of the observations, such as a timestamp or a serial number.'),
          ),
        ],
        [entity('value_column', t('Value'), t('Column holding one individual measurement per row.'))],
        ['adhoc_filters'],
        [
          {
            name: 'row_limit',
            config: {
              ...sharedControls.row_limit,
              label: t('Row limit'),
              default: 50000,
              description: t(
                'The latest N rows of all series together. If the limit cuts rows, the oldest points are left ' +
                  'out and the chart shows a note: base the limits on a fixed period or on known values, so that ' +
                  'they do not drift.',
              ),
            },
          },
        ],
      ],
    },
    limitsSection({ plural: t('points') }, 'columns'),
    signalsSection({ prefix: 'x', name: 'X' }, { prefix: 'mr', name: 'mR' }),
    {
      label: t('Overview'),
      expanded: true,
      controlSetRows: [
        [
          integer(
            'recent_points',
            t('Latest points to check'),
            DEFAULT_RECENT,
            t('A series has the status "Signal" when one of its latest N points has a signal.'),
          ),
          integer(
            'trend_points',
            t('Points in the small chart'),
            DEFAULT_TREND,
            t('The number of latest points that the small chart of each row shows.'),
          ),
        ],
        [
          {
            name: 'lsl_column',
            config: optionalColumn(
              t('LSL column'),
              t(
                'Optional. A column with the lower specification limit. The latest value of each series gives ' +
                  'its Cpk. Without spec limits, the chart shows no Cpk.',
              ),
              () => true,
            ),
          },
          {
            name: 'usl_column',
            config: optionalColumn(
              t('USL column'),
              t('Optional. A column with the upper specification limit. With only one limit, Cpk uses that side.'),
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
              description: `${t('Format of the values. Leave empty for 5 significant digits.')} ${D3_FORMAT_DOCS}`,
            },
          },
        ],
        [
          {
            name: 'only_signals',
            config: {
              type: 'CheckboxControl',
              label: t('Show only series with signals'),
              default: false,
              renderTrigger: true,
              description: t('Hide the series that are in control. The rows with signals are always at the top.'),
            },
          },
        ],
        [DRILL_METRICS_CONTROL],
      ],
    },
  ],
};

export default config;
