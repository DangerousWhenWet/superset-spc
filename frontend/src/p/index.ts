import { t } from '@apache-superset/core/translation';
import { AnnotationType, Behavior, ChartMetadata, ChartPlugin } from '@superset-ui/core';
import buildQuery from './buildQuery';
import controlPanel from './controlPanel';
import transformProps from './transformProps';
import { SpcPFormData } from '../types';
import thumbnail from '../images/p.png';
import thumbnailDark from '../images/p-dark.png';

const metadata = new ChartMetadata({
  behaviors: [Behavior.DrillToDetail],
  supportedAnnotationTypes: [AnnotationType.Event, AnnotationType.Interval],
  category: t('Evolution'),
  description: t(
    'p control chart for the proportion of nonconforming items per subgroup (e.g. defective units per lot or per ' +
      'day). Limits follow each subgroup\'s size, and Western Electric rules flag signals of change.',
  ),
  name: t('p Chart'),
  tags: [t('Statistical'), t('Time'), t('Trend'), t('Advanced-Analytics')],
  thumbnail,
  thumbnailDark,
});

export default class SpcPChartPlugin extends ChartPlugin<SpcPFormData> {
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
