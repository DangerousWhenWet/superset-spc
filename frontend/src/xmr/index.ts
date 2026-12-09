import { t } from '@apache-superset/core/translation';
import { AnnotationType, Behavior, ChartMetadata, ChartPlugin } from '@superset-ui/core';
import buildQuery from './buildQuery';
import controlPanel from './controlPanel';
import transformProps from './transformProps';
import { SpcXmrFormData } from '../types';
import thumbnail from '../images/xmr.png';
import thumbnailDark from '../images/xmr-dark.png';

const metadata = new ChartMetadata({
  behaviors: [Behavior.DrillToDetail],
  supportedAnnotationTypes: [AnnotationType.Event, AnnotationType.Interval],
  category: t('Evolution'),
  description: t(
    'Individuals and moving range (XmR) control chart. Shows whether a process is stable: natural process ' +
      'limits come from the data (or known values), and Western Electric rules flag signals of change.',
  ),
  name: t('XmR Chart'),
  tags: [t('Statistical'), t('Time'), t('Trend'), t('Advanced-Analytics')],
  thumbnail,
  thumbnailDark,
});

export default class SpcXmrChartPlugin extends ChartPlugin<SpcXmrFormData> {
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
