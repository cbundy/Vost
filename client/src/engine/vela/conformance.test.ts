// @vitest-environment happy-dom
/** The chart inventory's checks on the entries the Vela adapter has so far; a later part adds its names here. */
import type { IChartApi } from 'lightweight-charts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as engine from '../../lib/chartEngine';
import { entryKeys, readApiInventory, type ApiEntry } from '../adapter/apiEntries';
import { allNative, conformanceChecks } from '../adapter/conformance';
import { domHarness, setupChartDom } from '../adapter/testing/chartDom';
import { velaChartFactory } from './chart';
import { createSeriesMarkers } from './index';

/** Whole sections of `webgl/API.md`. */
const SECTIONS = ['Chart options', 'Time scale', 'Price scale'];
/** Entries of its other sections: those about the chart itself and the series that is its market data. */
const NAMED: Record<string, string[]> = {
  'Module (`lib/chartEngine.ts`)': [
    '`createChart`',
    '`CandlestickSeries`',
    '`BarSeries`',
    '`ColorType.Solid`',
    '`CrosshairMode.Normal`',
    '`PriceScaleMode`',
  ],
  // Not `priceScale(id, paneIndex)`: its check needs a second pane and an overlay scale, which have no series yet.
  Chart: [
    '`timeScale`',
    '`applyOptions`',
    '`options`',
    '`takeScreenshot`',
    '`subscribeCrosshairMove` / `unsubscribeCrosshairMove`',
    '`subscribeClick` / `unsubscribeClick`',
    '`setCrosshairPosition`',
    '`clearCrosshairPosition`',
  ],
};
/** Its check attaches a primitive to see it go with the chart, which the shared overlay gives the adapter. */
const THROUGH_OVERLAY: Record<string, string[]> = { Chart: ['`remove`'] };

const named = (names: Record<string, string[]>, { section, entry }: ApiEntry) =>
  Object.hasOwn(names, section) && names[section].includes(entry);
const inventory = readApiInventory();
const own = inventory.filter((e) => SECTIONS.includes(e.section) || named(NAMED, e));
const overlaid = inventory.filter((e) => named(THROUGH_OVERLAY, e));

const adapter = { createChart: velaChartFactory({ nativeBackend: 'canvas2d' }), createSeriesMarkers };

let dom: ReturnType<typeof setupChartDom>;
beforeAll(() => void (dom = setupChartDom()));
afterAll(() => dom.restore());

/** Where Vela listens for the pointer: the one canvas of its pile that takes pointer events. */
const dataCanvas = (chart: IChartApi): Element =>
  [...chart.panes()[0].getHTMLElement()!.querySelectorAll('canvas')].find((canvas) => canvas.style.pointerEvents !== 'none')!;

const harness = domHarness(() => dom, dataCanvas);

describe('the Vela adapter conforms to the chart inventory', () => {
  it('names only entries the inventory has', () => {
    expect(own.filter((e) => !SECTIONS.includes(e.section))).toHaveLength(Object.values(NAMED).flat().length);
    expect(overlaid).toHaveLength(Object.values(THROUGH_OVERLAY).flat().length);
    for (const section of SECTIONS) expect(own.some((e) => e.section === section)).toBe(true);
    // The library's values the app passes are the ones the probes pass.
    expect(engine.CandlestickSeries.type).toBe('Candlestick');
  });

  for (const check of conformanceChecks(harness, { ...adapter, provides: allNative(own) }, own)) {
    it(check.title, () => check.run());
  }
  for (const check of conformanceChecks(
    harness,
    { ...adapter, provides: Object.fromEntries(entryKeys(overlaid).map((key) => [key, 'overlay' as const])) },
    overlaid,
  )) {
    it(`through the overlay: ${check.title}`, () => check.run());
  }
});
