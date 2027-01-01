// @vitest-environment happy-dom
import type { UTCTimestamp } from 'lightweight-charts';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { LineSeries } from '../../lib/chartEngine';
import { domPointer } from '../adapter/testing/chartDom';
import { coreOf, createTradeChart } from './chart';
import { HEADER_HEIGHT } from './panes';
import { tradeChartSurface } from './surface';
import { setupTradeDom, tradePane } from './testing/tradeDom';

let dom: ReturnType<typeof setupTradeDom>;
beforeAll(() => {
  dom = setupTradeDom();
});
afterAll(() => dom.restore());
afterEach(() => document.body.replaceChildren());

const at = (i: number) => (1_700_000_040 + i * 60) as UTCTimestamp;
const values = Array.from({ length: 100 }, (_, i) => ({ time: at(i), value: 100 + (i % 10) }));

async function mount(options: object = {}) {
  const element = document.createElement('div');
  document.body.appendChild(element);
  const chart = createTradeChart(element, options);
  const series = chart.addSeries(LineSeries);
  series.setData(values);
  await dom.flush();
  const add = (paneIndex: number, given: object = {}) => {
    const made = chart.addSeries(LineSeries, given, paneIndex);
    made.setData(values);
    return made;
  };
  return { element, chart, series, add, native: coreOf(chart).chart };
}

const heights = (chart: ReturnType<typeof createTradeChart>) => chart.panes().map((pane) => pane.getHeight());

describe('the panes', () => {
  it('can be empty, with a height of their own', async () => {
    const { chart } = await mount();
    const pane = chart.addPane(true);
    await dom.flush();
    expect(pane.paneIndex()).toBe(1);
    expect(pane.getSeries()).toEqual([]);
    expect(pane.getHeight()).toBeGreaterThan(0);
    // It stays when its last series goes, unlike one made by a series.
    const series = chart.addSeries(LineSeries, {}, 1);
    chart.removeSeries(series);
    expect(chart.panes()).toHaveLength(2);
    chart.removeSeries(chart.addSeries(LineSeries, {}, 2));
    expect(chart.panes()).toHaveLength(2);
  });

  it('stand in the ratio of their stretch factors, below their headers, and follow the chart height', async () => {
    const { chart, add } = await mount();
    add(1);
    add(2);
    const [top, middle, bottom] = chart.panes();
    top.setStretchFactor(3);
    const axis = chart.timeScale().height() + 0;
    expect(axis).toBeGreaterThan(0);
    let [a, b, c] = heights(chart);
    expect(a / b).toBeCloseTo(3, 6);
    expect(b).toBeCloseTo(c, 6);
    // Below the panes stands the time axis alone.
    expect(a + b + c + 2 * HEADER_HEIGHT + axis).toBeCloseTo(400, 6);
    // Bigger than the price pane, which TradeCanvas would not allow of itself.
    bottom.setStretchFactor(9);
    middle.setStretchFactor(1);
    [a, b, c] = heights(chart);
    expect(c / a).toBeCloseTo(3, 6);
    chart.applyOptions({ height: 800 });
    await dom.flush();
    [a, b, c] = heights(chart);
    expect(c / a).toBeCloseTo(3, 6);
    expect(a + b + c + 2 * HEADER_HEIGHT + axis).toBeCloseTo(800, 6);
  });

  it('share their factors anew when the user drags a divider, and not with resizing off', async () => {
    const { chart, add, element } = await mount();
    add(1);
    const before = heights(chart);
    // The divider is the pane's top edge; TradeCanvas listens for it as for its other drags.
    const drag = async (from: number, to: number) => {
      const send = (target: Element, type: string, y: number) =>
        target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: 300, clientY: y }));
      send(tradePane(element), 'mousedown', from);
      send(tradePane(element), 'mousemove', to);
      send(document.body, 'mouseup', to);
      await dom.flush();
    };
    await drag(before[0], before[0] - 30);
    const after = heights(chart);
    expect(after[1]).toBeCloseTo(before[1] + 30, 0);
    expect(after[0]).toBeCloseTo(before[0] - 30, 0);
    chart.applyOptions({ layout: { panes: { enableResize: false } } });
    await drag(after[0], after[0] + 40);
    expect(heights(chart)).toEqual(after);
  });

  it('shift up when one is removed, which takes its series', async () => {
    const { chart, add, series } = await mount();
    const gone = add(1);
    const kept = add(2);
    chart.removePane(1);
    await dom.flush();
    expect(chart.panes()).toHaveLength(2);
    expect(kept.getPane().paneIndex()).toBe(1);
    expect(() => gone.getPane()).toThrow('not on this chart');
    // The price pane can go too: the next one takes its place, and its series the time axis.
    chart.removePane(0);
    await dom.flush();
    expect(chart.panes()).toHaveLength(1);
    expect(kept.getPane().paneIndex()).toBe(0);
    expect(() => series.getPane()).toThrow('not on this chart');
    expect(chart.timeScale().getVisibleLogicalRange()).not.toBeNull();
    expect(kept.priceToCoordinate(105)).toEqual(expect.any(Number));
  });

  it('have an element each, over their bodies, and are where the overlay draws', async () => {
    const { element, chart, add } = await mount();
    add(1);
    const [top, bottom] = chart.panes().map((pane) => pane.getHTMLElement()!);
    expect(top).not.toBe(bottom);
    expect(element.contains(top) && element.contains(bottom)).toBe(true);
    const below = chart.panes()[0].getHeight() + HEADER_HEIGHT;
    expect(bottom.style.top).toBe(`${below}px`);
    expect(bottom.style.height).toBe(`${chart.panes()[1].getHeight()}px`);
    chart.panes()[0].setStretchFactor(3);
    expect(bottom.style.top).toBe(`${chart.panes()[0].getHeight() + HEADER_HEIGHT}px`);

    const surface = tradeChartSurface(chart, element);
    const [first, second] = surface.panes();
    expect(second.rect).toMatchObject({ y: chart.panes()[0].getHeight() + HEADER_HEIGHT, height: chart.panes()[1].getHeight() });
    expect(second.rightAxis).toMatchObject({ y: second.rect.y, x: first.rect.x + first.rect.width });
    expect(surface.timeAxis()!.y).toBe(second.rect.y + second.rect.height);
  });

  it('write nothing in their headers, on a hover over them either', async () => {
    const { element, add, native, chart } = await mount();
    add(1);
    await dom.flush();
    const written = async () => {
      dom.takeText();
      domPointer(() => tradePane(element)).move(100, chart.panes()[0].getHeight() + HEADER_HEIGHT + 20);
      native.requestRender();
      await dom.flush();
      return dom.takeText();
    };
    const texts = await written();
    expect(texts.length).toBeGreaterThan(0);
    // The adapter's indicators have no name, which TradeCanvas would write as an empty text.
    expect(texts.filter((text) => text === '' || text.includes('adapter') || text.startsWith('series:'))).toEqual([]);
    // With its titles on, it does write them.
    native.setPaneTitlesVisible(true);
    expect(await written()).toContain('');
  });
});
