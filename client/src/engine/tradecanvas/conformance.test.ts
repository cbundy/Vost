// @vitest-environment happy-dom
/**
 * The chart inventory's checks on the TradeCanvas adapter, every entry, those `API.md` marks for the overlay run through
 * it. On the real TradeCanvas.
 */
import { createSeriesMarkers } from 'lightweight-charts';
import { afterAll, beforeAll } from 'vitest';
import { overlayColumnProvides } from '../adapter/apiEntries';
import { describeConformance } from '../adapter/conformance';
import { createTradeChart } from './chart';
import { tradeChartSurface } from './surface';
import { setupTradeDom, tradeHarness } from './testing/tradeDom';

let dom: ReturnType<typeof setupTradeDom>;
beforeAll(() => {
  dom = setupTradeDom();
});
afterAll(() => dom.restore());

describeConformance(
  'the TradeCanvas adapter',
  tradeHarness(() => dom),
  {
    createChart: createTradeChart,
    createSeriesMarkers,
    provides: overlayColumnProvides(),
    overlaySurface: tradeChartSurface,
  },
);
