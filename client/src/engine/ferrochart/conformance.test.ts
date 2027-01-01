// @vitest-environment happy-dom
/**
 * The chart inventory's checks on the FerroChart adapter, every entry, those `API.md` marks for the overlay run through
 * it. On the real FerroChart WASM.
 */
import { createSeriesMarkers } from 'lightweight-charts';
import { afterAll, beforeAll } from 'vitest';
import { overlayColumnProvides } from '../adapter/apiEntries';
import { describeConformance } from '../adapter/conformance';
import { ferroHarness, setupFerroDom } from './testing/ferroDom';
import { createFerroChart } from './chart';
import { ferroChartSurface } from './surface';

let dom: ReturnType<typeof setupFerroDom>;
beforeAll(() => {
  dom = setupFerroDom();
});
afterAll(() => dom.restore());

describeConformance(
  'the FerroChart adapter',
  ferroHarness(() => dom),
  {
    createChart: (container, options) => dom.track(createFerroChart(container, options)),
    createSeriesMarkers,
    provides: overlayColumnProvides(),
    overlaySurface: ferroChartSurface,
  },
);
