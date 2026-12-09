import {
  AnnotationLayer,
  AnnotationOpacity,
  AnnotationSourceType,
  AnnotationStyle,
  AnnotationType,
} from '@superset-ui/core';
import { eventText, placeEvents } from '../../src/shared/annotations';

const HOUR = 3600000;
const T0 = Date.UTC(2026, 2, 2, 6);
const rows = [0, 1, 2, 3, 4, 5].map(hour => ({ measured_at: T0 + hour * HOUR, batch: hour + 10 }));

const native = (annotationType: AnnotationType, extra: Partial<AnnotationLayer> = {}) =>
  ({
    name: 'Tool changes',
    annotationType,
    sourceType: AnnotationSourceType.Native,
    value: 1,
    show: true,
    showLabel: true,
    style: AnnotationStyle.Dashed,
    ...extra,
  }) as AnnotationLayer;

const record = (start: number, end: number, title: string) => ({
  start_dttm: start, end_dttm: end, short_descr: title, long_descr: `${title} details`, json_metadata: null,
});

test('a native event goes before the first point at or after its time', () => {
  const data = {
    'Tool changes': {
      records: [
        record(T0 + 2.5 * HOUR, T0 + 2.5 * HOUR, 'New insert'),
        record(T0 + 4 * HOUR, T0 + 4 * HOUR, 'Exactly at a point'),
        record(T0 - HOUR, T0 - HOUR, 'Before the first point'),
        record(T0 + 9 * HOUR, T0 + 9 * HOUR, 'After the last point'),
      ],
    },
  };
  const events = placeEvents([native(AnnotationType.Event)], data, rows, 'measured_at');
  expect(events.map(e => [e.title, e.start, e.end, e.interval])).toEqual([
    ['New insert', 3, 3, false],
    ['Exactly at a point', 4, 4, false],
  ]);
  expect(events[0]).toMatchObject({ lineType: 'dashed', opacity: 1, width: 1, descriptions: ['New insert details'] });
  expect(eventText(events[0])).toBe('Tool changes: New insert – New insert details');
});

test('an interval covers its points, clipped to the chart; an interval between two points becomes an event', () => {
  const data = {
    Maintenance: {
      records: [
        record(T0 + 0.5 * HOUR, T0 + 3 * HOUR, 'Spindle'),
        record(T0 - 2 * HOUR, T0 + 1 * HOUR, 'Started before'),
        record(T0 + 4.2 * HOUR, T0 + 4.4 * HOUR, 'Short'),
        record(T0 - 3 * HOUR, T0 - 2 * HOUR, 'All before'),
      ],
    },
  };
  const layer = native(AnnotationType.Interval, { name: 'Maintenance', opacity: AnnotationOpacity.Medium });
  expect(placeEvents([layer], data, rows, 'measured_at').map(e => [e.title, e.start, e.end, e.interval, e.opacity]))
    .toEqual([
      ['Spindle', 1, 3, true, 0.5],
      ['Started before', 0, 1, true, 0.5],
      ['Short', 5, 5, false, 0.5],
    ]);
});

test('a table chart source: its columns, and an x-axis that is not a time', () => {
  const layer = {
    ...native(AnnotationType.Event, { name: 'Lots' }),
    sourceType: AnnotationSourceType.Table,
    timeColumn: 'first_batch',
    titleColumn: 'lot',
    descriptionColumns: ['supplier', 'note'],
  } as AnnotationLayer;
  const data = { Lots: { records: [{ first_batch: 13, lot: 'L-77', supplier: 'Acme', note: null }] } };
  const [event] = placeEvents([layer], data, rows, 'batch');
  expect(event).toMatchObject({ start: 3, title: 'L-77', descriptions: ['Acme'] });
});

test('hidden layers, formula layers and missing data give no events', () => {
  const data = { 'Tool changes': { records: [record(T0 + HOUR, T0 + HOUR, 'x')] } };
  expect(placeEvents([native(AnnotationType.Event, { show: false })], data, rows, 'measured_at')).toEqual([]);
  expect(placeEvents([native(AnnotationType.Formula)], data, rows, 'measured_at')).toEqual([]);
  expect(placeEvents(undefined, data, rows, 'measured_at')).toEqual([]);
  expect(placeEvents([native(AnnotationType.Event)], undefined, rows, 'measured_at')).toEqual([]);
  expect(placeEvents([native(AnnotationType.Event)], data, rows, '')).toEqual([]);
});

test('text x values match exactly', () => {
  const textRows = ['A1', 'B7', 'C3'].map(lot => ({ lot }));
  const layer = {
    ...native(AnnotationType.Event, { name: 'Notes' }),
    sourceType: AnnotationSourceType.Table,
    timeColumn: 'lot',
    titleColumn: 'note',
  } as AnnotationLayer;
  const data = { Notes: { records: [{ lot: 'B7', note: 'Rework' }, { lot: 'Z9', note: 'Not shown' }] } };
  expect(placeEvents([layer], data, textRows, 'lot').map(e => [e.title, e.start])).toEqual([['Rework', 1]]);
});
