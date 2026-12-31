import { describe, expect, it } from 'vitest';
import { ChartModel } from './chartModel.ts';
import { layoutPanes, paneResize } from './panes.ts';
import { points } from './testData.ts';

const layout = (stretchFactors: number[], pixelRatio = 1, height = 500) =>
  layoutPanes({ width: 800, height, stretchFactors, leftAxisWidth: 0, rightAxisWidth: 61, timeAxisHeight: 27, pixelRatio });

describe('layout', () => {
  it('shares the height by stretch factor, around 1px separators and the time axis', () => {
    expect(layout([3, 1])).toEqual({
      paneWidth: 738,
      leftAxisWidth: 0,
      rightAxisWidth: 62,
      timeAxisHeight: 28,
      panes: [
        { top: 0, height: 353 },
        { top: 354, height: 118 },
      ],
    });
  });

  it('lands on device pixels and gives the last pane the rest', () => {
    const heights = layout([1, 1, 1], 1.5, 501).panes.map((p) => p.height);
    expect(heights.map((h) => h * 1.5)).toEqual([236, 236, 235].map((px) => expect.closeTo(px, 8)));
  });

  it('leaves a sliver rather than nothing when there is no room', () => {
    expect(layout([1, 1], 1, 10).panes.map((p) => p.height)).toEqual([2, 2]);
  });
});

function chart() {
  const model = new ChartModel();
  model.resize({ width: 800, height: 500, rightAxisWidth: 60, timeAxisHeight: 26 });
  const line = (pane = 0) => {
    const series = model.addSeries({ kind: 'Line' }, {}, pane);
    series.setData(points([1, 2, 3]));
    return series;
  };
  const heights = () => model.panes().map((p) => p.getHeight());
  return { model, line, heights };
}

describe('panes', () => {
  it('adds a pane half as tall as the first, and resizes by stretch factor', () => {
    const { model, line, heights } = chart();
    line();
    expect(heights()).toEqual([474]);
    model.addPane();
    expect(heights()).toEqual([315, 158]);
    model.panes()[0].setStretchFactor(1);
    expect(heights()).toEqual([237, 236]);
    expect(model.panes()[0].getStretchFactor()).toBe(1);
    expect(model.paneSize(1)).toEqual({ width: 740, height: 236 });
    expect(model.timeScale().width()).toBe(740);
  });

  it('adds the pane a series asks for, at the end', () => {
    const { model, line } = chart();
    line();
    const far = line(5);
    expect(model.panes()).toHaveLength(2);
    expect(far.paneIndex()).toBe(1);
    expect(far.priceToCoordinate(3)).toBeCloseTo(0.2 * model.paneSize(1).height, 8);
  });

  it('drops a pane its last series leaves, unless told to keep it', () => {
    const { model, line } = chart();
    line();
    const sub = line(1);
    model.removeSeries(sub);
    expect(model.panes()).toHaveLength(1);
    model.addPane(true);
    const kept = line(1);
    model.removeSeries(kept);
    expect(model.panes()).toHaveLength(2);
  });

  it('moves a series to another pane, with its data', () => {
    const { model, line } = chart();
    const main = line();
    const moved = line();
    moved.moveToPane(1);
    expect([main.paneIndex(), moved.paneIndex()]).toEqual([0, 1]);
    expect(moved.priceScale()).toBe(model.priceScale('right', 1));
    expect(moved.data()).toHaveLength(3);
    moved.moveToPane(0);
    expect(model.panes()).toHaveLength(1);
  });

  it('removes a pane with its series, but never the last one', () => {
    const { model, line } = chart();
    const main = line();
    const sub = line(1);
    model.removePane(1);
    expect(model.panes()).toHaveLength(1);
    expect(() => model.removeSeries(sub)).toThrow('not found');
    model.removePane(0);
    expect(model.panes()).toHaveLength(1);
    expect(main.paneIndex()).toBe(0);
  });
});

describe('resizing two panes', () => {
  it('shares their stretch by the drag, each keeping 30 px, and leaves the others', () => {
    const model = new ChartModel();
    model.resize({ width: 800, height: 500, timeAxisHeight: 26 });
    model.addPane();
    model.addPane();
    const [a, b, c] = model.panes();
    const before = [a.getHeight(), b.getHeight(), c.getHeight()];
    const drag = paneResize(a, b)!;
    drag(-40);
    expect(Math.abs(a.getHeight() - (before[0] - 40))).toBeLessThanOrEqual(1);
    expect(Math.abs(b.getHeight() - (before[1] + 40))).toBeLessThanOrEqual(1);
    expect(c.getHeight()).toBe(before[2]);
    drag(-10_000);
    expect(a.getHeight()).toBe(30);
    drag(10_000);
    expect(Math.abs(b.getHeight() - 30)).toBeLessThanOrEqual(1);
  });

  it('refuses panes with no room for both', () => {
    const model = new ChartModel();
    model.resize({ width: 800, height: 50 });
    model.addPane();
    expect(paneResize(model.panes()[0], model.panes()[1])).toBeNull();
  });
});

describe('the pane’s default price scale', () => {
  it('is the preferred side in use, else the other, else the first series’ own', () => {
    const model = new ChartModel();
    const pane = model.panes()[0];
    expect(pane.defaultPriceScale('right')).toBe(pane.priceScale('right'));
    model.addSeries({ kind: 'Line' }, { priceScaleId: 'volume' });
    expect(pane.defaultPriceScale('right')).toBe(pane.priceScale('volume'));
    model.addSeries({ kind: 'Line' }, { priceScaleId: 'left' });
    model.applyPriceScaleOptions('left', { visible: true });
    expect(pane.defaultPriceScale('right')).toBe(pane.priceScale('left'));
    model.addSeries({ kind: 'Line' });
    expect(pane.defaultPriceScale('right')).toBe(pane.priceScale('right'));
  });
});
