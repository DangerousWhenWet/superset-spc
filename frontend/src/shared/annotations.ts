import {
  AnnotationData,
  AnnotationLayer,
  AnnotationOpacity,
  AnnotationSourceType,
  AnnotationType,
} from '@superset-ui/core';
import { SpcRow } from '../types';

/**
 * An event or interval from a Superset annotation layer, placed on the points of the chart: `start` is the index of
 * the first point at or after its time; an interval covers the points `start` to `end` (inclusive).
 */
export interface SpcEvent {
  layer: string;
  title: string;
  descriptions: string[];
  interval: boolean;
  start: number;
  end: number;
  color?: string;
  lineType: 'solid' | 'dashed' | 'dotted' | number[];
  width: number;
  opacity: number;
  showLabel: boolean;
}

/** The columns of a native annotation layer's records. */
const NATIVE = { time: 'start_dttm', end: 'end_dttm', title: 'short_descr', descriptions: ['long_descr'] };

const LINE_TYPES: Record<string, SpcEvent['lineType']> = {
  solid: 'solid',
  dashed: 'dashed',
  dotted: 'dotted',
  longDashed: [10, 6],
};

const OPACITIES: Record<string, number> = {
  [AnnotationOpacity.Low]: 0.2,
  [AnnotationOpacity.Medium]: 0.5,
  [AnnotationOpacity.High]: 0.8,
};

/** A value to compare: numbers (e.g. epoch milliseconds, serial numbers) and dates as numbers; other text as text. */
function comparable(value: unknown): number | string | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  const text = String(value).trim();
  if (text !== '' && Number.isFinite(Number(text))) return Number(text);
  const date = Date.parse(text);
  return Number.isNaN(date) ? text : date;
}

/** Index of the first point at or after `value`; for text, the first point with the same value. -1 if none. */
function firstFrom(xs: (number | string | undefined)[], value: number | string): number {
  if (typeof value === 'string') return xs.findIndex(x => x === value);
  return xs.findIndex(x => typeof x === 'number' && x >= value);
}

/** Index of the last point at or before `value`; for text, the last point with the same value. -1 if none. */
function lastUntil(xs: (number | string | undefined)[], value: number | string): number {
  for (let index = xs.length - 1; index >= 0; index -= 1) {
    const x = xs[index];
    if (typeof value === 'string' ? x === value : typeof x === 'number' && x <= value) return index;
  }
  return -1;
}

function textOf(value: unknown): string {
  return value === null || value === undefined ? '' : String(value);
}

/**
 * The events and intervals of the shown event and interval layers, placed on the points by their x values (`xKey`).
 * The x values and the event times must be of the same kind: times (a time x-axis and a native layer, or a time
 * column of a table chart), or numbers or text (e.g. a batch number column of a table chart). Events outside the
 * points are left out; an interval is clipped to the points, and an interval between two points is drawn as an event.
 */
export function placeEvents(
  layers: AnnotationLayer[] | undefined,
  annotationData: AnnotationData | undefined,
  rows: SpcRow[],
  xKey: string,
): SpcEvent[] {
  if (!layers || !annotationData || rows.length === 0 || !xKey) return [];
  const xs = rows.map(row => comparable(row[xKey]));
  const events: SpcEvent[] = [];
  layers.forEach(layer => {
    const kind = layer.annotationType;
    if (!layer.show || (kind !== AnnotationType.Event && kind !== AnnotationType.Interval)) return;
    const columns =
      layer.sourceType === AnnotationSourceType.Table
        ? {
            time: layer.timeColumn ?? '',
            end: layer.intervalEndColumn ?? '',
            title: layer.titleColumn ?? '',
            descriptions: layer.descriptionColumns ?? [],
          }
        : NATIVE;
    const records = (annotationData[layer.name] as { records?: Record<string, unknown>[] } | undefined)?.records ?? [];
    records.forEach(record => {
      const time = comparable(record[columns.time]);
      if (time === undefined) return;
      const start = firstFrom(xs, time);
      const beforeFirst = typeof time === 'number' && typeof xs[0] === 'number' && time < xs[0];
      // after the last point; or an event before the first point (an interval from before it is clipped)
      if (start < 0 || (kind === AnnotationType.Event && beforeFirst)) return;
      let end = start;
      let interval = false;
      if (kind === AnnotationType.Interval) {
        const until = comparable(record[columns.end]);
        end = until === undefined ? start : lastUntil(xs, until);
        interval = end >= start;
        if (!interval) {
          if (end < 0) return; // the whole interval is before the first point
          end = start;
        }
      }
      events.push({
        layer: layer.name,
        title: textOf(record[columns.title]),
        descriptions: columns.descriptions.map(column => textOf(record[column])).filter(Boolean),
        interval,
        start,
        end,
        color: layer.color || undefined,
        lineType: LINE_TYPES[layer.style] ?? 'dashed',
        width: layer.width || 1,
        opacity: OPACITIES[layer.opacity ?? ''] ?? (interval ? 0.2 : 1),
        showLabel: layer.showLabel !== false,
      });
    });
  });
  return events;
}

/** The text of an event in the tooltip of a point: "<layer>: <title> – <descriptions>". */
export function eventText(event: SpcEvent): string {
  const title = [event.title, ...event.descriptions].filter(Boolean).join(' – ');
  return title ? `${event.layer}: ${title}` : event.layer;
}
