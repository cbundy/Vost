// @vitest-environment happy-dom
/** The chart inventory's checks on the entries this adapter gives so far, run on the real alphacharts. */
import { createSeriesMarkers } from 'lightweight-charts';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { entryKeys } from '../adapter/apiEntries';
import { conformanceChecks } from '../adapter/conformance';
import type { EngineAdapter } from '../adapter/types';
import { createAlphaChart } from './chart';
import { alphaChartSurface } from './surface';
import { alphaHarness, setupAlphaDom } from './testing/alphaDom';
import { COVERED, OVERLAID } from './testing/coverage';

let dom: ReturnType<typeof setupAlphaDom>;
beforeAll(() => {
  dom = setupAlphaDom();
});
afterAll(() => dom.restore());

const adapter: EngineAdapter = {
  createChart: createAlphaChart,
  createSeriesMarkers,
  provides: Object.fromEntries(entryKeys(COVERED).map((key) => [key, OVERLAID.has(key) ? ('overlay' as const) : ('native' as const)])),
  overlaySurface: alphaChartSurface,
};

describe('the alphacharts adapter conforms to the chart inventory', () => {
  for (const check of conformanceChecks(alphaHarness(() => dom), adapter, COVERED)) it(check.title, () => check.run());
});
