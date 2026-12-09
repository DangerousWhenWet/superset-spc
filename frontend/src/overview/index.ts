import { t } from '@apache-superset/core/translation';
import { Behavior, ChartMetadata, ChartPlugin } from '@superset-ui/core';
import buildQuery from './buildQuery';
import controlPanel from './controlPanel';
import transformProps from './transformProps';
import { SpcOverviewFormData } from '../types';
import thumbnail from '../images/overview.png';
import thumbnailDark from '../images/overview-dark.png';

const metadata = new ChartMetadata({
  behaviors: [Behavior.InteractiveChart, Behavior.DrillToDetail],
  category: t('Table'),
  description: t(
    'SPC overview: an XmR control chart for each measurement, as one table row per measurement with its status, ' +
      'its signals, its latest value and limits, and a small chart. The rows with signals come first. Click a row ' +
      'to filter the dashboard to that measurement.',
  ),
  name: t('SPC Overview'),
  tags: [t('Statistical'), t('Report'), t('Table'), t('Advanced-Analytics')],
  thumbnail,
  thumbnailDark,
});

export default class SpcOverviewChartPlugin extends ChartPlugin<SpcOverviewFormData> {
  constructor() {
    super({
      buildQuery,
      controlPanel,
      loadChart: () => import('../chart/SpcOverview'),
      metadata,
      transformProps,
    });
  }
}
