/**
 * The adapter, wrapped in the shared overlay, and alphacharts beside it, in a real browser. `run.mjs` builds this page
 * and reads `report`.
 */
import { createChart } from '@alphacharts/core';
import {
  AreaSeries,
  BaselineSeries,
  CandlestickSeries,
  createSeriesMarkers,
  CrosshairMode,
  LineSeries,
  LineStyle,
  LineType,
  type UTCTimestamp,
} from 'lightweight-charts';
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
  height: 600,
  timeScale: { timeVisible: true, barSpacing: 12 },
  crosshair: { mode: CrosshairMode.Normal },
});
// Borders and wicks apart from the bodies, which the report counts the pixels of.
const EDGES = { borderUp: '#33691e', borderDown: '#4a148c', wickUp: '#827717', wickDown: '#1a237e' };
const candles = chart.addSeries(CandlestickSeries, {
  upColor: '#26a69a',
  downColor: '#ef5350',
  borderUpColor: EDGES.borderUp,
  borderDownColor: EDGES.borderDown,
  wickUpColor: EDGES.wickUp,
  wickDownColor: EDGES.wickDown,
});
candles.setData(
  Array.from({ length: 150 }, (_, i) => ({ time: time(i), open: close(i - 1), high: close(i) + 3, low: close(i) - 3, close: close(i) })),
);
const average = chart.addSeries(LineSeries, { color: '#2962ff', title: 'Average' }, 1);
average.setData(Array.from({ length: 150 }, (_, i) => ({ time: time(i), value: close(i) })));
candles.createPriceLine({ price: 104, title: 'Overlay price line', axisLabelVisible: true, color: '#ff6d00' });

// The line options alphacharts' own types lack, each in a colour of its own, which the report counts the pixels of.
const LOOKS = { dashed: '#d500f9', stepped: '#00897b', curved: '#e65100', area: '#5d4037', above: '#1b5e20', below: '#880e4f' };
const wave = (offset: number) =>
  Array.from({ length: 150 }, (_, i) => ({ time: time(i), value: offset + 6 * Math.sin(i / 3) }));
const looks = [
  chart.addSeries(LineSeries, { color: LOOKS.dashed, lineStyle: LineStyle.Dashed, lineWidth: 2 }, 2),
  chart.addSeries(LineSeries, { color: LOOKS.stepped, lineType: LineType.WithSteps, pointMarkersVisible: true }, 2),
  chart.addSeries(LineSeries, { color: LOOKS.curved, lineType: LineType.Curved, pointMarkersVisible: true, pointMarkersRadius: 4 }, 2),
];
looks.forEach((series, i) => series.setData(wave(130 - 14 * i)));
const area = chart.addSeries(
  AreaSeries,
  { lineColor: LOOKS.area, lineVisible: false, topColor: 'rgba(93,64,55,0.5)', bottomColor: 'rgba(93,64,55,0.1)', pointMarkersVisible: true },
  2,
);
// With whitespace, which breaks the area.
area.setData(wave(92).map((item) => (item.time >= time(120) && item.time < time(126) ? { time: item.time } : item)));

// A baseline crossing its base, its two line colours counted apart.
chart
  .addSeries(
    BaselineSeries,
    {
      baseValue: { type: 'price', price: 60 },
      topLineColor: LOOKS.above,
      topFillColor1: 'rgba(27,94,32,0.5)',
      topFillColor2: 'rgba(27,94,32,0.05)',
      bottomLineColor: LOOKS.below,
      bottomFillColor1: 'rgba(136,14,79,0.05)',
      bottomFillColor2: 'rgba(136,14,79,0.5)',
    },
    3,
  )
  .setData(wave(60));

/** How many pixels of the picture are exactly each look's colour. */
function inked(canvas: HTMLCanvasElement): Record<string, number> {
  const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
  return Object.fromEntries(
    Object.entries({ ...EDGES, ...LOOKS }).map(([name, colour]) => {
      const [r, g, b] = [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16));
      let count = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] === r && data[i + 1] === g && data[i + 2] === b && data[i + 3] === 255) count++;
      return [name, count];
    }),
  );
}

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
  const panes = [0, 1, 2, 3].map((i) => raw.paneSize(i));
  const core = coreOf(raw);
  // The panes' tops as the adapter adds them up, against alphacharts' own hit test just inside each.
  const regions = [0, 1, 2, 3].map((i) => native.region(10, core.paneTop(i) + 6));
  return {
    renderer: native.renderer,
    // Taken well after the frame, as the app's screenshot button would.
    screenshotColours: colours(chart.takeScreenshot()),
    // The series types' WebGL renderers drew these.
    inked: inked(chart.takeScreenshot()),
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
