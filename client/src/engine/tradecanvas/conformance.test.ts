// @vitest-environment happy-dom
/** The chart inventory's checks on the entries this adapter gives so far, run on the real TradeCanvas. */
import { createSeriesMarkers } from 'lightweight-charts';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { entryKeys } from '../adapter/apiEntries';
import { conformanceChecks } from '../adapter/conformance';
import type { EngineAdapter } from '../adapter/types';
import { createTradeChart } from './chart';
import { tradeChartSurface } from './surface';
import { COVERED, OVERLAID } from './testing/coverage';
import { setupTradeDom, tradeHarness } from './testing/tradeDom';

let dom: ReturnType<typeof setupTradeDom>;
beforeAll(() => {
  dom = setupTradeDom();
});
afterAll(() => dom.restore());

const adapter: EngineAdapter = {
  createChart: createTradeChart,
  createSeriesMarkers,
  provides: Object.fromEntries(entryKeys(COVERED).map((key) => [key, OVERLAID.has(key) ? ('overlay' as const) : ('native' as const)])),
  overlaySurface: tradeChartSurface,
};

describe('the TradeCanvas adapter conforms to the chart inventory', () => {
  for (const check of conformanceChecks(tradeHarness(() => dom), adapter, COVERED)) it(check.title, () => check.run());
});
