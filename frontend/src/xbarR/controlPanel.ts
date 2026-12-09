import { t } from '@apache-superset/core/translation';
import { ControlPanelConfig, sections, sharedControls } from '@superset-ui/chart-controls';
import { axesSection, displaySection, limitsSection, signalsSection, specSection } from '../shared/controls';
import { SUBGROUP_CONTROL_OVERRIDES, SUBGROUP_WORDS, subgroupQuerySection } from '../shared/subgroup';
import { tooltipSection } from '../shared/tooltip';

const config: ControlPanelConfig = {
  controlPanelSections: [
    subgroupQuerySection([
      [
        {
          name: 'value_column',
          config: {
            ...sharedControls.entity,
            label: t('Value'),
            description: t(
              'Column holding the individual measurements. Each subgroup is summarized by its size, average and ' +
                'range (maximum - minimum). The data should come from a single process stream: filter to one line ' +
                'or machine, and clone the chart for others.',
            ),
          },
        },
      ],
    ]),
    tooltipSection(true),
    limitsSection(SUBGROUP_WORDS, 'center_sigma', [
      [
        {
          name: 'sigma_method',
          config: {
            type: 'SelectControl',
            label: t('Sigma estimate'),
            default: 'mvlue',
            clearable: false,
            choices: [
              ['mvlue', t('Precision-weighted ranges (MVLUE)')],
              ['uwave', t('Average of ranges (UWAVE)')],
            ],
            description: t(
              'How the process standard deviation is estimated from the subgroup ranges, each divided by d2 for its ' +
                'size. MVLUE weights larger subgroups more, as their ranges are more precise; UWAVE takes a plain ' +
                'average. They agree when all subgroups have the same size.',
            ),
          },
        },
      ],
    ]),
    signalsSection({ prefix: 'xbar', name: 'X̄' }, { prefix: 'r', name: t('range') }),
    specSection(true),
    sections.annotationsAndLayersControls,
    axesSection({ name: t('Range') }),
    displaySection({ control: 'show_r', name: t('range'), upperName: t('Averages') }),
  ],
  controlOverrides: SUBGROUP_CONTROL_OVERRIDES,
};

export default config;
