// @vitest-environment happy-dom
/**
 * The chart inventory's checks on the alphacharts adapter, every entry, those `API.md` marks for the overlay run through
 * it. On the real alphacharts.
 */
import { createSeriesMarkers } from 'lightweight-charts';
import { afterAll, beforeAll } from 'vitest';
import { overlayColumnProvides } from '../adapter/apiEntries';
import { describeConformance } from '../adapter/conformance';
import { createAlphaChart } from './chart';
import { alphaChartSurface } from './surface';
import { alphaHarness, setupAlphaDom } from './testing/alphaDom';

let dom: ReturnType<typeof setupAlphaDom>;
beforeAll(() => {
  dom = setupAlphaDom();
});
afterAll(() => dom.restore());

describeConformance(
  'the alphacharts adapter',
  alphaHarness(() => dom),
  {
    createChart: createAlphaChart,
    createSeriesMarkers,
    provides: overlayColumnProvides(),
    overlaySurface: alphaChartSurface,
  },
);
