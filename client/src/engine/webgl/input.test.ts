import { PriceScaleMode } from 'lightweight-charts';
import { describe, expect, it, vi } from 'vitest';
import { FakeElement } from './testing/fakeHost';
import { interactiveChart } from './testing/interactiveChart';

describe('dragging a pane', () => {
  it('scrolls the time scale with the pointer, by a bar for each bar spacing', () => {
    const t = interactiveChart();
    const before = t.logical();
    // The first move past the click slop takes hold; the view follows from there.
    t.drag([300, 100], [310, 100], [370, 100]);
    expect(t.logical().from).toBeCloseTo(before.from - 60 / 6);
    expect(t.logical().to).toBeCloseTo(before.to - 60 / 6);
  });

  it('keeps following outside the chart, until the button is let go', () => {
    const t = interactiveChart();
    const before = t.logical();
    t.down(300, 100);
    t.mouse('mousemove', 310, 100, t.documentElement);
    t.mouse('mousemove', 910, 100, t.documentElement);
    t.mouse('mouseup', 910, 100, t.documentElement);
    expect(t.logical().from).toBeCloseTo(before.from - 100);
    t.mouse('mousemove', 100, 100, t.documentElement);
    expect(t.logical().from).toBeCloseTo(before.from - 100);
    expect(t.documentElement.listenerCount()).toBe(0);
  });

  it('scrolls a price scale that is not fitted to the data, and only that', () => {
    const t = interactiveChart();
    const scale = t.chart.priceScale('right');
    const fitted = scale.getVisibleRange()!;
    t.drag([300, 100], [310, 100], [310, 130]);
    expect(scale.getVisibleRange()).toEqual(fitted);
    scale.setAutoScale(false);
    t.drag([300, 100], [310, 100], [310, 130]);
    const held = scale.getVisibleRange()!;
    expect(held.from).toBeGreaterThan(fitted.from);
    expect(held.to - held.from).toBeCloseTo(fitted.to - fitted.from);
    // The price under the pointer went with it.
    expect(t.line.priceToCoordinate(t.line.coordinateToPrice(50)!)).toBeCloseTo(50);
  });

  it('does nothing when the flag is off, and follows the flags as they change', () => {
    const t = interactiveChart({ handleScroll: false });
    const before = t.logical();
    t.drag([300, 100], [310, 100], [370, 100]);
    expect(t.logical()).toEqual(before);
    t.chart.applyOptions({ handleScroll: true });
    t.drag([300, 100], [310, 100], [370, 100]);
    expect(t.logical().from).toBeCloseTo(before.from - 10);
  });
});

describe('the wheel', () => {
  it('zooms around the bar under the cursor, within the bar spacing limits', () => {
    const t = interactiveChart({ timeScale: { minBarSpacing: 4, maxBarSpacing: 12 } });
    const index = t.time.coordinateToLogical(200)!;
    const x = t.xOf(index);
    const event = t.wheel(x, 100, 0, -100);
    expect(event.defaultPrevented).toBe(true);
    expect(t.time.options().barSpacing).toBeCloseTo(6.6);
    expect(t.xOf(index)).toBeCloseTo(x);
    for (let i = 0; i < 20; i++) t.wheel(x, 100, 0, -100);
    expect(t.time.options().barSpacing).toBe(12);
    for (let i = 0; i < 40; i++) t.wheel(x, 100, 0, 100);
    expect(t.time.options().barSpacing).toBe(4);
  });

  it('scrolls sideways, also with shift held', () => {
    const t = interactiveChart();
    const before = t.logical();
    t.wheel(200, 100, -30, 0);
    expect(t.logical().from).toBeCloseTo(before.from - (80 * 0.3) / 6);
    t.wheel(200, 100, 0, -30, { shiftKey: true });
    expect(t.logical().from).toBeCloseTo(before.from - (80 * 0.6) / 6);
    expect(t.time.options().barSpacing).toBe(6);
  });

  it('is left to the page when its flag is off', () => {
    const t = interactiveChart({ handleScale: false });
    const before = t.logical();
    expect(t.wheel(200, 100, 0, -100).defaultPrevented).toBe(false);
    expect(t.logical()).toEqual(before);
    expect(t.wheel(200, 100, -30, 0).defaultPrevented).toBe(true);
    t.chart.applyOptions({ handleScroll: false });
    expect(t.wheel(200, 100, -30, 0).defaultPrevented).toBe(false);
  });
});

describe('the axes', () => {
  it('changes the bar spacing by a drag of the time axis', () => {
    const t = interactiveChart();
    t.drag([400, t.timeAxis], [410, t.timeAxis], [500, t.timeAxis]);
    expect(t.time.options().barSpacing).toBeCloseTo((6 * (t.width - 500)) / (t.width - 400));
  });

  it('scales a price axis by a drag, turning autoscale off', () => {
    const t = interactiveChart();
    const scale = t.chart.priceScale('right');
    const fitted = scale.getVisibleRange()!;
    t.drag([t.priceAxis, 100], [t.priceAxis, 110], [t.priceAxis, 180]);
    const scaled = scale.getVisibleRange()!;
    expect(scale.options().autoScale).toBe(false);
    expect(scaled.to - scaled.from).toBeGreaterThan(fitted.to - fitted.from);
    expect(scaled.to + scaled.from).toBeCloseTo(fitted.to + fitted.from);
    // The other pane's scale is its own.
    expect(t.chart.priceScale('right', 1).options().autoScale).toBe(true);
  });

  it('does not scale a percent or indexed axis', () => {
    for (const mode of [PriceScaleMode.Percentage, PriceScaleMode.IndexedTo100]) {
      const t = interactiveChart({ rightPriceScale: { mode } });
      const scale = t.chart.priceScale('right');
      const range = scale.getVisibleRange();
      t.drag([t.priceAxis, 100], [t.priceAxis, 110], [t.priceAxis, 180]);
      expect(scale.options().autoScale).toBe(true);
      expect(scale.getVisibleRange()).toEqual(range);
    }
  });

  it('is reset by a double click', () => {
    const t = interactiveChart({ timeScale: { rightOffset: 3 } });
    const scale = t.chart.priceScale('right');
    scale.setAutoScale(false);
    t.time.setVisibleLogicalRange({ from: 100, to: 150 });
    for (const [x, y] of [[t.priceAxis, 100], [400, t.timeAxis]]) {
      t.pause();
      t.click(x, y);
      t.click(x, y);
    }
    expect(scale.options().autoScale).toBe(true);
    expect(t.time.options().barSpacing).toBe(6);
    expect(t.time.scrollPosition()).toBe(3);
  });

  it('stays put when its flags are off', () => {
    const t = interactiveChart({
      handleScale: { axisPressedMouseMove: false, axisDoubleClickReset: false },
    });
    const scale = t.chart.priceScale('right');
    scale.setAutoScale(false);
    t.time.setVisibleLogicalRange({ from: 100, to: 150 });
    const range = scale.getVisibleRange();
    const logical = t.logical();
    for (const [x, y] of [[t.priceAxis, 100], [400, t.timeAxis]]) {
      t.drag([x, y], [x + 10, y], [x + 80, y + 40]);
      t.pause();
      t.click(x, y);
      t.click(x, y);
    }
    expect(scale.options().autoScale).toBe(false);
    expect(scale.getVisibleRange()).toEqual(range);
    expect(t.logical()).toEqual(logical);
  });

  it('shows what a drag there would do', () => {
    const t = interactiveChart();
    const cursor = () => t.parts().root.style.cursor;
    t.move(400, t.timeAxis);
    expect(cursor()).toBe('ew-resize');
    t.move(t.priceAxis, 100);
    expect(cursor()).toBe('ns-resize');
    t.move(200, 100);
    expect(cursor()).toBe('');
    t.chart.applyOptions({ handleScale: false });
    t.move(400, t.timeAxis);
    expect(cursor()).toBe('');
  });
});

describe('a fling', () => {
  const fling: [number, number][] = [[100, 100], [110, 100], [160, 100], [220, 100], [290, 100]];

  it('carries a touch drag on over several frames and then rests', () => {
    const t = interactiveChart({}, 2000);
    const before = t.logical();
    t.swipe(fling, 16);
    const released = t.logical();
    expect(released.from).toBeCloseTo(before.from - 180 / 6);
    expect(t.settle()).toBeGreaterThan(5);
    expect(t.logical().from).toBeLessThan(released.from - 10);
    expect(t.pendingFrames()).toBe(0);
  });

  it('does not follow a mouse drag unless asked to', () => {
    for (const mouse of [false, true]) {
      const t = interactiveChart({ kineticScroll: { mouse } }, 2000);
      t.down(...fling[0]);
      for (const point of fling.slice(1)) {
        t.advance(16);
        t.move(...point);
      }
      t.up(...fling[fling.length - 1]);
      const released = t.logical().from;
      t.settle();
      if (mouse) expect(t.logical().from).toBeLessThan(released - 10);
      else expect(t.logical().from).toBe(released);
    }
  });

  it('stops when the chart is pressed again', () => {
    const t = interactiveChart({}, 2000);
    t.swipe(fling, 16);
    t.advance(16);
    t.runFrames();
    t.pause();
    t.down(300, 100);
    const held = t.logical();
    t.settle();
    expect(t.logical()).toEqual(held);
  });
});

describe('touch', () => {
  it('pans with one finger, keeping the page still', () => {
    const t = interactiveChart({ kineticScroll: { touch: false } });
    const before = t.logical();
    const [, , moved] = t.swipe([[100, 100], [110, 100], [170, 100]]);
    expect(moved.defaultPrevented).toBe(true);
    expect(t.logical().from).toBeCloseTo(before.from - 10);
    expect(t.moved).not.toHaveBeenCalled();
    expect(t.documentElement.listenerCount()).toBe(0);
  });

  it('leaves a vertical drag to the page when vertTouchDrag is off', () => {
    const t = interactiveChart({ handleScroll: { vertTouchDrag: false } });
    const before = t.logical();
    const events = t.swipe([[100, 100], [101, 130], [160, 180]]);
    expect(events.map((e) => e.defaultPrevented)).toEqual([false, false, false, false]);
    expect(t.logical()).toEqual(before);
    t.swipe([[100, 100], [130, 101], [190, 101]]);
    expect(t.logical().from).toBeLessThan(before.from);
  });

  it('pinches around the middle of the fingers', () => {
    const t = interactiveChart();
    const index = t.time.coordinateToLogical(200)!;
    const x = t.xOf(index);
    const fingers = (spread: number) => [{ id: 1, x: x - spread, y: 100 }, { id: 2, x: x + spread, y: 100 }];
    t.touches('touchstart', [fingers(50)[0]]);
    t.touches('touchstart', [fingers(50)[1]], fingers(50));
    const moved = t.touches('touchmove', fingers(60), fingers(60));
    expect(moved.defaultPrevented).toBe(true);
    expect(t.time.options().barSpacing).toBeCloseTo(6 + 1 * 0.6);
    expect(t.xOf(index)).toBeCloseTo(x);
    t.touches('touchend', fingers(60));
  });

  it('leaves a pinch to the page when pinch is off', () => {
    const t = interactiveChart({ handleScale: { pinch: false } });
    const fingers = (spread: number) => [{ id: 1, x: 200 - spread, y: 100 }, { id: 2, x: 200 + spread, y: 100 }];
    t.touches('touchstart', fingers(50));
    expect(t.touches('touchmove', fingers(90), fingers(90)).defaultPrevented).toBe(false);
    expect(t.time.options().barSpacing).toBe(6);
  });

  it('forgets a finger the browser takes back to scroll the page', () => {
    const t = interactiveChart();
    const before = t.logical();
    t.touches('touchstart', [{ id: 1, x: 100, y: 100 }]);
    t.touches('touchcancel', [{ id: 1, x: 100, y: 100 }]);
    expect(t.documentElement.listenerCount()).toBe(0);
    expect(t.pendingTimers()).toBe(0);
    t.swipe([[100, 100], [110, 100], [170, 100]]);
    expect(t.logical().from).toBeLessThan(before.from);
  });

  it('clicks on a tap and double clicks on two, ignoring the mouse events the browser makes of them', () => {
    const t = interactiveChart();
    const click = vi.fn();
    const double = vi.fn();
    t.chart.subscribeClick(click);
    t.chart.subscribeDblClick(double);
    const [, end] = t.swipe([[200, 100]]);
    expect(end.defaultPrevented).toBe(true);
    t.click(200, 100);
    expect(click).toHaveBeenCalledTimes(1);
    expect(double).not.toHaveBeenCalled();
    t.pause();
    const finger = [{ id: 1, x: 200, y: 100 }];
    for (let i = 0; i < 2; i++) {
      t.touches('touchstart', finger);
      t.touches('touchend', finger);
    }
    expect(click).toHaveBeenCalledTimes(2);
    expect(double).toHaveBeenCalledTimes(1);
  });

  it('keeps the native behaviour of what the app puts in a pane', () => {
    const t = interactiveChart();
    const legend = new FakeElement('button');
    (t.chart.panes()[0].getHTMLElement() as unknown as FakeElement).appendChild(legend);
    t.touches('touchstart', [{ id: 1, x: 20, y: 20 }], undefined, legend);
    expect(t.touches('touchend', [{ id: 1, x: 20, y: 20 }], undefined, legend).defaultPrevented).toBe(false);
  });

  it('moves the crosshair instead of the chart after a long press, until the next tap', () => {
    const t = interactiveChart();
    const before = t.logical();
    t.touches('touchstart', [{ id: 1, x: 200, y: 100 }]);
    t.advance(240);
    expect(t.lastMove().point).toEqual({ x: 200, y: 100 });
    const placed = t.lastMove().logical!;
    t.touches('touchmove', [{ id: 1, x: 260, y: 100 }]);
    t.touches('touchend', [{ id: 1, x: 260, y: 100 }]);
    expect(t.lastMove().logical).toBe(placed + 10);
    expect(t.logical()).toEqual(before);
    t.pause();
    t.swipe([[50, 50]]);
    expect(t.lastMove().point).toBeUndefined();
  });
});

describe('the separator between panes', () => {
  const heights = (t: ReturnType<typeof interactiveChart>) => [t.chart.paneSize(0).height, t.chart.paneSize(1).height];
  const fills = (t: ReturnType<typeof interactiveChart>) => t.parts().overlay.take().filter((d) => d.op === 'fillRect' && d.height === 9);

  it('turns the cursor and lights up under the pointer', () => {
    const t = interactiveChart({ layout: { panes: { separatorHoverColor: '#2a3142' } } });
    t.move(200, t.separator + 3);
    t.runFrames();
    expect(t.parts().root.style.cursor).toBe('row-resize');
    expect(fills(t)).toMatchObject([{ fillStyle: '#2a3142', x: 0, y: t.separator - 4, width: 800 }]);
    t.move(200, 50);
    t.runFrames();
    expect(t.parts().root.style.cursor).toBe('');
    expect(fills(t)).toEqual([]);
  });

  it('moves the boundary between its two panes, each keeping 30 px', () => {
    const t = interactiveChart();
    const [top, bottom] = heights(t);
    const y = t.separator;
    t.drag([200, y], [200, y - 10], [200, y - 50]);
    expect(Math.abs(heights(t)[0] - (top - 50))).toBeLessThanOrEqual(1);
    expect(heights(t)[0] + heights(t)[1]).toBe(top + bottom);
    t.drag([200, y - 50], [200, y - 60], [200, 0]);
    expect(heights(t)[0]).toBe(30);
    t.drag([200, 30], [200, 40], [200, 2000]);
    expect(heights(t)[1]).toBe(30);
  });

  it('is not there with enableResize off', () => {
    const t = interactiveChart({ layout: { panes: { enableResize: false } } });
    const before = heights(t);
    t.move(200, t.separator);
    t.runFrames();
    expect(t.parts().root.style.cursor).toBe('');
    expect(fills(t)).toEqual([]);
    t.drag([200, t.separator], [200, t.separator - 10], [200, t.separator - 50]);
    expect(heights(t)).toEqual(before);
  });
});

describe('animated scrolling', () => {
  it('returns to the newest bar over several frames, and a drag cancels it', () => {
    const t = interactiveChart();
    t.time.setVisibleLogicalRange({ from: 100, to: 200 });
    t.settle();
    const start = t.time.scrollPosition();
    t.time.scrollToRealTime();
    expect(t.time.scrollPosition()).toBe(start);
    t.advance(100);
    t.runFrames();
    expect(t.time.scrollPosition()).toBeCloseTo(start * 0.75);
    expect(t.settle(100)).toBe(3);
    expect(t.time.scrollPosition()).toBe(0);

    t.time.setVisibleLogicalRange({ from: 100, to: 200 });
    t.settle();
    t.time.scrollToRealTime();
    t.advance(100);
    t.runFrames();
    t.down(300, 100);
    const held = t.time.scrollPosition();
    t.settle(100);
    expect(t.time.scrollPosition()).toBe(held);
  });
});

describe('frames and listeners', () => {
  it('paints once for any number of inputs between two frames, and asks for none when idle', () => {
    const t = interactiveChart();
    t.move(200, 100);
    t.settle();
    expect(t.pendingFrames()).toBe(0);
    t.gl.take();
    t.parts().text.take();
    t.parts().overlay.take();
    t.move(210, 100);
    t.wheel(210, 100, 0, -100);
    t.wheel(210, 100, -50, 0);
    t.drag([300, 100], [310, 100], [370, 100]);
    expect(t.pendingFrames()).toBe(1);
    t.runFrames();
    expect(t.parts().overlay.take().filter((d) => d.op === 'clearRect')).toHaveLength(1);
    expect(t.parts().text.take().filter((d) => d.op === 'clearRect')).toHaveLength(1);
    expect(t.pendingFrames()).toBe(0);
  });

  it('redraws the overlay alone when only the crosshair moved', () => {
    const t = interactiveChart();
    t.move(200, 100);
    t.settle();
    t.gl.take();
    t.parts().text.take();
    t.parts().overlay.take();
    t.move(250, 120);
    t.runFrames();
    expect(t.gl.take()).toEqual([]);
    expect(t.parts().text.take()).toEqual([]);
    expect(t.parts().overlay.take().some((d) => d.op === 'stroke')).toBe(true);
  });

  it('asks for no frame when a subscriber removes the chart in the middle of an input', () => {
    const t = interactiveChart();
    t.chart.subscribeClick(() => t.chart.remove());
    t.click(200, 100);
    expect(t.pendingFrames()).toBe(0);
    const other = interactiveChart();
    other.chart.subscribeCrosshairMove(() => other.chart.remove());
    other.move(200, 100);
    expect(other.pendingFrames()).toBe(0);
  });

  it('leaves no listener, timer or frame behind when removed', () => {
    const t = interactiveChart({}, 2000);
    const root = t.parts().root;
    t.swipe([[100, 100], [110, 100], [160, 100], [220, 100]], 16);
    t.touches('touchstart', [{ id: 1, x: 200, y: 100 }]);
    t.down(300, 100);
    t.time.scrollToRealTime();
    t.chart.remove();
    expect(root.listenerCount()).toBe(0);
    expect(t.documentElement.listenerCount()).toBe(0);
    expect(t.pendingTimers()).toBe(0);
    expect(t.pendingFrames()).toBe(0);
  });
});
