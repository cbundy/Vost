// @vitest-environment happy-dom
/** The adapter's own axes on the real FerroChart: what is written on them, where, and the room they take. */
import { CrosshairMode, LineSeries, PriceScaleMode, TickMarkType, type IChartApi, type UTCTimestamp } from 'lightweight-charts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { coreOf, createFerroChart } from './chart';
import { ferroChartSurface } from './surface';
import { canvasPointer, setupFerroDom } from './testing/ferroDom';

let dom: ReturnType<typeof setupFerroDom>;
beforeAll(() => {
  dom = setupFerroDom();
});
afterAll(() => dom.restore());

const DAY = 86_400;
const MINUTE = 60;
const START = 1_704_067_200; // 2024-01-01T00:00Z
const many = <T>(count: number, item: (i: number) => T) => Array.from({ length: count }, (_, i) => item(i));
const bars = (count: number, value: (i: number) => number = (i) => 100 + (i % 10), step = MINUTE) =>
  many(count, (i) => ({ time: (START + i * step) as UTCTimestamp, value: value(i) }));

function make(options: object = {}) {
  const element = document.createElement('div');
  document.body.appendChild(element);
  const chart = dom.track(createFerroChart(element, { width: 800, height: 400, ...options }));
  return { chart, element };
}

interface Text {
  text: string;
  x: number;
  y: number;
}

/** What is on the axis canvas, from its last drawing on. */
function onAxes(chart: IChartApi) {
  const context = coreOf(chart).axes.canvas.getContext('2d')!;
  const texts: Text[] = [];
  context.clearRect = () => void (texts.length = 0);
  context.fillText = (text: string, x: number, y: number) => void texts.push({ text, x, y });
  const width = () => chart.timeScale().width();
  const height = () => 400 - chart.timeScale().height();
  return {
    texts,
    time: () => texts.filter((t) => t.y > height()).map((t) => t.text),
    price: () => texts.filter((t) => t.x > width() && t.y < height()).map((t) => t.text),
    at: (text: string) => texts.find((t) => t.text === text),
    count: (text: string) => texts.filter((t) => t.text === text).length,
  };
}

const custom = (formatter: (price: number) => string) => ({ type: 'custom' as const, minMove: 0.01, formatter });

describe('the time axis', () => {
  it('is written by tickMarkFormatter, and again when that changes', async () => {
    const { chart } = make({ timeScale: { tickMarkFormatter: (_: number, type: TickMarkType) => `tick-${type}` } });
    chart.addSeries(LineSeries).setData(bars(100, undefined, DAY));
    const axes = onAxes(chart);
    await dom.flush();
    expect(axes.time()).toContain(`tick-${TickMarkType.Month}`);
    expect(axes.time().every((text) => text.startsWith('tick-'))).toBe(true);
    chart.applyOptions({ timeScale: { tickMarkFormatter: () => 'other' } });
    await dom.flush();
    expect(new Set(axes.time())).toEqual(new Set(['other']));
    chart.remove();
  });

  it('is otherwise written in the locale', async () => {
    const { chart } = make({ localization: { locale: 'en-US' } });
    chart.addSeries(LineSeries).setData(bars(100, undefined, DAY));
    const axes = onAxes(chart);
    await dom.flush();
    expect(axes.time()).toContain('Feb');
    chart.applyOptions({ localization: { locale: 'fr-FR' } });
    await dom.flush();
    expect(axes.time()).toContain('févr.');
    expect(axes.time()).not.toContain('Feb');
    chart.remove();
  });

  it('gives its room back when hidden', async () => {
    const { chart } = make();
    chart.addSeries(LineSeries).setData(bars(100));
    const axes = onAxes(chart);
    await dom.flush();
    const pane = chart.paneSize(0).height;
    const shown = chart.timeScale().height();
    expect(pane + shown).toBe(400);
    chart.applyOptions({ timeScale: { visible: false } });
    await dom.flush();
    expect(chart.timeScale().height()).toBe(0);
    expect(chart.paneSize(0).height).toBe(400);
    expect(axes.texts.some((t) => /\d\d:\d\d/.test(t.text))).toBe(false);
    chart.remove();
  });
});

describe('the price axis', () => {
  it('writes its ticks and the last value in the series’ format', async () => {
    const { chart } = make();
    const series = chart.addSeries(LineSeries, { priceFormat: custom((p) => `c${p.toFixed(2)}`), title: 'probe' });
    series.setData(bars(100, (i) => 100 + i / 4));
    const axes = onAxes(chart);
    await dom.flush();
    const labels = axes.price();
    expect(labels.length).toBeGreaterThan(3);
    expect(labels.every((text) => text.startsWith('c'))).toBe(true);
    expect(labels).toContain('c124.75');
    series.applyOptions({ lastValueVisible: false });
    await dom.flush();
    expect(axes.price()).not.toContain('c124.75');
    expect(axes.price().length).toBeGreaterThan(3);
    // The title stays, and it is not FerroChart that writes the value.
    expect(coreOf(chart).series[0].handle!.options().lastValueVisible).toBe(false);
    dom.takeText();
    chart.applyOptions({});
    await dom.flush();
    expect(dom.takeText()).toContain('probe');
    chart.remove();
  });

  it('writes volumes and percentages as the scale shows them', async () => {
    const { chart } = make();
    const series = chart.addSeries(LineSeries, { priceFormat: { type: 'volume' } });
    series.setData(bars(100, (i) => (i === 99 ? 1_500_000 : 1_000_000 + i * 1000)));
    const axes = onAxes(chart);
    await dom.flush();
    expect(axes.price()).toContain('1.5M');
    chart.priceScale('right').applyOptions({ mode: PriceScaleMode.Percentage });
    await dom.flush();
    expect(axes.price().length).toBeGreaterThan(3);
    expect(axes.price().every((text) => text.endsWith('%'))).toBe(true);
    expect(axes.price()).toContain('50.00%');
    chart.priceScale('right').applyOptions({ mode: PriceScaleMode.IndexedTo100 });
    await dom.flush();
    expect(axes.price()).toContain('150.00');
    chart.remove();
  });

  it('labels a series on another scale in its own format, at the height its own scale gives it', async () => {
    const { chart } = make();
    chart.addSeries(LineSeries).setData(bars(100));
    const other = chart.addSeries(LineSeries, { priceScaleId: 'volume', priceFormat: { type: 'volume' } });
    other.setData(bars(100, (i) => i * 20_000));
    chart.priceScale('volume').applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
    const axes = onAxes(chart);
    await dom.flush();
    const label = axes.at('1.98M')!;
    expect(label.x).toBeGreaterThan(chart.timeScale().width());
    expect(Math.abs(label.y - other.priceToCoordinate(1_980_000)!)).toBeLessThan(4);
    chart.remove();
  });

  it('labels every pane', async () => {
    const { chart } = make();
    chart.addSeries(LineSeries, { priceFormat: custom((p) => `top${p.toFixed(0)}`) }).setData(bars(100));
    chart.addSeries(LineSeries, { priceFormat: custom((p) => `low${p.toFixed(0)}`) }, 1).setData(bars(100));
    const axes = onAxes(chart);
    await dom.flush();
    const divide = chart.paneSize(0).height;
    const under = (prefix: string) => axes.texts.filter((t) => t.text.startsWith(prefix)).map((t) => t.y);
    expect(under('top').length).toBeGreaterThan(1);
    expect(under('low').length).toBeGreaterThan(1);
    expect(under('top').every((y) => y < divide)).toBe(true);
    expect(under('low').every((y) => y > divide)).toBe(true);
    chart.remove();
  });

  it('is as wide as its widest label, and the chart’s answers say so', async () => {
    const { chart, element } = make();
    const series = chart.addSeries(LineSeries);
    series.setData(bars(100));
    await dom.flush();
    const narrow = chart.priceScale('right').width();
    expect(narrow).toBeGreaterThan(0);
    series.applyOptions({ priceFormat: custom((p) => `a much longer price ${p.toFixed(2)}`) });
    await dom.flush();
    const wide = chart.priceScale('right').width();
    expect(wide).toBeGreaterThan(narrow + 80);
    chart.applyOptions({});
    await dom.flush();
    expect(chart.priceScale('right').width()).toBe(wide);
    expect(chart.timeScale().width()).toBe(800 - wide);
    expect(chart.paneSize(0).width).toBe(800 - wide);
    const surface = ferroChartSurface(chart, element);
    expect(surface.panes()[0].rightAxis).toMatchObject({ x: 800 - wide, width: wide });
    expect(surface.timeAxis()).toMatchObject({ width: 800 - wide, height: chart.timeScale().height() });

    const axes = onAxes(chart);
    chart.applyOptions({ rightPriceScale: { visible: false } });
    await dom.flush();
    expect(chart.priceScale('right').width()).toBe(0);
    expect(chart.timeScale().width()).toBe(800);
    expect(axes.texts.some((t) => t.text.startsWith('a much'))).toBe(false);
    chart.applyOptions({ rightPriceScale: { visible: true } });
    await dom.flush();
    expect(chart.priceScale('right').width()).toBe(wide);
    chart.remove();
  });

  it('does not go back and forth when widening it scrolls the widest value out of view', async () => {
    const { chart } = make();
    const series = chart.addSeries(LineSeries, { lastValueVisible: false });
    series.setData(bars(300));
    await dom.flush();
    const narrow = chart.priceScale('right').width();
    // A huge value on the first whole bar in view, which a wider axis pushes off the left.
    const edge = Math.ceil(chart.timeScale().getVisibleLogicalRange()!.from);
    series.setData(bars(300, (i) => (i === edge ? 1e13 : 100 + (i % 10))));
    await dom.flush();
    const wide = chart.priceScale('right').width();
    expect(wide).toBeGreaterThan(narrow);
    expect(chart.timeScale().getVisibleLogicalRange()!.from).toBeGreaterThan(edge);
    await dom.flush();
    expect(chart.priceScale('right').width()).toBe(wide);
    chart.remove();
  });
});

describe('the crosshair’s labels', () => {
  const options = { localization: { timeFormatter: () => 'probe-time' }, crosshair: { mode: CrosshairMode.Normal } };
  const format = custom((p) => `p${p.toFixed(2)}`);

  it('are on the axes when set, in the app’s formats', async () => {
    const { chart, element } = make(options);
    const series = chart.addSeries(LineSeries, { priceFormat: format });
    series.setData(bars(100));
    await dom.flush();
    const axes = onAxes(chart);
    chart.setCrosshairPosition(104.25, (START + 50 * MINUTE) as UTCTimestamp, series);
    await dom.flush();
    const surface = ferroChartSurface(chart, element);
    const { rightAxis } = surface.panes()[0];
    const timeAxis = surface.timeAxis()!;
    const time = axes.at('probe-time')!;
    expect(time.y).toBeGreaterThan(timeAxis.y);
    expect(time.x).toBeLessThan(timeAxis.width);
    const price = axes.at('p104.25')!;
    expect(price.x).toBeGreaterThan(rightAxis!.x);
    // Within what centres a text in its box.
    expect(Math.abs(price.y - series.priceToCoordinate(104.25)!)).toBeLessThan(4);
    chart.clearCrosshairPosition();
    await dom.flush();
    expect(axes.count('probe-time') + axes.count('p104.25')).toBe(0);
    chart.remove();
  });

  it('follow the pointer', async () => {
    const { chart, element } = make(options);
    const series = chart.addSeries(LineSeries, { priceFormat: format });
    series.setData(bars(100));
    await dom.flush();
    const axes = onAxes(chart);
    const y = 120;
    canvasPointer(() => element.querySelector('canvas')!).move(300, y);
    await dom.flush();
    expect(axes.at('probe-time')!.y).toBeGreaterThan(400 - chart.timeScale().height());
    expect(axes.at(`p${series.coordinateToPrice(y)!.toFixed(2)}`)!.x).toBeGreaterThan(chart.timeScale().width());
    chart.remove();
  });
});

describe('the canvas of the axes', () => {
  it('is copied into a screenshot, and goes with the chart', async () => {
    const { chart, element } = make();
    chart.addSeries(LineSeries).setData(bars(100));
    await dom.flush();
    const { canvas } = coreOf(chart).axes;
    expect(element.contains(canvas)).toBe(true);
    const proto = HTMLCanvasElement.prototype;
    const getContext = proto.getContext;
    const copied: unknown[] = [];
    proto.getContext = function (this: HTMLCanvasElement, ...args: Parameters<typeof getContext>) {
      const context = getContext.apply(this, args) as CanvasRenderingContext2D;
      context.drawImage = ((source: unknown) => void copied.push(source)) as typeof context.drawImage;
      return context;
    } as typeof getContext;
    const shot = chart.takeScreenshot();
    proto.getContext = getContext;
    expect([shot.width, shot.height]).toEqual([canvas.width, canvas.height]);
    expect(copied.at(-1)).toBe(canvas);
    chart.remove();
    expect(canvas.isConnected).toBe(false);
  });
});

describe('the user’s hand on the axes', () => {
  const wheel = (element: HTMLElement, x: number, y: number) => {
    const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: x, clientY: y, deltaY: -100 });
    // The emulator's wheel event takes no position.
    Object.defineProperties(event, { clientX: { value: x }, clientY: { value: y }, offsetX: { value: x }, offsetY: { value: y } });
    element.querySelector('canvas')!.dispatchEvent(event);
  };
  const drag = (element: HTMLElement, from: [number, number], to: [number, number]) => {
    const send = (type: string, [x, y]: [number, number], buttons: number) => {
      const init = { bubbles: true, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons };
      const event = new PointerEvent(type, init);
      Object.defineProperties(event, { offsetX: { value: x }, offsetY: { value: y } });
      element.querySelector('canvas')!.dispatchEvent(event);
    };
    send('pointerenter', from, 0);
    send('pointerdown', from, 1);
    send('pointermove', to, 1);
    send('pointerup', to, 0);
  };
  async function drawn(options: object = {}) {
    const made = make(options);
    made.chart.addSeries(LineSeries).setData(bars(300));
    await dom.flush();
    return made;
  }
  const spacing = (chart: IChartApi) => chart.timeScale().options().barSpacing;

  it('zooms time by a wheel over an axis, by lightweight-charts’ step', async () => {
    for (const [x, y] of [[400, 390], [790, 200]]) {
      const { chart, element } = await drawn();
      const before = spacing(chart);
      wheel(element, x, y);
      await dom.flush();
      expect(spacing(chart) / before).toBeCloseTo(1.1, 3);
      chart.remove();
    }
  });

  it('scales time by a drag of its axis, and resets it by a double click', async () => {
    const { chart, element } = await drawn();
    const before = spacing(chart);
    drag(element, [500, 390], [300, 390]);
    await dom.flush();
    expect(spacing(chart)).toBeGreaterThan(before * 1.2);
    element.querySelector('canvas')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 300, clientY: 390 }));
    await dom.flush();
    expect(spacing(chart)).toBeCloseTo(before, 3);
    chart.remove();
  });

  it('leaves time alone on a drag of the price axis, and everything where the drag is turned off', async () => {
    const { chart, element } = await drawn();
    const time = chart.timeScale().getVisibleLogicalRange();
    const price = chart.priceScale('right').getVisibleRange();
    drag(element, [790, 100], [700, 220]);
    await dom.flush();
    expect(chart.timeScale().getVisibleLogicalRange()).toEqual(time);
    expect(chart.priceScale('right').getVisibleRange()).not.toEqual(price);
    chart.remove();

    const off = await drawn({ handleScale: { axisPressedMouseMove: false } });
    const held = [off.chart.timeScale().getVisibleLogicalRange(), off.chart.priceScale('right').getVisibleRange()];
    drag(off.element, [790, 100], [790, 220]);
    drag(off.element, [300, 390], [500, 390]);
    await dom.flush();
    expect([off.chart.timeScale().getVisibleLogicalRange(), off.chart.priceScale('right').getVisibleRange()]).toEqual(held);
    off.chart.remove();
  });
});
