// @vitest-environment happy-dom
import { createChart, createSeriesMarkers } from 'lightweight-charts';
import { afterAll, beforeAll } from 'vitest';
import { allNative, describeConformance } from './conformance';
import { domHarness, lightweightChartsPane, setupChartDom } from './testing/chartDom';
import type { EngineAdapter } from './types';

let dom: ReturnType<typeof setupChartDom>;
beforeAll(() => {
  dom = setupChartDom();
});
afterAll(() => dom.restore());

const adapter: EngineAdapter = { createChart, createSeriesMarkers, provides: allNative() };

describeConformance('lightweight-charts', domHarness(() => dom, adapter, lightweightChartsPane), adapter);
