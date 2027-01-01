// @vitest-environment happy-dom
/** The adapter as the app loads it, under the shared overlay: what the overlay draws and hears over FerroChart. */
import { createSeriesMarkers, type IChartApi, type MouseEventParams, type Time, type UTCTimestamp } from 'lightweight-charts';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { OrderFlowTrade } from '../../../../shared/orderFlow';
import { FootprintPrimitive, type FootprintDrawing } from '../../components/chart/footprintPrimitive';
import { MainSeriesView, type MainSeriesApi } from '../../components/chart/mainSeries';
import { LineSeries } from '../../lib/chartEngine';
import { createFootprint } from '../../lib/footprint';
import { footprintColors } from '../../lib/footprintColors';
import { DEFAULT_FOOTPRINT_SETTINGS } from '../../lib/footprintSettings';
import { coreOf, createFerroChart } from './chart';
import { ferroEngine } from './index';
import { canvasPointer, setupFerroDom } from './testing/ferroDom';

const BARS = 100;
const T = 1_699_999_200;
const time = (i: number) => (T + i * 60) as UTCTimestamp;
const candle = (i: number) => ({ time: time(i), open: 100, high: 106, low: 98, close: 103, volume: 9 });
/** A bar of the app's main series. */
const item = (i: number) => {
  const { open, high, low, close } = candle(i);
  return { ...candle(i), openTime: time(i), type: 'volume-footprint' as const, drawn: { open, high, low, close }, up: true };
};
const UP = '#0a0b0c';
const FOOTPRINT = footprintColors(
  { buy: '#00ff00', sell: '#ff0000', text: '#ffffff', background: '#000000', line: '#333333', poc: '#ffaa00', valueArea: '#dddddd' },
  DEFAULT_FOOTPRINT_SETTINGS,
);

// The real factory, watched: the overlay wraps what it makes, and the harness waits on the chart itself.
vi.mock('./chart', async (importOriginal) => {
  const real = await importOriginal<typeof import('./chart')>();
  return { ...real, createFerroChart: vi.fn(real.createFerroChart) };
});

let dom: ReturnType<typeof setupFerroDom>;
const charts: IChartApi[] = [];
beforeAll(() => {
  dom = setupFerroDom();
});
afterAll(() => dom.restore());
afterEach(() => {
  for (const chart of charts.splice(0)) chart.remove();
  document.body.replaceChildren();
});

/** A chart from the engine the switch loads, with the app's main series on it. */
async function mount() {
  const element = document.createElement('div');
  document.body.appendChild(element);
  const engine = ferroEngine(createSeriesMarkers);
  const chart = engine.createChart(element, { width: 800, height: 400 });
  charts.push(chart);
  const raw = vi.mocked(createFerroChart).mock.results.at(-1)!.value as IChartApi;
  dom.track(raw);
  const main = chart.addCustomSeries(new MainSeriesView(), { chartType: 'volume-footprint', upColor: UP, borderUpColor: UP, wickUpColor: UP }) as MainSeriesApi;
  main.setData(Array.from({ length: BARS }, (_, i) => item(i)));
  await dom.flush();
  return { engine, chart, raw, element, main };
}

interface Painted {
  colors: Set<string>;
  texts: string[];
}

/** What a redraw of the whole chart paints on the overlay's canvases over the panes. */
async function repaint(chart: IChartApi, element: Element): Promise<Painted> {
  const painted: Painted = { colors: new Set(), texts: [] };
  const canvases = element.querySelectorAll<HTMLCanvasElement>('canvas[data-overlay^="pane-"]');
  expect(canvases.length).toBeGreaterThan(0);
  for (const canvas of canvases) {
    const context = canvas.getContext('2d')! as unknown as Record<string, unknown>;
    const note = (style: string) => void painted.colors.add(String(context[style]).toLowerCase());
    context.stroke = () => note('strokeStyle');
    context.fill = context.fillRect = () => note('fillStyle');
    context.fillText = (text: string) => void painted.texts.push(text);
  }
  chart.applyOptions({ layout: { textColor: '#654321' } });
  await dom.flush();
  return painted;
}

describe('FerroChart under the overlay', () => {
  it('draws a drawing primitive, a price line and series markers', async () => {
    const { engine, chart, element, main } = await mount();
    const before = (await repaint(chart, element)).colors;
    for (const color of ['#111111', '#222222', '#333333']) expect(before).not.toContain(color);

    main.attachPrimitive({
      paneViews: () => [
        {
          renderer: () => ({
            draw: (target) =>
              target.useMediaCoordinateSpace(({ context }) => {
                context.fillStyle = '#111111';
                context.fillRect(10, 10, 20, 20);
              }),
          }),
        },
      ],
    });
    main.createPriceLine({ price: 101, color: '#222222' });
    engine.createSeriesMarkers(main, [{ time: time(90), position: 'aboveBar', shape: 'arrowDown', color: '#333333' }]);
    await dom.flush();

    const { colors } = await repaint(chart, element);
    for (const color of ['#111111', '#222222', '#333333']) expect(colors).toContain(color);
  });

  it('draws the footprint, and plain candles for the bars it does not own', async () => {
    const { chart, element, main } = await mount();
    const model = createFootprint({ interval: '1m', anchor: null });
    const trade = (side: 'buy' | 'sell', size: number): OrderFlowTrade => ({ time: time(97) * 1000 + 500, price: 100, size, side });
    model.add([trade('sell', 4), trade('buy', 2)]);
    const drawing: FootprintDrawing = {
      model,
      candles: Array.from({ length: BARS }, (_, i) => candle(i)),
      tick: 1,
      settings: DEFAULT_FOOTPRINT_SETTINGS,
      colors: FOOTPRINT,
      font: 'sans-serif',
      coveredFrom: null,
      barSeconds: 60,
      liquidations: null,
    };
    // Bars wide enough to be read.
    chart.timeScale().setVisibleLogicalRange({ from: 95, to: 99 });
    await dom.flush();
    const plain = await repaint(chart, element);
    expect(plain.colors).toContain(UP);
    expect(plain.texts).not.toContain('4.00');

    const footprint = new FootprintPrimitive(() => drawing);
    main.attachPrimitive(footprint);
    main.applyOptions({ footprintOwns: (at: number) => footprint.owns(at) });
    await dom.flush();

    expect([footprint.owns(time(97)), footprint.owns(time(98))]).toEqual([true, false]);
    const { colors, texts } = await repaint(chart, element);
    expect(texts).toEqual(expect.arrayContaining(['4.00', '2.00']));
    expect(colors).toContain(UP);

    // The footprint owns every bar: no plain candle is left.
    main.applyOptions({ footprintOwns: () => true });
    await dom.flush();
    expect((await repaint(chart, element)).colors).not.toContain(UP);
  });

  it('hears the pointer over FerroChart’s one canvas in the main pane and in a second', async () => {
    const { chart, raw, element, main } = await mount();
    const below = chart.addSeries(LineSeries, {}, 1);
    below.setData(Array.from({ length: BARS }, (_, i) => ({ time: time(i), value: 7 })));
    const hits = { main: vi.fn(), below: vi.fn() };
    const over = (id: 'main' | 'below', cursorStyle: string) => ({
      hitTest: (x: number, y: number) => {
        hits[id](x, y);
        return { cursorStyle, externalId: id, zOrder: 'top' as const };
      },
    });
    main.attachPrimitive(over('main', 'pointer'));
    below.attachPrimitive(over('below', 'move'));
    await dom.flush();
    const heard: MouseEventParams<Time>[] = [];
    chart.subscribeCrosshairMove((param) => heard.push(param));

    const canvas = coreOf(raw).canvas;
    // The first canvas of the element is FerroChart's, which all its panes share.
    expect(element.querySelector('canvas')).toBe(canvas);
    const [top, bottom] = coreOf(raw).panes.map((pane) => pane.rect!);
    const pointer = canvasPointer(() => canvas);
    for (const [id, rect, cursor] of [
      ['main', top, 'pointer'],
      ['below', bottom, 'move'],
    ] as const) {
      hits.main.mockClear();
      hits.below.mockClear();
      pointer.move(300, rect.y + 20);
      await dom.flush();
      expect(canvas.style.cursor).toBe(cursor);
      expect(hits[id]).toHaveBeenLastCalledWith(300, 20);
      expect(hits[id === 'main' ? 'below' : 'main']).not.toHaveBeenCalled();
      expect(heard.at(-1)!.hoveredObjectId).toBe(id);
    }
  });

  // FerroChart places its logo from the canvas' bottom, which is the adapter's time axis and not the plot's edge.
  it('keeps FerroChart’s logo above the time axis', async () => {
    const { chart, element } = await mount();
    const lift = () => element.querySelector<HTMLElement>('a[aria-label="FerroChart"]')!.style.marginTop;
    const height = chart.timeScale().height();
    expect(height).toBeGreaterThan(0);
    expect(lift()).toBe(`-${height}px`);
    chart.applyOptions({ layout: { fontSize: 24 } });
    await dom.flush();
    expect(chart.timeScale().height()).toBeGreaterThan(height);
    expect(lift()).toBe(`-${chart.timeScale().height()}px`);
  });

  // The app keeps and restores its pane sizes by their stretch factors.
  it('says what the user’s drag of a separator left each pane with', async () => {
    const { chart, raw, element } = await mount();
    chart.addSeries(LineSeries, {}, 1).setData(Array.from({ length: BARS }, (_, i) => ({ time: time(i), value: 7 })));
    await dom.flush();
    const [top, bottom] = coreOf(raw).panes.map((pane) => pane.rect!);
    const factors = () => chart.panes().map((pane) => pane.getStretchFactor());
    expect(factors()).toEqual([1, 1]);
    const separator = top.y + top.height;
    canvasPointer(() => element.querySelector('canvas')!).drag({ x: 300, y: separator }, { x: 300, y: separator - 60 });
    await dom.flush();

    const after = coreOf(raw).panes.map((pane) => pane.rect!);
    expect(after[1].height).toBeGreaterThan(bottom.height + 40);
    const [main, below] = factors();
    expect(below / main).toBeCloseTo(after[1].height / after[0].height, 1);
  });
});
