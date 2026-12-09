import { t } from '@apache-superset/core/translation';
import { AnnotationType, Behavior, ChartMetadata, ChartPlugin } from '@superset-ui/core';
import buildQuery from './buildQuery';
import controlPanel from './controlPanel';
import transformProps from './transformProps';
import { SpcXbarSFormData } from '../types';
import thumbnail from '../images/xbar-s.png';
import thumbnailDark from '../images/xbar-s-dark.png';

const metadata = new ChartMetadata({
  behaviors: [Behavior.DrillToDetail],
  supportedAnnotationTypes: [AnnotationType.Event, AnnotationType.Interval],
  category: t('Evolution'),
  description: t(
    'Averages and standard deviations (X̄-S) control chart for measurements taken in subgroups, such as parts per ' +
      'lot or per hour; preferred over X̄-R for subgroups of ten or more. Limits follow each subgroup\'s size, and ' +
      'Western Electric rules flag signals of change.',
  ),
  name: t('X̄-S Chart'),
  tags: [t('Statistical'), t('Time'), t('Trend'), t('Advanced-Analytics')],
  thumbnail,
  thumbnailDark,
});

export default class SpcXbarSChartPlugin extends ChartPlugin<SpcXbarSFormData> {
  constructor() {
    super({
      buildQuery,
      controlPanel,
      loadChart: () => import('../chart/SpcChart'),
      metadata,
      transformProps,
    });
  }
}
