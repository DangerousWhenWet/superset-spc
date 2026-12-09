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
          name: 'nonconforming_metric',
          config: {
            ...sharedControls.metric,
            label: t('Nonconforming'),
            description: t(
              'Number of nonconforming (defective) items in each subgroup, e.g. SUM(defective) or COUNT(*) with a ' +
                'filter on the failures.',
            ),
          },
        },
      ],
      [
        {
          name: 'inspected_metric',
          config: {
            ...sharedControls.metric,
            label: t('Inspected'),
            description: t(
              'Number of items inspected in each subgroup, e.g. SUM(sample_size) or COUNT(*). Subgroups with ' +
                'nothing inspected are left out.',
            ),
          },
        },
      ],
    ]),
    tooltipSection(true),
    limitsSection(SUBGROUP_WORDS, 'p'),
    signalsSection({ prefix: 'p', name: 'p' }),
    specSection(false),
    sections.annotationsAndLayersControls,
    axesSection(undefined, true),
    displaySection(),
  ],
  controlOverrides: SUBGROUP_CONTROL_OVERRIDES,
};

export default config;
