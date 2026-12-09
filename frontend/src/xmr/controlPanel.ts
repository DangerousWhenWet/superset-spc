import { t } from '@apache-superset/core/translation';
import { ControlPanelConfig, sections, sharedControls } from '@superset-ui/chart-controls';
import { axesSection, displaySection, limitsSection, signalsSection, specSection } from '../shared/controls';
import { tooltipSection } from '../shared/tooltip';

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
    tooltipSection(false),
    limitsSection({ plural: t('points') }, 'center_sigma'),
    signalsSection({ prefix: 'x', name: 'X' }, { prefix: 'mr', name: 'mR' }),
    specSection(true),
    sections.annotationsAndLayersControls,
    axesSection({ name: t('Moving range') }),
    displaySection({ control: 'show_mr', name: t('moving range'), upperName: t('Individuals') }),
  ],
};

export default config;
