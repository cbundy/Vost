import { describe, expect, it, vi } from 'vitest';
import { UTC_CALENDAR } from '../../../../shared/timeframes';
import { DEFAULT_TPO_SETTINGS, type TpoSettings } from '../../lib/tpoSettings';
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
    colors: { text: '#ffffff', muted: '#999999', background: '#000000', up: '#00ff00', down: '#ff0000' },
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
    const texts: { text: string; x: number; y: number; fill: string; font: string }[] = [];
    const outlines: { stroke: string; x: number; y: number; w: number; h: number }[] = [];
    const dashes: number[][] = [];
    const strokes: { from: number; to: number; y: number; color: string; dash: number[] }[] = [];
    const halos: { text: string; stroke: string }[] = [];
    let from = 0;
    const ctx = {
      fillStyle: '',
      strokeStyle: '',
      font: '',
      save: () => {},
      restore: () => {},
      beginPath: () => {},
      moveTo: (x: number) => {
        from = x;
      },
      lineTo(x: number, y: number) {
        strokes.push({ from, to: x, y, color: this.strokeStyle, dash: dashes.at(-1) ?? [] });
      },
      stroke: () => {},
      strokeText(text: string) {
        halos.push({ text, stroke: this.strokeStyle });
      },
      setLineDash: (dash: number[]) => dashes.push(dash),
      strokeRect(x: number, y: number, w: number, h: number) {
        outlines.push({ stroke: this.strokeStyle, x, y, w, h });
      },
      fillRect(x: number, y: number, w: number) {
        rects.push({ fill: this.fillStyle, x, y, w });
      },
      fillText(text: string, x: number, y: number) {
        texts.push({ text, x, y, fill: this.fillStyle, font: this.font });
      },
    };
    const target = { useMediaCoordinateSpace: (f: (s: unknown) => void) => f({ context: ctx, mediaSize: { width: 1000, height: 600 } }) };
    // As the chart does: every view under the series, then those on top.
    const views = prim.paneViews();
    for (const v of [...views.filter((v) => v.zOrder!() === 'bottom'), ...views.filter((v) => v.zOrder!() === 'top')]) v.renderer()!.draw(target as never);
    const letters = texts.filter((t) => t.text.length === 1);
    const labels = texts.filter((t) => t.text.length > 1);
    return { rects, letters, labels, outlines, dashes, strokes, halos };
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

describe('TpoPrimitive with the Color tab\'s settings', () => {
  /**
   * One day of four 30m blocks over rows 10 wide from 100: A 100-119, B 100-109, C 110-119, D 130-139 (and 120-129
   * untraded). It opens at 105 and closes at 135.
   */
  const day = [
    { time: DAY0, open: 105, high: 119, low: 100, close: 110, volume: 1 },
    { time: DAY0 + 1800, open: 108, high: 109, low: 100, close: 101, volume: 1 },
    { time: DAY0 + 3600, open: 111, high: 119, low: 110, close: 118, volume: 1 },
    { time: DAY0 + 5400, open: 131, high: 139, low: 130, close: 135, volume: 1 },
  ];
  const CUSTOM = ['#110000', '#001100', '#000011', '#333333'] as const;
  const draw = (patch: Partial<TpoSettings> = {}, spacing = 20) => {
    const t = setup({ spacing, pxPerPrice: 2, candles: day });
    t.drawing.blocks = day;
    t.drawing.settings = { ...DEFAULT_TPO_SETTINGS, rowTicks: 10, valueAreaPct: 50, customColorsOn: true, customColors: [...CUSTOM], ...patch };
    const out = t.paint();
    /** Each cell as `letter@price of its row`. */
    const name = (cell: { x: number; y: number }) => {
      const hit = out.letters.find((l) => l.x > cell.x && l.x < cell.x + spacing && l.y > cell.y && l.y < cell.y + 20);
      return hit ? `${hit.text}@${Math.round((600 - cell.y) / 2 + 80) - 10}` : '?';
    };
    const fills = Object.fromEntries(out.rects.map((r) => [name(r), r.fill]));
    return { ...out, fills, name };
  };
  const inks = (out: ReturnType<typeof draw>) => out.letters.map((l) => `${l.text}:${l.fill}`);

  it('fills the POC in the text colour, value rows by the block\'s period and the rest in grey', () => {
    // Rows 100 (A B) and 110 (A C) tie; 110 is the POC, nearer the middle. The value area of 50% is 100 to 119.
    const { fills } = draw();
    expect(fills).toEqual({
      'A@100': '#110000',
      'B@100': '#001100',
      'A@110': '#ffffff',
      'C@110': '#ffffff',
      'D@130': 'rgba(153,153,153,0.55)',
    });
  });

  it('paints the rows outside the value area in the picked colour, or like the rest when switched off', () => {
    expect(draw({ outsideColor: '#ff00ff' }).fills['D@130']).toBe('rgba(255,0,255,0.55)');
    expect(draw({ outsideVa: false, outsideColor: '#ff00ff' }).fills['D@130']).toBe('#333333');
  });

  it('colours by the distance from the POC in Gradient mode', () => {
    const { fills } = draw({ colorMode: 'gradient', outsideVa: false });
    expect([fills['A@100'], fills['B@100'], fills['A@110'], fills['D@130']]).toEqual(['#333333', '#333333', '#ffffff', '#333333']);
  });

  it('rotates the colours from one session to the next', () => {
    const two = [...day, ...day.map((c) => ({ ...c, time: c.time + 86_400 }))];
    const chart = setup({ spacing: 20, candles: two });
    chart.drawing.blocks = two;
    const fills = (colorPerSession: boolean) => {
      chart.drawing.settings = { ...DEFAULT_TPO_SETTINGS, rowTicks: 10, customColorsOn: true, customColors: [...CUSTOM], outsideVa: false, colorPerSession };
      const { rects } = chart.paint();
      // Each day's four blocks are five cells, the POC's two in the text colour.
      return [rects.slice(0, 5), rects.slice(5, 10)].map((cells) => cells.map((r) => r.fill));
    };
    expect(fills(false)).toEqual(Array(2).fill(['#110000', '#001100', '#ffffff', '#ffffff', '#333333']));
    expect(fills(true)).toEqual([
      ['#110000', '#001100', '#ffffff', '#ffffff', '#333333'],
      ['#001100', '#000011', '#ffffff', '#ffffff', '#110000'],
    ]);
  });

  it('writes letters alone, in the cells\' colours', () => {
    const out = draw({ blockDisplay: 'letters' });
    expect(out.rects).toEqual([]);
    expect(inks(out)).toEqual(['A:#110000', 'B:#001100', 'A:#ffffff', 'C:#ffffff', 'D:#999999']);
  });

  it('keeps blocks where cells are too small for letters, even when letters alone are asked for', () => {
    const t = setup({ spacing: LETTER_WIDTH_PX - 1 });
    t.drawing.settings = { ...DEFAULT_TPO_SETTINGS, blockDisplay: 'letters' };
    const out = t.paint();
    expect(out.letters).toEqual([]);
    expect(out.rects.length).toBeGreaterThan(0);
  });

  it('never writes letters as blocks', () => {
    const out = draw({ blockDisplay: 'blocks' });
    expect(out.letters).toEqual([]);
    expect(out.rects).toHaveLength(5);
  });

  it('writes letters in the chosen font and weight, the theme\'s at 600 by default', () => {
    expect(draw().letters[0].font).toBe('600 10px sans-serif');
    expect(draw({ font: 'mono', fontWeight: 'bold' }).letters[0].font).toBe('700 10px monospace');
    expect(draw({ font: 'serif', fontWeight: 'normal' }).letters[0].font).toBe('400 10px serif');
  });

  it('outlines the cells of the first and last block, ringing a POC cell so that it shows', () => {
    expect(draw().outlines).toEqual([]);
    const out = draw({ highlightStartEnd: true });
    const at = (stroke: string) => out.outlines.filter((o) => o.stroke === stroke).map((o) => out.rects.find((r) => o.x > r.x && o.x < r.x + 2 && o.y > r.y && o.y < r.y + 2)!);
    // A is the first block (rows 100 and 110), D the last.
    expect(at('#ffffff').map((r) => out.name(r))).toEqual(['A@100', 'A@110', 'D@130']);
    expect(out.outlines.filter((o) => o.stroke === '#000000')).toHaveLength(1);
  });

  it('fills the open\'s cell in the up colour and the close\'s in the down colour', () => {
    expect(draw({ highlightOpen: true }).fills).toMatchObject({ 'A@100': '#00ff00', 'B@100': '#001100', 'D@130': 'rgba(153,153,153,0.55)' });
    expect(draw({ highlightClose: true }).fills).toMatchObject({ 'A@100': '#110000', 'D@130': '#ff0000' });
    expect(Object.values(draw().fills)).not.toContain('#00ff00');
  });

  it.each([
    ['solid', []],
    ['dashed', [6, 4]],
    ['dotted', [1.5, 3]],
  ] as const)('draws the level lines %s', (levelLineStyle, dash) => {
    expect(draw({ levelLineStyle }).dashes).toEqual([dash, []]);
  });
});

describe('TpoPrimitive with the Profile tab\'s settings', () => {
  /** The level lines of a paint as `[from, to]`, on a chart showing `from` onwards. */
  const lines = (patch: Partial<TpoSettings>, from = 0) => {
    const t = setup({ from });
    t.drawing.settings = { ...DEFAULT_TPO_SETTINGS, ...patch };
    return t.paint();
  };

  it('runs the lines of profiles left of the view into it only when they are extended to the right edge', () => {
    // Day three alone is in view: its labels, or all three days' with their lines to the right edge.
    expect(lines({}, 96).strokes).toHaveLength(3);
    const right = lines({ extendLines: 'right' }, 96);
    expect(right.strokes).toHaveLength(9);
    expect(right.strokes.every((s) => s.to === 1000)).toBe(true);
    // The older days draw no cells.
    expect(right.rects).toEqual(lines({}, 96).rects);
  });

  it('ends a session\'s lines where its last block does', () => {
    // Day one's last block ends where day two's first bar begins, far past its profile.
    const [first] = lines({ extendLines: 'session' }).strokes;
    expect(first.to).toBe(48 * 12 - 6);
    const t = setup({ from: 0 });
    t.drawing.settings = { ...DEFAULT_TPO_SETTINGS, extendLines: 'session', compositeSessions: 2 };
    // The composite of days two and three ends with day three's last block, past the newest bar.
    expect(t.paint().strokes.at(-1)!.to).toBe(144 * 12 - 6);
  });

  it('finds the value area anew when the method or the volume switch changes', () => {
    const day = [
      { ...bar(DAY0, 100, 100), volume: 1 },
      { ...bar(DAY0 + 1800, 101, 101), volume: 1 },
      { ...bar(DAY0 + 3600, 101, 101), volume: 1 },
      { ...bar(DAY0 + 5400, 105, 105), volume: 50 },
    ];
    const t = setup({ candles: day, pxPerPrice: 20 });
    t.drawing.blocks = day;
    const poc = (patch: Partial<TpoSettings>) => {
      t.drawing.settings = { ...DEFAULT_TPO_SETTINGS, rowTicks: 1, ...patch };
      return t.paint().labels.map((l) => l.text);
    };
    expect(poc({})[0]).toBe('POC 101.50');
    expect(poc({ valueAreaFromVolume: true })[0]).toBe('POC 105.50');
    expect(poc({ valueAreaPct: 75 })).toEqual(['POC 101.50', 'VAH 102.00', 'VAL 100.00']);
    expect(poc({ valueAreaPct: 100, valueAreaMethod: 'one' })[1]).toBe('VAH 106.00');
    expect(poc({ valueAreaPct: 100 })[1]).toBe('VAH 106.00');
  });
});

describe('TpoPrimitive with the Volume and Style tabs\' settings', () => {
  const make = (patch: Partial<TpoSettings> = {}, options: Parameters<typeof setup>[0] = {}) => {
    const t = setup(options);
    if (options.candles) t.drawing.blocks = options.candles;
    t.drawing.settings = { ...DEFAULT_TPO_SETTINGS, ...patch };
    return t;
  };
  /** Three days that climb all day, so that no row holds more than a few blocks and there is room beside each profile. */
  const TREND = [0, 1, 2].flatMap((day) =>
    Array.from({ length: 48 }, (_, i) => ({ ...bar(DAY0 + day * 86_400 + i * 1800, 100 + day * 100 + i * 4, 104 + day * 100 + i * 4), volume: 1 + (i % 20) })),
  );
  const beside = (patch: Partial<TpoSettings> = {}, from = 0) => make(patch, { candles: TREND, from });
  const BAR_FILLS = ['rgba(255,255,255,0.8)', 'rgba(153,153,153,0.5)'];
  const barsOf = (out: ReturnType<ReturnType<typeof setup>['paint']>) => out.rects.filter((r) => BAR_FILLS.includes(r.fill));
  /** The newest session's POC as its profile's own label writes it on a chart showing that day. */
  const newestPoc = Number(setup({ from: 96 }).paint().labels[0].text.split(' ')[1]);

  it('draws volume bars beside the profiles only when the volume profile is on', () => {
    expect(barsOf(beside().paint())).toEqual([]);
    const off = beside().paint().rects;
    const on = beside({ volumeProfile: true }).paint();
    expect(barsOf(on).length).toBeGreaterThan(0);
    // The cells are as before.
    expect(on.rects.filter((r) => !BAR_FILLS.includes(r.fill))).toEqual(off);
    // Right of each profile's cells, short of the next session.
    const day = (r: { x: number }) => r.x < 48 * 12 - 6;
    const cellsEnd = Math.max(...off.filter(day).map((r) => r.x + r.w));
    for (const r of barsOf(on).filter(day)) {
      expect(r.x).toBeGreaterThanOrEqual(cellsEnd + 4);
      expect(r.x + r.w).toBeLessThanOrEqual(48 * 12 - 6 - 8);
    }
  });

  it('gives the newest profile the room up to the pane\'s right edge', () => {
    // From bar 60 day three starts at 426 px and no session follows it.
    const out = barsOf(beside({ volumeProfile: true }, 60).paint()).filter((r) => r.x > 36 * 12 - 6);
    expect(Math.max(...out.map((r) => r.w))).toBe(60);
  });

  it('draws no bar for a row under the threshold', () => {
    const count = (volumeThreshold: number) => barsOf(beside({ volumeProfile: true, volumeThreshold }).paint()).length;
    expect(count(30)).toBeGreaterThan(0);
    expect(count(30)).toBeLessThan(count(0));
    expect(count(1e9)).toBe(0);
  });

  it('labels the newest POC on the price scale, in the POC colour, unless switched off', () => {
    const t = make();
    const views = t.prim.priceAxisViews();
    expect(views).toHaveLength(1);
    const price = newestPoc;
    expect(price).toBeGreaterThanOrEqual(300);
    expect(views[0].text()).toBe(price.toFixed(2));
    expect(views[0].coordinate()).toBeCloseTo(t.y(price), 6);
    expect([views[0].textColor(), views[0].backColor()]).toEqual(['#000000', '#ffffff']);
    t.drawing.settings = { ...DEFAULT_TPO_SETTINGS, pocColor: '#ff00ff', pocOn: false };
    expect(t.prim.priceAxisViews()[0].backColor()).toBe('#ff00ff');
    t.drawing.settings = { ...DEFAULT_TPO_SETTINGS, pocAxisLabel: false };
    expect(t.prim.priceAxisViews()).toEqual([]);
  });

  it('labels the newest POC even while its profile is out of view, and nothing before there is one', () => {
    // Only day one is in view.
    const t = make({}, { from: -40, spacing: 24 });
    expect(Number(t.prim.priceAxisViews()[0].text())).toBeGreaterThanOrEqual(300);
    t.drawing.blocks = [];
    expect(t.prim.priceAxisViews()).toEqual([]);
    t.drawing.blocks = BARS;
    t.prim.detached();
    expect(t.prim.priceAxisViews()).toEqual([]);
  });

  it('writes the POC\'s name at the right edge only with both labels on', () => {
    const name = (patch: Partial<TpoSettings>) => make(patch).paint().labels.filter((l) => l.text === 'POC');
    expect(name({})).toEqual([]);
    expect(name({ pocNameLabel: true, pocAxisLabel: false })).toEqual([]);
    const t = make({ pocNameLabel: true, pocColor: '#ff00ff' });
    const out = t.paint();
    const [label, ...more] = out.labels.filter((l) => l.text === 'POC');
    expect(more).toEqual([]);
    expect(label).toMatchObject({ x: 994, fill: '#ff00ff' });
    expect(label.y).toBeCloseTo(t.y(newestPoc), 6);
    expect(out.halos).toContainEqual({ text: 'POC', stroke: '#000000' });
  });

  it('draws a dotted line across the pane at the newest POC only with the price line on', () => {
    const across = (out: ReturnType<ReturnType<typeof setup>['paint']>) => out.strokes.filter((s) => s.from === 0 && s.to === 1000);
    expect(across(make().paint())).toEqual([]);
    // It does not need the axis label.
    const t = make({ pocPriceLine: true, pocAxisLabel: false });
    const lines = across(t.paint());
    expect(lines).toEqual([{ from: 0, to: 1000, y: Math.round(t.y(newestPoc)) + 0.5, color: '#ffffff', dash: [1.5, 3] }]);
    expect(t.paint().labels.filter((l) => l.text === 'POC')).toEqual([]);
  });
});
