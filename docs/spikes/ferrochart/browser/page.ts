/** The adapter, wrapped in the shared overlay, in a real browser. `run.mjs` builds this page and reads `report`. */
import { CandlestickSeries, createSeriesMarkers, LineSeries, type UTCTimestamp } from 'lightweight-charts';
import { withOverlay } from '../../../../client/src/engine/adapter/overlay';
import { createFerroChart, ferroChartSurface, whenReady } from '../../../../client/src/engine/ferrochart';
import { coreOf } from '../../../../client/src/engine/ferrochart/chart';

let raw!: ReturnType<typeof createFerroChart>;
const engine = withOverlay(
  { createChart: ((container: HTMLElement, options?: object) => (raw = createFerroChart(container, options))) as never, createSeriesMarkers },
  ferroChartSurface,
);

const time = (i: number) => (1_700_000_040 + i * 60) as UTCTimestamp;
const close = (i: number) => 100 + 8 * Math.sin(i / 9) + (i % 5);

const chart = engine.createChart(document.getElementById('chart')!, { width: 800, height: 400, timeScale: { timeVisible: true } });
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

async function report() {
  await whenReady(raw);
  await frames();
  chart.setCrosshairPosition(108, time(120), candles);
  await new Promise((done) => setTimeout(done, 500));
  const y = candles.priceToCoordinate(104)!;
  return {
    renderer: coreOf(raw).fc!.renderer,
    // Taken well after the frame, as the app's screenshot button would.
    screenshotColours: colours(chart.takeScreenshot()),
    visible: chart.timeScale().getVisibleLogicalRange(),
    timeScaleWidth: chart.timeScale().width(),
    priceAxisWidth: chart.priceScale('right').width(),
    panes: [chart.paneSize(0), chart.paneSize(1)],
    y104: y,
    roundTrip104: candles.coordinateToPrice(y),
    logo: !!document.querySelector('a[aria-label="FerroChart"]'),
  };
}

Object.assign(window, { report: report() });
