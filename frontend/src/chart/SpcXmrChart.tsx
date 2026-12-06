import { useEffect, useRef } from 'react';
// echarts' `use` registers chart components; renamed so it is not mistaken for a React hook
import { EChartsType, init, use as registerEchartsComponents } from 'echarts/core';
import { BarChart, LineChart } from 'echarts/charts';
import {
  DataZoomComponent,
  GridComponent,
  TitleComponent,
  TooltipComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { SpcXmrChartProps } from '../types';

registerEchartsComponents([
  BarChart,
  LineChart,
  GridComponent,
  TooltipComponent,
  DataZoomComponent,
  TitleComponent,
  CanvasRenderer,
]);

/** Thin ECharts host: all of the chart's content comes from transformProps (see plugin/xmrOption.ts). */
export default function SpcXmrChart({ width, height, echartOptions }: SpcXmrChartProps) {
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

  return <div ref={divRef} style={{ width, height }} data-test="spc-xmr-chart" />;
}
