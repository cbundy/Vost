// @vitest-environment happy-dom
/** The adapter as the app loads it, under the shared overlay: what the overlay draws and hears over alphacharts. */
import { createSeriesMarkers, type IChartApi, type MouseEventParams, type Time, type UTCTimestamp } from 'lightweight-charts';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { MainSeriesView, type MainSeriesApi } from '../../components/chart/mainSeries';
import { LineSeries } from '../../lib/chartEngine';
import { domPointer } from '../adapter/testing/chartDom';
import { coreOf, createAlphaChart } from './chart';
import { alphaEngine } from './index';
import { alphaPane, setupAlphaDom } from './testing/alphaDom';

const BARS = 100;
const T = 1_699_999_200;
const time = (i: number) => (T + i * 60) as UTCTimestamp;
/** A bar of the app's main series. */
const item = (i: number) => {
  const bar = { open: 100, high: 106, low: 98, close: 103 };
  return { time: time(i), ...bar, volume: 9, openTime: time(i), type: 'candle' as const, drawn: bar, up: true };
};
const UP = '#0a0b0c';

// The real factory, watched: the overlay wraps what it makes, and the harness asks the chart itself where its panes are.
vi.mock('./chart', async (importOriginal) => {
  const real = await importOriginal<typeof import('./chart')>();
  return { ...real, createAlphaChart: vi.fn(real.createAlphaChart) };
});

let dom: ReturnType<typeof setupAlphaDom>;
const charts: IChartApi[] = [];
beforeAll(() => {
  dom = setupAlphaDom();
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
  const engine = alphaEngine(createSeriesMarkers);
  const chart = engine.createChart(element, { width: 800, height: 400 });
  charts.push(chart);
  const raw = vi.mocked(createAlphaChart).mock.results.at(-1)!.value as IChartApi;
  const main = chart.addCustomSeries(new MainSeriesView(), { chartType: 'candle', upColor: UP, borderUpColor: UP, wickUpColor: UP }) as MainSeriesApi;
  main.setData(Array.from({ length: BARS }, (_, i) => item(i)));
  await dom.flush();
  return { engine, chart, raw, element, main };
}

interface Painted {
  colors: Set<string>;
  /** The filled rectangles, in device pixels. */
  rects: { color: string; x: number; width: number }[];
}

/** What a redraw of the whole chart paints on the overlay's canvases over the panes. */
async function repaint(chart: IChartApi, element: Element): Promise<Painted> {
  const painted: Painted = { colors: new Set(), rects: [] };
  const canvases = element.querySelectorAll<HTMLCanvasElement>('canvas[data-overlay^="pane-"]');
  expect(canvases.length).toBeGreaterThan(0);
  for (const canvas of canvases) {
    const context = canvas.getContext('2d')! as unknown as Record<string, unknown>;
    const note = (style: string) => {
      const color = String(context[style]).toLowerCase();
      painted.colors.add(color);
      return color;
    };
    context.stroke = () => void note('strokeStyle');
    context.fill = () => void note('fillStyle');
    context.fillRect = (x: number, _y: number, width: number) => void painted.rects.push({ color: note('fillStyle'), x, width });
  }
  chart.applyOptions({ layout: { textColor: '#654321' } });
  await dom.flush();
  return painted;
}

describe('alphacharts under the overlay', () => {
  it('draws the main series, a drawing primitive, a price line and series markers', async () => {
    const { engine, chart, element, main } = await mount();
    const before = (await repaint(chart, element)).colors;
    expect(before).toContain(UP);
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

  // alphacharts' own markers throw at such a time; lightweight-charts draws the marker on a bar beside it.
  it('draws a marker at a time between two bars on the bar lightweight-charts would', async () => {
    const { engine, chart, element, main } = await mount();
    const between = (time(90) + 30) as UTCTimestamp;
    engine.createSeriesMarkers(main, [{ time: between, position: 'aboveBar', shape: 'square', color: '#333333' }]);
    await dom.flush();

    const squares = (await repaint(chart, element)).rects.filter((rect) => rect.color === '#333333');
    // One marker, however often the redraw painted it.
    expect(new Set(squares.map((rect) => rect.x)).size).toBe(1);
    const index = chart.timeScale().timeToIndex(between, true)!;
    expect(index).toBe(91);
    const at = chart.timeScale().logicalToCoordinate(index as never)!;
    expect(Math.abs(squares[0].x + squares[0].width / 2 - at * window.devicePixelRatio)).toBeLessThanOrEqual(1);
  });

  it('hears the pointer over alphacharts’ one element in the main pane and in a second', async () => {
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

    const target = alphaPane(element) as HTMLElement;
    const pointer = domPointer(() => target);
    for (const [id, pane, cursor] of [
      ['main', 0, 'pointer'],
      ['below', 1, 'move'],
    ] as const) {
      hits.main.mockClear();
      hits.below.mockClear();
      pointer.move(300, coreOf(raw).paneTop(pane) + 20);
      await dom.flush();
      expect(target.style.cursor).toBe(cursor);
      expect(hits[id]).toHaveBeenLastCalledWith(300, 20);
      expect(hits[id === 'main' ? 'below' : 'main']).not.toHaveBeenCalled();
      expect(heard.at(-1)!.hoveredObjectId).toBe(id);
    }
  });
});
