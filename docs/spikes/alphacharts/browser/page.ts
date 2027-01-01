/**
 * The adapter, wrapped in the shared overlay, and alphacharts beside it, in a real browser. `run.mjs` builds this page
 * and reads `report`.
 */
import { createChart } from '@alphacharts/core';
import { CandlestickSeries, createSeriesMarkers, CrosshairMode, LineSeries, type UTCTimestamp } from 'lightweight-charts';
import { withOverlay } from '../../../../client/src/engine/adapter/overlay';
import { alphaChartSurface, createAlphaChart } from '../../../../client/src/engine/alphacharts';
import { coreOf } from '../../../../client/src/engine/alphacharts/chart';
import { toMs } from '../../../../client/src/engine/alphacharts/time';

let raw!: ReturnType<typeof createAlphaChart>;
const engine = withOverlay(
  { createChart: ((container: HTMLElement, options?: object) => (raw = createAlphaChart(container, options))) as never, createSeriesMarkers },
  alphaChartSurface,
);

const time = (i: number) => (1_700_000_040 + i * 60) as UTCTimestamp;
const close = (i: number) => 100 + 8 * Math.sin(i / 9) + (i % 5);

const chart = engine.createChart(document.getElementById('chart')!, {
  width: 800,
  height: 400,
  timeScale: { timeVisible: true },
  crosshair: { mode: CrosshairMode.Normal },
});
const candles = chart.addSeries(CandlestickSeries, { upColor: '#26a69a', downColor: '#ef5350' });
candles.setData(
  Array.from({ length: 150 }, (_, i) => ({ time: time(i), open: close(i - 1), high: close(i) + 3, low: close(i) - 3, close: close(i) })),
);
const average = chart.addSeries(LineSeries, { color: '#2962ff', title: 'Average' }, 1);
average.setData(Array.from({ length: 150 }, (_, i) => ({ time: time(i), value: close(i) })));
candles.createPriceLine({ price: 104, title: 'Overlay price line', axisLabelVisible: true, color: '#ff6d00' });

const frames = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done))));

/** How many different colours a canvas holds: one, or none, is a blank picture. */
function colours(canvas: HTMLCanvasElement): number {
  const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
  const seen = new Set<string>();
  for (let i = 0; i < data.length && seen.size < 50; i += 4) seen.add(`${data[i]},${data[i + 1]},${data[i + 2]},${data[i + 3]}`);
  return seen.size;
}

const refusal = (run: () => void): string | null => {
  try {
    run();
    return null;
  } catch (error) {
    return (error as Error).message;
  }
};

/** What alphacharts itself answers, on a chart of its own that is not shown. */
function library() {
  const element = document.createElement('div');
  element.style.cssText = 'position:absolute;left:-2000px;top:0;width:400px;height:200px';
  document.body.appendChild(element);
  const own = createChart(element);
  const bars = own.addSeries('candles');
  bars.setData([0, 1, 2].map((i) => ({ time: toMs(time(i * 2)), open: 1, high: 2, low: 0, close: 1 })));
  const found = {
    markerBetweenBars: refusal(() => bars.setMarkers([{ time: toMs(time(1)), position: 'aboveBar', shape: 'circle', color: '#ff0000' }])),
    valueGap: refusal(() => own.addSeries('line').setData([{ time: toMs(time(0)), value: NaN }])),
    namedColour: refusal(() => own.addSeries('line', { color: 'rebeccapurple' } as never)),
    baselineType: refusal(() => own.addSeries('baseline' as never)),
  };
  own.remove();
  element.remove();
  return found;
}

async function report() {
  await frames();
  chart.setCrosshairPosition(108, time(120), candles);
  await new Promise((done) => setTimeout(done, 500));
  const y = candles.priceToCoordinate(104)!;
  const { chart: native } = coreOf(raw);
  const panes = [raw.paneSize(0), raw.paneSize(1)];
  const core = coreOf(raw);
  // The panes' tops as the adapter adds them up, against alphacharts' own hit test just inside each.
  const regions = [0, 1].map((i) => native.region(10, core.paneTop(i) + 6));
  return {
    renderer: native.renderer,
    // Taken well after the frame, as the app's screenshot button would.
    screenshotColours: colours(chart.takeScreenshot()),
    visible: chart.timeScale().getVisibleLogicalRange(),
    timeScaleWidth: chart.timeScale().width(),
    priceAxisWidth: chart.priceScale('right').width(),
    timeAxisHeight: chart.timeScale().height(),
    panes,
    regions,
    y104: y,
    roundTrip104: candles.coordinateToPrice(y),
    brandMarkOptions: native.options().watermark,
    library: library(),
  };
}

Object.assign(window, { report: report() });
