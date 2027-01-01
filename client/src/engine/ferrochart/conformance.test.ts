// @vitest-environment happy-dom
/** The chart inventory's checks on the entries this adapter gives so far, run on the real FerroChart WASM. */
import { createSeriesMarkers } from 'lightweight-charts';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { entryKeys } from '../adapter/apiEntries';
import { conformanceChecks } from '../adapter/conformance';
import type { EngineAdapter } from '../adapter/types';
import { COVERED, OVERLAID } from './testing/coverage';
import { ferroHarness, setupFerroDom } from './testing/ferroDom';
import { createFerroChart } from './chart';
import { ferroChartSurface } from './surface';

let dom: ReturnType<typeof setupFerroDom>;
beforeAll(() => {
  dom = setupFerroDom();
});
afterAll(() => dom.restore());

const adapter: EngineAdapter = {
  createChart: (container, options) => dom.track(createFerroChart(container, options)),
  createSeriesMarkers,
  provides: Object.fromEntries(entryKeys(COVERED).map((key) => [key, OVERLAID.has(key) ? ('overlay' as const) : ('native' as const)])),
  overlaySurface: ferroChartSurface,
};

describe('the FerroChart adapter conforms to the chart inventory', () => {
  for (const check of conformanceChecks(ferroHarness(() => dom), adapter, COVERED)) it(check.title, () => check.run());
});
