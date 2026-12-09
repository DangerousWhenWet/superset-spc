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
                'standard deviation (STDDEV_SAMP, which Superset supports on PostgreSQL, MySQL, DuckDB and a few ' +
                'other databases; elsewhere, use a custom SQL column). The data should come from a single process ' +
                'stream: filter to one line or machine, and clone the chart for others.',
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
              ['mvlue', t('Precision-weighted standard deviations (MVLUE)')],
              ['uwave', t('Average of standard deviations (UWAVE)')],
              ['rmsdf', t('Pooled standard deviation (RMSDF)')],
            ],
            description: t(
              'How the process standard deviation is estimated from the subgroup standard deviations, each divided ' +
                'by c4 for its size. MVLUE weights larger subgroups more, as their standard deviations are more ' +
                'precise; UWAVE takes a plain average; RMSDF pools the variances. MVLUE and UWAVE agree when all ' +
                'subgroups have the same size.',
            ),
          },
        },
      ],
    ]),
    signalsSection({ prefix: 'xbar', name: 'X̄' }, { prefix: 's', name: t('standard deviation') }),
    specSection(true),
    sections.annotationsAndLayersControls,
    axesSection({ name: t('Standard deviation') }),
    displaySection({ control: 'show_s', name: t('standard deviation'), upperName: t('Averages') }),
  ],
  controlOverrides: SUBGROUP_CONTROL_OVERRIDES,
};

export default config;
