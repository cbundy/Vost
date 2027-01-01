// @vitest-environment happy-dom
/** The chart inventory's checks on the Vela adapter, every entry, those `API.md` marks for the overlay run through it. */
import { createSeriesMarkers, type IChartApi } from 'lightweight-charts';
import { afterAll, beforeAll } from 'vitest';
import { overlayColumnProvides } from '../adapter/apiEntries';
import { describeConformance } from '../adapter/conformance';
import { domHarness, setupChartDom } from '../adapter/testing/chartDom';
import { velaChartFactory } from './chart';
import { velaSurface } from './surface';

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
  { createChart: velaChartFactory({ nativeBackend: 'canvas2d' }), createSeriesMarkers, provides: overlayColumnProvides(), overlaySurface: velaSurface },
);
