import { describe, expect, it, vi } from 'vitest';
import { UTC_CALENDAR } from '../../../../shared/timeframes';
import { DEFAULT_TPO_SETTINGS } from '../../lib/tpoSettings';
import type { Candle } from '../../types';
import { MAX_PROFILE_ROWS, LABEL_MIN_PITCH_PX, LETTER_HEIGHT_PX, LETTER_WIDTH_PX, TpoPrimitive, type TpoDrawing } from './tpoPrimitive';

/** 2023-11-14 00:00:00 UTC. */
const DAY0 = 1_699_920_000;
const bar = (time: number, low: number, high: number): Candle => ({ time, open: low, high, low, close: high, volume: 1 });
/** Three days of 30m bars, each day four blocks climbing from 100 more than the day before. */
const BARS = [0, 1, 2].flatMap((day) => Array.from({ length: 48 }, (_, i) => bar(DAY0 + day * 86_400 + i * 1800, 100 + day * 100 + Math.min(i, 3), 110 + day * 100 + Math.min(i, 3))));

/** A primitive on a fake chart of 1000 by 600 px: bar `i` centred at `(i - from) * spacing`, a price `pxPerPrice` tall. */
function setup({ spacing = 12, pxPerPrice = 2, from = 0, candles = BARS, barSeconds = 1800 } = {}) {
  const view = { spacing, pxPerPrice, from };
  const drawing: TpoDrawing = {
    blocks: BARS,
    blockSeconds: 1800,
    rule: UTC_CALENDAR,
    candles,
    barSeconds,
    settings: DEFAULT_TPO_SETTINGS,
    colors: { text: '#ffffff', muted: '#999999', background: '#000000' },
    font: 'sans-serif',
  };
  const x = (i: number) => (i - view.from) * view.spacing;
  const y = (price: number) => 600 - (price - 80) * view.pxPerPrice;
  const prim = new TpoPrimitive(() => drawing);
  const requestUpdate = vi.fn();
  prim.attached({
    chart: {
      paneSize: () => ({ width: 1000, height: 600 }),
      timeScale: () => ({
        getVisibleLogicalRange: () => ({ from: view.from, to: view.from + 1000 / view.spacing }),
        logicalToCoordinate: x,
        timeToCoordinate: (t: number) => {
          const i = candles.findIndex((c) => c.time === t);
          return i < 0 ? null : x(i);
        },
      }),
    },
    series: {
      priceToCoordinate: y,
      coordinateToPrice: (py: number) => (600 - py) / view.pxPerPrice + 80,
      priceFormatter: () => ({ format: (p: number) => p.toFixed(2) }),
    },
    requestUpdate,
  } as never);
  const paint = () => {
    const rects: { fill: string; x: number; y: number; w: number }[] = [];
    const texts: { text: string; x: number; y: number }[] = [];
    const ctx = {
      fillStyle: '',
      save: () => {},
      restore: () => {},
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      stroke: () => {},
      strokeText: () => {},
      setLineDash: () => {},
      fillRect(x: number, y: number, w: number) {
        rects.push({ fill: this.fillStyle, x, y, w });
      },
      fillText(text: string, x: number, y: number) {
        texts.push({ text, x, y });
      },
    };
    const target = { useMediaCoordinateSpace: (f: (s: unknown) => void) => f({ context: ctx, mediaSize: { width: 1000, height: 600 } }) };
    for (const v of prim.paneViews()) v.renderer()!.draw(target as never);
    const letters = texts.filter((t) => t.text.length === 1);
    const labels = texts.filter((t) => t.text.length > 1);
    return { rects, letters, labels };
  };
  return { drawing, prim, paint, view, y, requestUpdate };
}

describe('TpoPrimitive', () => {
  it('draws only the sessions in view, each from its first bar', () => {
    // Day 1 begins at bar 48; with 12 px bars the pane holds 83 of them.
    const all = setup().paint();
    expect(all.labels.map((l) => l.text.split(' ')[0])).toEqual(['POC', 'VAH', 'VAL', 'POC', 'VAH', 'VAL']);
    // The left edge of each profile is the left edge of its session's first bar.
    expect(Math.min(...all.rects.map((r) => r.x))).toBe(-6);
    expect(all.rects.some((r) => r.x === 48 * 12 - 6)).toBe(true);
    expect(all.rects.every((r) => r.x < 96 * 12 - 6)).toBe(true);

    const third = setup({ from: 96 }).paint();
    expect(third.labels).toHaveLength(3);
    expect(Math.min(...third.rects.map((r) => r.x))).toBe(-6);
    // Day three's prices.
    expect(Number(third.labels[0].text.split(' ')[1])).toBeGreaterThanOrEqual(300);
  });

  it('writes letters in cells wide and tall enough, and fills plain blocks below that', () => {
    const wide = setup({ spacing: LETTER_WIDTH_PX }).paint();
    expect(wide.letters.length).toBeGreaterThan(0);
    expect(wide.letters.length).toBe(wide.rects.length);
    const narrow = setup({ spacing: LETTER_WIDTH_PX - 1 }).paint();
    expect(narrow.letters).toEqual([]);
    expect(narrow.rects.length).toBeGreaterThan(0);
  });

  it('keeps its rows tall enough for letters as the price scale is squeezed', () => {
    const out = setup({ pxPerPrice: 0.5 }).paint();
    const tops = [...new Set(out.rects.map((r) => r.y))].sort((a, b) => a - b);
    for (let i = 1; i < tops.length; i++) expect(tops[i] - tops[i - 1]).toBeGreaterThanOrEqual(LETTER_HEIGHT_PX);
  });

  it('makes a cell one block wide on a chart of longer bars', () => {
    const hourly = BARS.filter((c) => c.time % 3600 === 0);
    const out = setup({ spacing: 24, candles: hourly, barSeconds: 3600 }).paint();
    expect(out.rects[0].w).toBe(11);
    // Day two's profile starts at its first hourly bar.
    expect(out.rects.some((r) => r.x === 24 * 24 - 12)).toBe(true);
  });

  it('labels no price where the sessions are too close for the words', () => {
    // A day of 48 bars is as wide as the labels need, or a pixel short.
    const roomy = setup({ spacing: LABEL_MIN_PITCH_PX / 48 }).paint();
    expect(roomy.labels).toHaveLength(9);
    const close = setup({ spacing: (LABEL_MIN_PITCH_PX - 1) / 48 }).paint();
    expect(close.labels).toEqual([]);
    expect(close.rects.length).toBeGreaterThan(0);
  });

  it('writes the price each line is drawn at: the middle of the POC row, the outer edges of the value area', () => {
    const t = setup();
    for (const label of t.paint().labels.filter((l) => l.text.startsWith('POC'))) {
      // Its height on the pane is the price it names.
      expect(label.y).toBeCloseTo(t.y(Number(label.text.split(' ')[1])), 6);
    }
    const [poc, vah, val] = t.paint().labels.map((l) => Number(l.text.split(' ')[1]));
    expect(vah).toBeGreaterThan(poc);
    expect(val).toBeLessThan(poc);
  });

  it('keeps the labels of close rows apart', () => {
    const [poc, vah, val] = setup().paint().labels;
    expect(poc.y - vah.y).toBeGreaterThanOrEqual(12);
    expect(val.y - poc.y).toBeGreaterThanOrEqual(12);
  });

  it('draws rows of a fixed number of ticks', () => {
    const t = setup({ pxPerPrice: 6 });
    // The bars' prices are whole: a tick is 1.
    t.drawing.settings = { ...DEFAULT_TPO_SETTINGS, rowTicks: 2 };
    const tops = [...new Set(t.paint().rects.map((r) => r.y))].sort((a, b) => a - b);
    expect(tops[1] - tops[0]).toBe(12);
    t.drawing.settings = { ...DEFAULT_TPO_SETTINGS, rowTicks: 5 };
    const wider = [...new Set(t.paint().rects.map((r) => r.y))].sort((a, b) => a - b);
    expect(wider[1] - wider[0]).toBe(30);
  });

  it('widens a fixed row size that would give a profile too many rows', () => {
    const t = setup();
    t.drawing.blocks = [bar(DAY0, 0, 100_000)];
    t.drawing.settings = { ...DEFAULT_TPO_SETTINGS, rowTicks: 1 };
    const { rects } = t.paint();
    expect(rects.length).toBeGreaterThan(MAX_PROFILE_ROWS / 2);
    expect(rects.length).toBeLessThanOrEqual(MAX_PROFILE_ROWS);
  });

  it('says the automatic row size in ticks, and none without bars or a chart', () => {
    const t = setup({ pxPerPrice: 2 });
    // 14 px rows at 0.5 a pixel are 7 ticks, rounded up to 10.
    expect(t.prim.autoTicks()).toBe(10);
    t.view.pxPerPrice = 20;
    expect(t.prim.autoTicks()).toBe(1);
    t.drawing.blocks = [];
    expect(t.prim.autoTicks()).toBeNull();
    t.drawing.blocks = BARS;
    t.prim.detached();
    expect(t.prim.autoTicks()).toBeNull();
  });

  it('cuts and merges the profiles as the settings say, redrawing on an edit', () => {
    const t = setup();
    expect(t.paint().labels).toHaveLength(6);
    t.drawing.settings = { ...DEFAULT_TPO_SETTINGS, compositeSessions: 2 };
    // Days two and three are one profile from day two's first bar; day one is another.
    const merged = t.paint();
    expect(merged.labels).toHaveLength(6);
    expect(merged.rects.filter((r) => r.x === 48 * 12 - 6).length).toBeGreaterThan(0);
    t.drawing.settings = { ...DEFAULT_TPO_SETTINGS, profileLength: 24 };
    expect(t.paint().rects.some((r) => r.x === 24 * 12 - 6)).toBe(true);
  });

  it('draws nothing without bars, and repaints on request', () => {
    const t = setup();
    t.drawing.blocks = [];
    expect(t.paint().rects).toEqual([]);
    t.prim.update();
    expect(t.requestUpdate).toHaveBeenCalledOnce();
  });
});
