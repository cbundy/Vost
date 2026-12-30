import { describe, expect, it } from 'vitest';
import type { OptionInstrument, OptionsSnapshot } from '../../../../shared/options.ts';
import { EXPIRY_ALL, EXPIRY_NEAREST } from '../../lib/optionsStudies';
import { counted, gexCurve, netGex } from './gexCurve';
import { exposureCells, exposureColumns, exposureKernel, exposureOptions, exposureRows, exposureTerms, type ExposureView } from './spotExposures';

const DAY = 86_400_000;
const ASOF = 1_000_000_000;

const option = (type: 'call' | 'put', strike: number, days: number, openInterest: number, markIv: number | null = 0.6) =>
  ({ type, strike, expiry: ASOF + days * DAY, markIv, forward: 101, openInterest, contractSize: 1 }) as unknown as OptionInstrument;

/** Two expiries of calls and puts, one option without an IV and one without open interest. */
const chain = () =>
  ({
    asOf: ASOF,
    spot: 100,
    instruments: [option('call', 110, 2, 500), option('put', 90, 2, 800), option('call', 105, 30, 300), option('put', 95, 30, 200), option('call', 100, 30, 100, null), option('put', 100, 2, 0)],
  }) as unknown as OptionsSnapshot;

/** Whether two figures agree to a relative 1e-9, and are zero together. */
function same(actual: number, expected: number): void {
  if (expected === 0) expect(actual).toBe(0);
  else expect(Math.abs(actual / expected - 1)).toBeLessThan(1e-9);
}

/** Bars 1000 s apart, the last just before the snapshot; 10 px a bar, price p at y = 200 - p. */
function view(over: Partial<ExposureView> = {}, bars = 40): ExposureView {
  const last = ASOF / 1000 - 500;
  const times = Array.from({ length: bars }, (_, i) => last - (bars - 1 - i) * 1000);
  return {
    snapshot: chain(),
    expiry: EXPIRY_ALL,
    times,
    closes: times.map((_, i) => 80 + (i % 40)),
    width: 400,
    height: 120,
    timeToX: (t) => 5 + ((t - times[0]) / 1000) * 10,
    priceToY: (price) => 200 - price,
    yToPrice: (y) => 200 - y,
    ...over,
  };
}

describe('the exposure kernel', () => {
  it('equals netGex at every price and moment, zero where it is zero', () => {
    const snapshot = chain();
    const options = counted(snapshot, EXPIRY_ALL);
    const terms = exposureTerms(options);
    for (const moment of [ASOF - 90 * DAY, ASOF - DAY, ASOF, ASOF + 2 * DAY, ASOF + 40 * DAY]) {
      const kernel = exposureKernel(terms, snapshot.spot, moment);
      for (const price of [-5, 0, 0.001, 20, 70, 90, 99.5, 100, 110, 180, 1e6]) same(kernel(price), netGex(options, snapshot.spot, price, moment));
    }
    expect(exposureKernel(terms, snapshot.spot, ASOF + 40 * DAY)(100)).toBe(0);
  });

  it('sums a strike’s call and put as one term, to netGex’s figure', () => {
    const pairs = [option('call', 100, 2, 500), option('put', 100, 2, 200), option('call', 100, 30, 50), option('put', 110, 2, 70)];
    expect(exposureTerms(pairs).map((t) => [t.strike, t.held])).toEqual([[100, 300], [100, 50], [110, -70]]);
    const kernel = exposureKernel(exposureTerms(pairs), 100, ASOF);
    for (const price of [80, 100, 120]) same(kernel(price), netGex(pairs, 100, price, ASOF));
    // Equal open interest of the two is no exposure at all.
    expect(exposureKernel(exposureTerms([option('call', 100, 2, 9), option('put', 100, 2, 9)]), 100, ASOF)(100)).toBe(0);
  });

  it('counts no option without open interest or IV', () => {
    expect(exposureOptions(chain(), EXPIRY_ALL).map((o) => o.strike)).toEqual([110, 90, 105, 95]);
    expect(exposureOptions(chain(), EXPIRY_NEAREST).map((o) => o.strike)).toEqual([110, 90]);
  });
});

describe('the board', () => {
  it('has the GEX Curve’s figure in its last column, for all expiries and the nearest', () => {
    for (const expiry of [EXPIRY_ALL, EXPIRY_NEAREST]) {
      const shown = view({ expiry });
      const { snapshot } = shown;
      const { cells } = exposureCells(shown);
      const last = cells.filter((c) => c.moment === snapshot.asOf && c.x === 390);
      expect(last.length).toBeGreaterThan(20);
      for (const c of last) same(c.value, netGex(counted(snapshot, expiry), snapshot.spot, c.price, snapshot.asOf));
      // And at the curve's own prices, read from the kernel.
      const kernel = exposureKernel(exposureTerms(exposureOptions(snapshot, expiry)), snapshot.spot, snapshot.asOf);
      for (const point of gexCurve(snapshot, expiry).points.filter((_, i) => i % 40 === 0)) same(kernel(point.price), point.gex);
    }
  });

  it('replays the time to expiry: an older bar’s column is that of its moment, the next bar’s time', () => {
    const shown = view();
    const { snapshot, times } = shown;
    const { cells } = exposureCells(shown);
    const old = cells.filter((c) => c.x === 0);
    expect(old[0].moment).toBe(times[1] * 1000);
    for (const c of old) same(c.value, netGex(counted(snapshot, EXPIRY_ALL), snapshot.spot, c.price, times[1] * 1000));
    const now = cells.find((c) => c.x === 390 && c.price === old[0].price)!;
    expect(Math.abs(now.value / old[0].value - 1)).toBeGreaterThan(1e-3);
    // A bar whose next bar lies past the snapshot is at the snapshot's time.
    const stale = exposureCells(view({ snapshot: { ...chain(), asOf: times[1] * 1000 - 1 } }));
    expect(Math.max(...stale.cells.map((c) => c.moment))).toBe(times[1] * 1000 - 1);
  });

  it('tiles whole pixels without seams, columns halfway between bar centres', () => {
    const { cells } = exposureCells(view());
    const xs = [...new Set(cells.map((c) => c.x))];
    expect(xs).toEqual(Array.from({ length: 40 }, (_, i) => i * 10));
    expect(cells.every((c) => c.width === 10)).toBe(true);
    const column = cells.filter((c) => c.x === 0).sort((a, b) => a.y - b.y);
    column.slice(1).forEach((c, i) => expect(c.y).toBe(column[i].y + column[i].height));
  });

  it('colours both signs on one scale: the largest |value| of either is 1', () => {
    const { cells } = exposureCells(view());
    expect(new Set(cells.map((c) => c.sign))).toEqual(new Set(['positive', 'negative']));
    const largest = Math.max(...cells.map((c) => Math.abs(c.value)));
    for (const c of cells) expect(c.strength).toBeCloseTo(Math.abs(c.value) / largest, 12);
    expect(cells.filter((c) => c.strength === 1)).toHaveLength(1);
  });

  it('outlines in each column the row that holds the bar’s close', () => {
    const shown = view();
    const { spots } = exposureCells(shown);
    expect(spots).toHaveLength(40);
    spots.forEach((spot, i) => {
      const y = shown.priceToY(shown.closes[i])!;
      expect(spot.x).toBe(i * 10);
      expect(y).toBeGreaterThanOrEqual(spot.y);
      expect(y).toBeLessThanOrEqual(spot.y + spot.height);
    });
    // A close off the pane has none.
    expect(exposureCells(view({ closes: Array(40).fill(1000) })).spots).toEqual([]);
  });

  it('draws nothing with nothing counted, or before the chart has coordinates', () => {
    const empty = { ...chain(), instruments: [] } as unknown as OptionsSnapshot;
    for (const over of [{ snapshot: empty }, { yToPrice: () => null }, { timeToX: () => null }]) expect(exposureCells(view(over))).toEqual({ cells: [], spots: [], computed: 0 });
  });
});

describe('rows', () => {
  it('are whole multiples of a nice step, about 60 over the range', () => {
    for (const [low, high] of [[50_000, 80_000], [91_234, 97_001], [0.12, 0.19], [2900, 3100], [100, 220]]) {
      const { step, prices } = exposureRows(low, high);
      const mantissa = step / 10 ** Math.floor(Math.log10(step) + 1e-9);
      expect([1, 2, 2.5, 5].some((m) => Math.abs(mantissa - m) < 1e-9)).toBe(true);
      for (const price of prices) expect(Math.abs(price / step - Math.round(price / step))).toBeLessThan(1e-6);
      expect(prices.length).toBeGreaterThan(40);
      expect(prices.length).toBeLessThan(90);
      expect(prices[0]).toBeLessThanOrEqual(low + step / 2);
      expect(prices.at(-1)).toBeGreaterThanOrEqual(high - step / 2);
    }
    // A small pan keeps the same prices.
    const [a, b] = [exposureRows(100, 220), exposureRows(101.3, 221.3)];
    expect(b.prices.filter((p) => a.prices.includes(p)).length).toBeGreaterThan(b.prices.length - 2);
  });

  it('are none for an empty range', () => {
    expect([exposureRows(5, 5).prices, exposureRows(Number.NaN, 1).prices]).toEqual([[], []]);
  });
});

describe('columns', () => {
  const times = Array.from({ length: 5000 }, (_, i) => i);
  /** 1000 bars across 800 px, with bar `from` at the left edge. */
  const at = (from: number) => exposureColumns(times, 800, (t) => (t - from) * 0.8 + 0.4);

  it('are at most 150 blocks of bars aligned to multiples of their size, which a pan keeps', () => {
    const columns = at(2000);
    expect(columns.length).toBeLessThanOrEqual(150);
    // ceil(1000 / 150) = 7.
    expect(columns.every((c) => (c.bar + 1) % 7 === 0)).toBe(true);
    expect(columns[0].x).toBeLessThanOrEqual(0);
    expect(columns.at(-1)!.x + columns.at(-1)!.width).toBeGreaterThanOrEqual(800);
    columns.slice(1).forEach((c, i) => expect(c.x).toBe(columns[i].x + columns[i].width));
    const panned = at(2007).map((c) => c.bar);
    expect(panned.slice(0, -1)).toEqual(columns.slice(1).map((c) => c.bar));
    for (const from of [2001, 2003, 2500.5]) expect(at(from).every((c) => (c.bar + 1) % 7 === 0)).toBe(true);
  });

  it('take the last bar of a block at the data’s end, and are none off the data', () => {
    expect(at(4500).at(-1)!.bar).toBe(4999);
    expect([at(6000), at(-2000)]).toEqual([[], []]);
  });

  it('find the bars in view without asking about each', () => {
    let asked = 0;
    exposureColumns(times, 800, (t) => (asked++, (t - 4900) * 8 + 4));
    expect(asked).toBeLessThan(600);
  });
});

describe('the cache', () => {
  it('computes no cell for an unchanged view, one column for a pan by a bar, and only new rows for a price pan', () => {
    const shown = view({ width: 200 });
    const first = exposureCells(shown);
    const rows = first.computed / 20;
    expect(Number.isInteger(rows) && rows > 20).toBe(true);
    const again = exposureCells(shown);
    expect([again.computed, again.cells]).toEqual([0, first.cells]);
    const panned = exposureCells({ ...shown, timeToX: (t) => shown.timeToX(t)! - 10 });
    expect(panned.computed).toBe(rows);
    // Two rows of step 2 further up.
    const higher = exposureCells({ ...shown, yToPrice: (y) => 204 - y, priceToY: (price) => 204 - price });
    expect(higher.computed).toBe(2 * 20);
    // Another expiry is another board.
    expect(exposureCells({ ...shown, expiry: EXPIRY_NEAREST }).computed).toBe(first.computed);
  });

  it('is emptied once it passes its bound', () => {
    const shown = view({ width: 200, cacheLimit: 10 });
    const first = exposureCells(shown);
    expect(exposureCells(shown).computed).toBe(first.computed);
    expect(exposureCells({ ...shown, cacheLimit: first.computed }).computed).toBe(0);
  });
});
