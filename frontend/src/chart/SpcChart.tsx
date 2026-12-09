import { useEffect, useRef } from 'react';
// echarts' `use` registers chart components; renamed so it is not mistaken for a React hook
import { type ECElementEvent, EChartsType, init, use as registerEchartsComponents } from 'echarts/core';
import { BarChart, CustomChart, LineChart } from 'echarts/charts';
import {
  DataZoomComponent,
  GridComponent,
  TitleComponent,
  TooltipComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { SpcChartProps } from '../types';

registerEchartsComponents([
  BarChart,
  CustomChart,
  LineChart,
  GridComponent,
  TooltipComponent,
  DataZoomComponent,
  TitleComponent,
  CanvasRenderer,
]);

/** Thin ECharts host shared by the SPC charts: all of the content comes from transformProps (see shared/controlChartOption.ts). */
export default function SpcChart({ width, height, echartOptions, onContextMenu, pointFilters }: SpcChartProps) {
  const divRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<EChartsType | null>(null);

  useEffect(() => {
    if (!divRef.current) return undefined;
    const chart = init(divRef.current);
    chartRef.current = chart;
    return () => {
      chart.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    chartRef.current?.resize({ width, height });
  }, [width, height]);

  useEffect(() => {
    chartRef.current?.setOption(echartOptions, { notMerge: true });
  }, [echartOptions]);

  // right-click on a point: Superset's context menu, with "Drill to detail" for the rows of that point
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !onContextMenu || !pointFilters) return undefined;
    const handler = (params: ECElementEvent) => {
      if (params.componentType !== 'series' || typeof params.dataIndex !== 'number') return;
      params.event?.stop();
      const pointer = params.event?.event as MouseEvent | undefined;
      if (!pointer) return;
      onContextMenu(pointer.clientX, pointer.clientY, { drillToDetail: pointFilters(params.dataIndex) });
    };
    chart.on('contextmenu', handler);
    return () => {
      chart.off('contextmenu', handler);
    };
  }, [onContextMenu, pointFilters]);

  return <div ref={divRef} style={{ width, height }} data-test="spc-chart" />;
}
