import { t } from '@apache-superset/core/translation';
import { AnnotationType, Behavior, ChartMetadata, ChartPlugin } from '@superset-ui/core';
import buildQuery from './buildQuery';
import controlPanel from './controlPanel';
import transformProps from './transformProps';
import { SpcXbarRFormData } from '../types';
import thumbnail from '../images/xbar-r.png';
import thumbnailDark from '../images/xbar-r-dark.png';

const metadata = new ChartMetadata({
  behaviors: [Behavior.DrillToDetail],
  supportedAnnotationTypes: [AnnotationType.Event, AnnotationType.Interval],
  category: t('Evolution'),
  description: t(
    'Averages and ranges (X̄-R) control chart for measurements taken in subgroups, such as a few parts per lot or ' +
      'per hour. Limits follow each subgroup\'s size, and Western Electric rules flag signals of change.',
  ),
  name: t('X̄-R Chart'),
  tags: [t('Statistical'), t('Time'), t('Trend'), t('Advanced-Analytics')],
  thumbnail,
  thumbnailDark,
});

export default class SpcXbarRChartPlugin extends ChartPlugin<SpcXbarRFormData> {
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
