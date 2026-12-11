import { readFileSync } from 'fs';
import { join } from 'path';
import { QueryFormData } from '@superset-ui/core';
import buildXmr from '../src/xmr/buildQuery';
import buildXbarR from '../src/xbarR/buildQuery';
import buildXbarS from '../src/xbarS/buildQuery';
import buildP from '../src/p/buildQuery';
import buildOverview from '../src/overview/buildQuery';

/**
 * Shared fixtures: form data and the query context that Explore saves for it. The Python port of buildQuery
 * (backend/src/superset_spc/query_context.py) is checked against the same file, so the two cannot drift apart.
 *
 * After a change to a buildQuery, print the new expected values with
 *   SPC_PRINT_FIXTURES=1 npx jest plugins/plugin-chart-spc/test/queryContext.test.ts
 * update the file, then port the change to Python.
 */
interface Fixture {
  name: string;
  form_data: QueryFormData;
  expected?: unknown;
}

const FIXTURES: Fixture[] = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'queryContexts.json'), 'utf8'));

const BUILD_QUERY: Record<string, (formData: QueryFormData) => unknown> = {
  spc_xmr: buildXmr as (formData: QueryFormData) => unknown,
  spc_xbar_r: buildXbarR as (formData: QueryFormData) => unknown,
  spc_xbar_s: buildXbarS as (formData: QueryFormData) => unknown,
  spc_p: buildP as (formData: QueryFormData) => unknown,
  spc_overview: buildOverview as (formData: QueryFormData) => unknown,
};

/** The query context as Explore saves it (exploreUtils buildV1ChartDataPayload), through JSON. */
function saved(formData: QueryFormData): unknown {
  const context = BUILD_QUERY[formData.viz_type]({
    ...formData,
    force: false,
    result_format: 'json',
    result_type: 'full',
  });
  return JSON.parse(JSON.stringify(context));
}

if (process.env.SPC_PRINT_FIXTURES) {
  test('print the fixtures with the expected query contexts', () => {
    const fixtures = FIXTURES.map(({ name, form_data: formData }) => ({
      name,
      form_data: formData,
      expected: saved(formData),
    }));
    process.stdout.write(`\n<<<FIXTURES\n${JSON.stringify(fixtures, null, 2)}\nFIXTURES>>>\n`);
    expect(fixtures).toHaveLength(FIXTURES.length);
  });
} else {
  test.each(FIXTURES.map(fixture => [fixture.name, fixture] as const))('%s', (_, fixture) => {
    expect(saved(fixture.form_data)).toEqual(fixture.expected);
  });
}
