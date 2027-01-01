// @vitest-environment happy-dom
/** lightweight-charts without what the overlay gives, which the suite then runs through the overlay. */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createChart, createSeriesMarkers, type IChartApi } from 'lightweight-charts';
import { afterAll, beforeAll } from 'vitest';
import { entryKeys, readApiInventory } from './apiEntries';
import { allNative, describeConformance } from './conformance';
import { domHarness, lightweightChartsPane, setupChartDom } from './testing/chartDom';
import { withoutOverlayEntries } from './testing/standInEngine';
import type { EngineAdapter } from './types';

let dom: ReturnType<typeof setupChartDom>;
beforeAll(() => {
  dom = setupChartDom();
});
afterAll(() => dom.restore());

/** The entries `API.md` marks as ones the overlay gives, in its "Overlay" column. */
const marked = new Set(
  readFileSync(path.join(import.meta.dirname, '..', 'webgl', 'API.md'), 'utf8')
    .split('\n')
    .map((line) => line.split('|').map((cell) => cell.trim()))
    .filter((cells) => cells[5] === 'yes')
    .map((cells) => cells[1]),
);
const entries = readApiInventory();
const overlaid = entryKeys(entries).filter((_, i) => marked.has(entries[i].entry));

const adapter: EngineAdapter = {
  createChart: (container, options): IChartApi => withoutOverlayEntries(createChart(container, options)),
  createSeriesMarkers,
  provides: { ...allNative(), ...Object.fromEntries(overlaid.map((key) => [key, 'overlay' as const])) },
};

describeConformance('lightweight-charts under the overlay', domHarness(() => dom, lightweightChartsPane), adapter);
