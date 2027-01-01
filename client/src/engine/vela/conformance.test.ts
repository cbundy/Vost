// @vitest-environment happy-dom
/** The chart inventory's checks on the Vela adapter, every entry, those `API.md` marks for the overlay run through it. */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createSeriesMarkers, type IChartApi } from 'lightweight-charts';
import { afterAll, beforeAll } from 'vitest';
import { entryKeys, readApiInventory } from '../adapter/apiEntries';
import { describeConformance } from '../adapter/conformance';
import { domHarness, setupChartDom } from '../adapter/testing/chartDom';
import type { EngineAdapter } from '../adapter/types';
import { velaChartFactory } from './chart';
import { velaSurface } from './surface';

/** The entries `API.md` marks as ones the overlay gives, in its "Overlay" column. */
const marked = new Set(
  readFileSync(path.join(import.meta.dirname, '..', 'webgl', 'API.md'), 'utf8')
    .split('\n')
    .map((line) => line.split('|').map((cell) => cell.trim()))
    .filter((cells) => cells[5] === 'yes')
    .map((cells) => cells[1]),
);
const entries = readApiInventory();
const provides: EngineAdapter['provides'] = Object.fromEntries(
  entryKeys(entries).map((key, i) => [key, marked.has(entries[i].entry) ? ('overlay' as const) : ('native' as const)]),
);

let dom: ReturnType<typeof setupChartDom>;
beforeAll(() => void (dom = setupChartDom()));
afterAll(() => dom.restore());

/** Where Vela listens for the pointer: the one canvas of its pile that takes pointer events. */
const dataCanvas = (chart: IChartApi): Element =>
  // The pane elements are beside it in the chart's element.
  [...chart.panes()[0].getHTMLElement()!.parentElement!.querySelectorAll('canvas')].find((canvas) => canvas.style.pointerEvents !== 'none')!;

describeConformance(
  'the Vela adapter',
  domHarness(() => dom, dataCanvas),
  { createChart: velaChartFactory({ nativeBackend: 'canvas2d' }), createSeriesMarkers, provides, overlaySurface: velaSurface },
);
