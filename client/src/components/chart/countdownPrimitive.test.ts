import { afterEach, describe, expect, it, vi } from 'vitest';
import { downColor, setTheme, upColor } from '../../lib/theme';
import { CountdownPrimitive, LABEL_HEIGHT, type CountdownBar } from './countdownPrimitive';

const OPEN = Date.UTC(2024, 0, 10, 12, 0, 0) / 1000;
const NOW = OPEN * 1000 + 23000;

function make(over: { bar?: CountdownBar | null; enabled?: boolean; y?: number | null; tf?: string } = {}) {
  const clock = { now: NOW };
  const state = { bar: over.bar === undefined ? ({ time: OPEN, close: 50, up: true } as CountdownBar | null) : over.bar, enabled: over.enabled ?? true, y: over.y === undefined ? 100 : over.y };
  const prim = new CountdownPrimitive(() => state.bar, () => over.tf ?? '1m', () => state.enabled, '#00ff00', '#ff0000', () => clock.now);
  const requestUpdate = vi.fn();
  prim.attached({ series: { priceToCoordinate: () => state.y }, requestUpdate } as never);
  return { prim, state, clock, requestUpdate, view: () => prim.priceAxisViews()[0] };
}

describe('CountdownPrimitive', () => {
  it('has one view with the formatted time and sits one label under the close', () => {
    const { view, prim } = make();
    expect(prim.priceAxisViews()).toHaveLength(1);
    expect(view().text()).toBe('00:37');
    expect(view().coordinate()).toBe(100 + LABEL_HEIGHT);
    expect(view().visible?.()).toBe(true);
  });
  it('hides when disabled, off the scale, or with nothing to count', () => {
    expect(make({ enabled: false }).view().visible?.()).toBe(false);
    expect(make({ y: null }).view().visible?.()).toBe(false);
    expect(make({ bar: null }).view().visible?.()).toBe(false);
    expect(make({ bar: { time: OPEN - 3600, close: 1, up: true } }).view().visible?.()).toBe(false);
    expect(make({ tf: 'zz' }).view().visible?.()).toBe(false);
  });
  it('takes its colour from the bar: up, down or a Pine colour', () => {
    expect(make().view().backColor()).toBe('#00ff00');
    expect(make({ bar: { time: OPEN, close: 1, up: false } }).view().backColor()).toBe('#ff0000');
    const pine = make({ bar: { time: OPEN, close: 1, up: false, color: '#ffff00' } }).view();
    expect(pine.backColor()).toBe('#ffff00');
    expect(pine.textColor()).toBe('#000000');
  });
  it('tick asks for one repaint per change of the text', () => {
    const { prim, clock, requestUpdate } = make();
    prim.tick();
    clock.now += 400;
    prim.tick();
    expect(requestUpdate).toHaveBeenCalledTimes(1);
    clock.now += 1000;
    prim.tick();
    expect(requestUpdate).toHaveBeenCalledTimes(2);
  });
  it('asks for none while a long bar shows the same days and hours', () => {
    const { prim, clock, view, requestUpdate } = make({ tf: '1w' });
    expect(view().text()).toMatch(/^\dd \d\dh$/);
    prim.tick();
    requestUpdate.mockClear();
    for (let minute = 0; minute < 5; minute++) {
      clock.now += 60_000;
      prim.tick();
    }
    expect(requestUpdate).not.toHaveBeenCalled();
  });
  it('asks for a repaint when the colour flips or the label appears or goes', () => {
    const { prim, state, clock, view, requestUpdate } = make();
    const ticked = () => {
      requestUpdate.mockClear();
      prim.tick();
      prim.tick();
      return requestUpdate.mock.calls.length;
    };
    expect(ticked()).toBe(1);
    state.bar = { time: OPEN, close: 50, up: false };
    expect(ticked()).toBe(1);
    state.enabled = false;
    expect(ticked()).toBe(1);
    state.enabled = true;
    expect(ticked()).toBe(1);
    clock.now = (OPEN + 60) * 1000; // the bar ended
    expect(view().visible?.()).toBe(false);
    expect(ticked()).toBe(1);
    clock.now += 1000;
    expect(ticked()).toBe(0);
  });
  it('a forced tick always asks, and records what it asked for', () => {
    const { prim, requestUpdate } = make();
    prim.tick(true);
    prim.tick(true);
    expect(requestUpdate).toHaveBeenCalledTimes(2);
    prim.tick();
    expect(requestUpdate).toHaveBeenCalledTimes(2);
  });
  it('asks again after it is attached anew', () => {
    const { prim, requestUpdate } = make();
    prim.tick();
    prim.detached();
    prim.attached({ series: { priceToCoordinate: () => 100 }, requestUpdate } as never);
    prim.tick();
    expect(requestUpdate).toHaveBeenCalledTimes(2);
  });
});

describe('CountdownPrimitive under OpenMarket', () => {
  afterEach(() => {
    setTheme('classic');
    vi.unstubAllGlobals();
  });
  it('wears the theme up and down colours with readable text', () => {
    vi.stubGlobal('document', { documentElement: { setAttribute: () => {} } });
    setTheme('openmarket');
    const mk = (up: boolean) => {
      const prim = new CountdownPrimitive(() => ({ time: OPEN, close: 50, up }), () => '1m', () => true, upColor, downColor, () => NOW);
      prim.attached({ series: { priceToCoordinate: () => 100 }, requestUpdate: vi.fn() } as never);
      return prim.priceAxisViews()[0];
    };
    expect(mk(true).backColor()).toBe('#d97755'); // the default chart palette, Terracotta
    expect(mk(true).textColor()).toBe('#ffffff'); // textOn: luminance 0.57 is under its 0.6 cut
    expect(mk(false).backColor()).toBe('#cecece');
    expect(mk(false).textColor()).toBe('#000000'); // a light grey takes dark text
  });
});
