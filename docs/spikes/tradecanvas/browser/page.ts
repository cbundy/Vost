/**
 * What the adapter's tests cannot show, and what TradeCanvas gives for the parts still to come, measured in a browser.
 * `run.mjs` builds this page, runs it and saves `window.report`.
 */
import { Chart, priceToY, type IndicatorPlugin } from '@tradecanvas/chart';
import { createSeriesMarkers } from 'lightweight-charts';
import { withOverlay } from '../../../../client/src/engine/adapter/overlay';
import { createTradeChart, tradeChartSurface } from '../../../../client/src/engine/tradecanvas';
import { coreOf } from '../../../../client/src/engine/tradecanvas/chart';
import { CandlestickSeries, HistogramSeries } from '../../../../client/src/lib/chartEngine';

const report: Record<string, unknown> = {};
const element = (id: string) => document.getElementById(id)!;
const frames = () => new Promise<void>((done) => setTimeout(done, 400));

const bars = Array.from({ length: 200 }, (_, i) => {
  const mid = 100 + Math.sin(i / 9) * 8 + Math.sin(i / 3) * 2;
  const up = i % 3 !== 0;
  return { time: 1_700_000_040 + i * 60, open: mid - (up ? 1 : -1), high: mid + 2.5, low: mid - 2.5, close: mid + (up ? 1 : -1) };
});
const native = bars.map((bar) => ({ ...bar, time: bar.time * 1000, volume: 1000 }));

/** The colour of a canvas pixel at a CSS position, as `#rrggbb`. */
function colorAt(canvas: HTMLCanvasElement, x: number, y: number): string {
  const ratio = window.devicePixelRatio;
  const [r, g, b] = canvas.getContext('2d')!.getImageData(Math.round(x * ratio), Math.round(y * ratio), 1, 1).data;
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** Every text written on any canvas while `draw` runs. */
async function written(draw: () => void): Promise<string[]> {
  const texts = new Set<string>();
  const proto = CanvasRenderingContext2D.prototype;
  const fill = proto.fillText;
  proto.fillText = function (text: string, x: number, y: number, max?: number) {
    texts.add(text);
    fill.call(this, text, x, y, max);
  };
  draw();
  await frames();
  proto.fillText = fill;
  return [...texts];
}

/** Whether indicators can be added with the switch the adapter sets off, and what a pane of one writes. */
async function switchedOff() {
  const holder = document.createElement('div');
  holder.className = 'chart';
  document.body.appendChild(holder);
  const chart = new Chart(holder, { features: { indicators: false, legend: false, volume: false } });
  chart.setData(native);
  chart.registerIndicator(drawnBy('negative-values', 'panel', -100, '#0088ff'));
  const addedWhileOff = chart.addIndicator('negative-values');
  chart.setFeatures({ indicators: true });
  let added: string | null = null;
  const texts = await written(() => {
    added = chart.addIndicator('negative-values');
  });
  const [pane] = chart.getIndicatorPanes();
  report.switchedOff = {
    addedWhileOff,
    addedOnceOn: added,
    pane: pane?.rect,
    drawnIn: report['negative-values'],
    // With the legend off.
    paneNameWritten: texts.includes('negative-values'),
  };
  chart.destroy();
  holder.remove();
}

/** Whether a canvas of the overlay has the colour within `reach` CSS pixels of a position on the chart's element. */
function overlayHas(root: Element, color: string, x: number, y: number, reach: number): boolean {
  const origin = root.getBoundingClientRect();
  return [...root.querySelectorAll<HTMLCanvasElement>('canvas[data-overlay]')].some((canvas) => {
    const box = canvas.getBoundingClientRect();
    for (let dx = -reach; dx <= reach; dx++) {
      for (let dy = -reach; dy <= reach; dy++) {
        const cx = x + dx - (box.left - origin.left);
        const cy = y + dy - (box.top - origin.top);
        if (cx >= 0 && cy >= 0 && cx < box.width && cy < box.height && colorAt(canvas, cx, cy) === color) return true;
      }
    }
    return false;
  });
}

async function adapter() {
  // The chart under the overlay, whose inside the report reads.
  let raw!: ReturnType<typeof createTradeChart>;
  const createChart = ((container: HTMLElement, options?: object) => (raw = createTradeChart(container, options))) as typeof createTradeChart;
  const engine = withOverlay({ createChart, createSeriesMarkers }, tradeChartSurface);
  const chart = engine.createChart(element('adapter'), {
    width: 800,
    height: 280,
    grid: { vertLines: { color: '#eeeeee' }, horzLines: { color: '#eeeeee' } },
    timeScale: { timeVisible: true, secondsVisible: false },
  });
  const series = chart.addSeries(CandlestickSeries, { upColor: '#009900', downColor: '#cc0000', wickUpColor: '#009900', wickDownColor: '#cc0000' });
  series.setData(bars as never);
  series.createPriceLine({ price: 104, color: '#0000ff', title: 'price line', axisLabelVisible: true });
  engine.createSeriesMarkers(series, [{ time: bars[170].time as never, position: 'aboveBar', shape: 'arrowDown', color: '#ff8800', text: 'marker' }]);
  await frames();
  chart.setCrosshairPosition(bars[150].close, bars[150].time as never, series);
  await frames();
  visibleRange = () => raw.timeScale().getVisibleLogicalRange();
  const shot = chart.takeScreenshot();
  // The bar in the middle of the view: its body must be where the adapter's conversions say, in its colour.
  const index = 180;
  const bar = bars[index];
  const x = chart.timeScale().timeToCoordinate(bar.time as never)!;
  const y = series.priceToCoordinate((bar.open + bar.close) / 2)!;
  const above = series.priceToCoordinate(bar.high + 1.5)!;
  // The price line, dashes and all, and the marker, which sits above its bar's high.
  const root = coreOf(raw).element;
  const overlay = () => ({
    priceLine: Array.from({ length: 20 }, (_, i) => 300 + i).some((at) => overlayHas(root, '#0000ff', at, series.priceToCoordinate(104)!, 2)),
    marker: overlayHas(root, '#ff8800', chart.timeScale().timeToCoordinate(bars[170].time as never)!, series.priceToCoordinate(bars[170].high)! - 10, 10),
  });
  report.adapter = {
    renderer: coreOf(raw).chart.getRenderer(),
    overlay: overlay(),
    devicePixelRatio: window.devicePixelRatio,
    // Beside the wick, which the WebGL renderer antialiases over the middle column.
    body: { expected: bar.close > bar.open ? '#009900' : '#cc0000', drawn: colorAt(shot, x - 1, y), aboveTheWick: colorAt(shot, x, above) },
    plotWidth: chart.timeScale().width(),
    axisWidth: chart.priceScale('right').width(),
    timeAxisHeight: chart.timeScale().height(),
    elementsInContainer: [...coreOf(raw).element.children].map((child) => `${child.tagName}${(child as HTMLElement).style.display === 'none' ? ' (hidden)' : ''}`),
    written: await written(() => coreOf(raw).chart.requestRender()),
  };
  // Both renderers by name, each with a further series in a pane of its own, and with the main series hidden, as it is
  // under the overlay's custom series: what TradeCanvas's renderer draws must follow.
  const histogram = chart.addSeries(HistogramSeries, { color: '#880088' }, 1);
  histogram.setData(bars.map((b) => ({ time: b.time, value: b.close })) as never);
  const renderers: Record<string, unknown> = {};
  for (const mode of ['webgl', 'canvas'] as const) {
    const renderer = await coreOf(raw).chart.setRenderer(mode);
    await frames();
    const at = () => chart.timeScale().timeToCoordinate(bar.time as never)!;
    const middle = () => series.priceToCoordinate((bar.open + bar.close) / 2)!;
    const shot = chart.takeScreenshot();
    const result: Record<string, unknown> = {
      renderer,
      // Beside the wick.
      body: colorAt(shot, at() - 1, middle()),
      overlay: overlay(),
      histogram: colorAt(shot, at(), coreOf(raw).body(1).y + coreOf(raw).body(1).height / 2),
    };
    series.applyOptions({ visible: false });
    await frames();
    result.hiddenBody = colorAt(chart.takeScreenshot(), at() - 1, middle());
    series.applyOptions({ visible: true });
    await frames();
    renderers[mode] = result;
  }
  report.renderers = renderers;
}

/** What `run.mjs` reads before and after it drags and wheels over the adapter's chart. */
let visibleRange: () => unknown;

async function bare() {
  const chart = new Chart(element('bare'), {});
  chart.setData(native);
  await frames();
  report.bare = {
    switchedOnByDefault: Object.entries(chart.getFeatures())
      .filter(([, on]) => on === true)
      .map(([name]) => name),
    written: await written(() => chart.requestRender()),
    markOrCreditInDom: /tradecanvas|powered/i.test(element('bare').innerHTML),
  };
}

/** An indicator that draws its closes itself, which is how a series of any look would be drawn. */
function drawnBy(id: string, placement: 'overlay' | 'panel', offset: number, color: string): IndicatorPlugin {
  return {
    descriptor: { id, name: id, placement, defaultConfig: {}, plots: [{ key: 'value', title: id, color: 0 }] },
    calculate: (data) => ({
      values: new Map(data.map((bar) => [bar.time, { value: bar.close + offset }])),
      series: data.map((bar) => ({ value: bar.close + offset })),
    }),
    render(ctx, output, viewport) {
      const unit = viewport.barWidth + viewport.barSpacing;
      ctx.beginPath();
      output.series!.forEach((point, i) => {
        const x = viewport.chartRect.x + i * unit - viewport.offset + viewport.barWidth / 2;
        const y = priceToY(point!.value!, viewport);
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      });
      ctx.setLineDash([6, 3]);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);
      report[id] = { drawn: true, chartRect: { ...viewport.chartRect }, priceRange: { ...viewport.priceRange } };
    },
  };
}

async function further() {
  const chart = new Chart(element('series'), { features: { legend: false, volume: false } });
  chart.setData(native);
  chart.registerIndicator(drawnBy('over-price', 'overlay', 6, '#ff00ff'));
  chart.registerIndicator(drawnBy('own-pane', 'panel', 0, '#0088ff'));
  const over = chart.addIndicator('over-price');
  const own = chart.addIndicator('own-pane');
  chart.addCompareSymbol('compare', 'compare', native.map((bar) => ({ ...bar, close: bar.close * 1.02 })), '#ffcc00');
  await frames();
  const prototype = Object.getOwnPropertyNames(Chart.prototype);
  report.further = {
    added: { over, own },
    panes: chart.getIndicatorPanes(),
    plotRect: chart.getPlotRect(),
    publicConversions: prototype.filter((name) => /coordinate|priceto|timeto|tox$|toy$/i.test(name)),
    publicSeriesCalls: prototype.filter((name) => /^(add|remove).*series/i.test(name)),
  };
}

await adapter();
await bare();
await further();
await switchedOff();
Object.assign(window, { report, visibleRange });
