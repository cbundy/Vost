import { describe, expect, it } from 'vitest';
import type { OptionInstrument, OptionsSnapshot, OptionsSummary } from '../../../../shared/options.ts';
import { maxPain } from '../../../../shared/optionsMath.ts';
import { DASHBOARD_POSITION, EXPIRY_ALL } from '../../lib/optionsStudies';
import { gexCurve } from './gexCurve';
import { dashboardLayout, dashboardTiles, headerFigures } from './optionsDashboard';

const NOW = Date.UTC(2026, 11, 27, 9);
const EXPIRY = Date.UTC(2026, 11, 28, 8);

const summary: OptionsSummary = {
  expectedMove: { expiry: EXPIRY, strike: 50_000, move: 908, percent: 1.8 },
  expectedMoves: [],
  gexByStrike: [],
  gexNearest: [],
  totalGex: 23_700_000,
  regime: 'long-gamma',
  putCallRatio: 0.85,
  riskReversal25: { expiry: EXPIRY, value: 0.044 },
  topNode: { strike: 52_000, gex: 54_400_000 },
  aboveSpot: 54_400_000,
  belowSpot: -30_700_000,
};

const option = (type: 'call' | 'put', strike: number, openInterest: number, expiry = NOW + 30 * 86_400_000): OptionInstrument =>
  ({ type, strike, expiry, openInterest, markIv: 0.5, forward: 50_000, contractSize: 1 }) as OptionInstrument;

// An expired call whose interest would move max pain, were it counted.
const instruments = [option('call', 55_000, 100), option('put', 45_000, 300), option('call', 40_000, 1e6, NOW - 1)];
const snapshot: OptionsSnapshot = { asOf: NOW, spot: 50_000, instruments, summary } as unknown as OptionsSnapshot;

const texts = (tiles: ReadonlyArray<{ label: string; value: string; note: string }>) => tiles.map((t) => [t.label, t.value, t.note]);

describe('headerFigures', () => {
  it('gives the panel’s texts', () => {
    const figures = headerFigures(summary, NOW);
    expect(figures[0]).toMatchObject({ heading: 'Expected move to Mon 28 Dec, 08:00 UTC · 23h', move: '±908', percent: '±1.8%' });
    expect(texts(figures)).toEqual([
      ['Expected move', '±908 ±1.8%', 'Dec 28 · 23h'],
      ['Dealer regime', 'Long gamma', 'calmer moves'],
      ['P/C ratio', '0.85', 'more calls'],
      ['25Δ RR', '+4.4', 'calls richer'],
      ['Top node', '52,000 ★', '+$54.4M'],
      ['Above / below spot', '+$54.4M / -$30.7M', 'more above spot'],
    ]);
    expect(figures.slice(1).map((f) => 'scope' in f && f.scope)).toEqual(['all expiries', 'all expiries', 'Dec 28', 'all expiries', 'all expiries']);
  });
});

describe('dashboardTiles', () => {
  it('shows the six header figures, then total GEX, the gamma flip and max pain of the unexpired options', () => {
    const tiles = dashboardTiles(snapshot, NOW);
    expect(tiles).toHaveLength(9);
    expect(texts(tiles.slice(0, 6))).toEqual(texts(headerFigures(summary, NOW)));
    const flip = gexCurve(snapshot, EXPIRY_ALL).flip;
    const pain = maxPain(instruments.filter((o) => o.expiry > NOW), 'all');
    expect(flip).not.toBeNull();
    expect(pain).not.toBe(maxPain(instruments, 'all'));
    expect(texts(tiles.slice(6))).toEqual([
      ['Total GEX', '+$23.7M', 'calmer moves'],
      ['Gamma flip', Math.round(flip!).toLocaleString('en-US'), 'all expiries'],
      ['Max pain', pain!.toLocaleString('en-US'), 'all expiries'],
    ]);
  });

  it('reads a dash for every figure there is not', () => {
    const empty = {
      asOf: NOW,
      spot: 50_000,
      instruments: [],
      summary: { ...summary, expectedMove: null, totalGex: -1, regime: 'short-gamma', putCallRatio: null, riskReversal25: null, topNode: null, aboveSpot: NaN, belowSpot: Infinity },
    } as unknown as OptionsSnapshot;
    const tiles = dashboardTiles(empty, NOW);
    expect(tiles.map((t) => t.value)).toEqual(['-', 'Short gamma', '-', '-', '-', '- / -', '-$1', '-', '-']);
    expect([tiles[0].note, tiles[4].note, tiles[6].note, tiles[7].note]).toEqual(['-', '-', 'bigger moves', 'none near spot']);
    expect(JSON.stringify(tiles)).not.toMatch(/NaN|Infinity|undefined/);
    expect(headerFigures(empty.summary, NOW)[0]).toMatchObject({ heading: 'Expected move', move: '-', percent: null });
  });

  it('works a snapshot out once', () => {
    expect(dashboardTiles(snapshot, NOW + 3_600_000)).toBe(dashboardTiles(snapshot, NOW));
    const next = { ...snapshot };
    expect(dashboardTiles(next, NOW)).not.toBe(dashboardTiles(snapshot, NOW));
  });
});

describe('dashboardLayout', () => {
  const tiles = dashboardTiles(snapshot, NOW);
  /** Six pixels a character at 10px. */
  const measure = (text: string, font: string) => text.length * 0.6 * Number(/(\d+)px/.exec(font)![1]);
  const pane = { width: 1000, height: 600 };
  const lay = (width: number, position: number = DASHBOARD_POSITION.bottomLeft, logo = false) => dashboardLayout(tiles, { ...pane, width }, position, 'ui', measure, logo);
  const size = (l: ReturnType<typeof lay>) => Number(/(\d+)px/.exec(l.texts[0].font)![1]);

  it('puts the table in each corner, 4px in, and below the button bar at the top right', () => {
    const { width: w, height: h } = lay(1000);
    const at = (position: number) => [lay(1000, position).x, lay(1000, position).y];
    expect(at(DASHBOARD_POSITION.topLeft)).toEqual([4, 4]);
    expect(at(DASHBOARD_POSITION.topRight)).toEqual([1000 - w - 4, 48 + 4]);
    expect(at(DASHBOARD_POSITION.bottomLeft)).toEqual([4, 600 - h - 4]);
    expect(at(DASHBOARD_POSITION.bottomRight)).toEqual([1000 - w - 4, 600 - h - 4]);
  });

  it('lifts only a bottom-left table above the attribution mark', () => {
    const { height: h } = lay(1000);
    expect(lay(1000, DASHBOARD_POSITION.bottomLeft, true).y).toBe(600 - 29 - h - 4);
    for (const p of [DASHBOARD_POSITION.topLeft, DASHBOARD_POSITION.topRight, DASHBOARD_POSITION.bottomRight]) expect(lay(1000, p, true).y).toBe(lay(1000, p).y);
  });

  it('lays nine cells row by row, three texts in each, none wider than its cell', () => {
    const l = lay(1000);
    expect(l.cells).toHaveLength(9);
    expect(l.texts).toHaveLength(27);
    expect([l.cells[1].y, l.cells[3].x]).toEqual([l.cells[0].y, l.cells[0].x]);
    for (const t of l.texts) expect(measure(t.text, t.font)).toBeLessThanOrEqual(t.maxWidth);
  });

  it('shrinks the font to fit a narrow pane, to 9px at least, and then squeezes the columns', () => {
    const full = lay(1000);
    expect(size(full)).toBe(11);
    const narrow = lay(full.width);
    expect(size(narrow)).toBeLessThan(11);
    expect(narrow.x + narrow.width).toBeLessThanOrEqual(full.width - 4);
    for (const t of narrow.texts) expect(measure(t.text, t.font)).toBeLessThanOrEqual(t.maxWidth);
    for (const position of Object.values(DASHBOARD_POSITION)) {
      const tight = lay(200, position);
      expect(size(tight)).toBe(9);
      expect([tight.x, tight.x + tight.width]).toEqual([4, expect.closeTo(196, 8)]);
      for (const t of tight.texts) expect(t.x + t.maxWidth).toBeLessThanOrEqual(196);
    }
  });
});
