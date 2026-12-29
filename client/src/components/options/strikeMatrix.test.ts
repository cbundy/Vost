import { describe, expect, it } from 'vitest';
import type { OptionInstrument, OptionsSnapshot } from '../../../../shared/options.ts';
import { EXPIRY_ALL, GREEK } from '../../lib/optionsStudies';
import { summarize } from '../../../../server/options/summary.ts';
import { greekRows } from './greekExposure';
import { COLUMN_WIDTH, matrixCells, strikeMatrix, type StrikeMatrix } from './strikeMatrix';

const DAY = 86_400_000;
const AS_OF = 10 * DAY;

/** At a spot of 100 and one contract of size 1, gamma x OI x size x spot^2 x 0.01 is gamma x OI x 100. */
const option = (type: 'call' | 'put', strike: number, days: number, gamma: number, openInterest = 1, markIv: number | null = 0.5) =>
  ({ type, strike, expiry: AS_OF + days * DAY, gamma, openInterest, contractSize: 1, markIv, forward: 100 }) as OptionInstrument;

const snapshotOf = (instruments: OptionInstrument[]) => ({ asOf: AS_OF, spot: 100, instruments }) as OptionsSnapshot;

const at = (days: number) => AS_OF + days * DAY;

/** Two strikes and three expiries, one expired option and one without a mark IV, listed out of order. */
const chain = snapshotOf([
  option('call', 110, 30, 7, 2),
  option('call', 90, 2, 5, 3),
  option('put', 90, 2, 1, 2),
  option('put', 110, 9, 4, 5),
  option('call', 110, 2, 6),
  option('put', 90, 30, 3),
  option('call', 90, -1, 100, 100),
  option('call', 110, 9, 100, 100, null),
]);

const plain = (matrix: StrikeMatrix) => matrix.rows.map((r) => [r.strike, [...r.cells].sort(([a], [b]) => a - b)]);

describe('strikeMatrix', () => {
  it('sums gamma exposure per strike and expiry, calls plus and puts minus, leaving out expired and IV-less options', () => {
    const matrix = strikeMatrix(chain, 4);
    expect(matrix.expiries).toEqual([at(2), at(9), at(30)]);
    expect(plain(matrix)).toEqual([
      // 5 x 3 x 100 - 1 x 2 x 100 = 1300.
      [90, [[at(2), 1300], [at(30), -300]]],
      [110, [[at(2), 600], [at(9), -2000], [at(30), 1400]]],
    ]);
  });

  it('takes the nearest expiries first, as many as asked', () => {
    expect(strikeMatrix(chain, 1).expiries).toEqual([at(2)]);
    expect(plain(strikeMatrix(chain, 1))).toEqual([
      [90, [[at(2), 1300]]],
      [110, [[at(2), 600]]],
    ]);
    expect(strikeMatrix(chain, 2).expiries).toEqual([at(2), at(9)]);
  });

  it('keeps no cell of zero and no strike without one', () => {
    const cancel = snapshotOf([option('call', 100, 2, 2), option('put', 100, 2, 2), option('call', 120, 2, 0)]);
    expect(strikeMatrix(cancel, 4).rows).toEqual([]);
  });

  const sums = (snapshot: OptionsSnapshot) => strikeMatrix(snapshot, Infinity).rows.map((r) => [r.strike, [...r.cells.values()].reduce((a, b) => a + b, 0)]);

  it('sums over every expiry to Greek Exposure’s gamma on all expiries', () => {
    const rows = greekRows(chain, EXPIRY_ALL, GREEK.gamma);
    expect(sums(chain).map(([strike]) => strike)).toEqual(rows.map((r) => r.strike));
    sums(chain).forEach(([, net], i) => expect(net).toBeCloseTo(rows[i].net, 8));
  });

  it('sums to GEX Profile’s all-expiries row on a chain where every option has a mark IV', () => {
    const instruments = chain.instruments.filter((o) => o.markIv !== null && o.expiry > AS_OF).map((o) => ({ ...o, delta: 0.5, volume24h: 0 }));
    const { gexByStrike } = summarize(instruments, 100, AS_OF);
    const full = snapshotOf(instruments);
    expect(sums(full).map(([strike]) => strike)).toEqual(gexByStrike.map((r) => r.strike));
    sums(full).forEach(([, net], i) => expect(net).toBeCloseTo(gexByStrike[i].net, 8));
  });
});

/** A board of the given figures, one row per strike with one figure per column. */
function figures(rows: Array<[strike: number, values: number[]]>): StrikeMatrix {
  const expiries = Array.from({ length: Math.max(...rows.map(([, v]) => v.length)) }, (_, i) => at(i + 1));
  return { expiries, rows: rows.map(([strike, values]) => ({ strike, cells: new Map(values.flatMap((v, i) => (v === 0 ? [] : [[expiries[i], v] as const]))) })) };
}

/** A price is this far up a pane of 500, at `scale` pixels per unit of price. */
const priceToY = (scale = 1) => (price: number) => 500 - price * scale;

describe('matrixCells', () => {
  it('shades cells of equal size alike whatever their sign, the largest in full, and paints no zero', () => {
    const { cells, top } = matrixCells(figures([[100, [50, -50, -200, 0]]]), 800, 500, priceToY());
    expect(cells.map((c) => [c.row, c.alpha])).toEqual([['positive', 0.25], ['negative', 0.25], ['negative', 1]]);
    expect(top).toBe(cells[2]);
  });

  it('lines the columns up against the right edge, nearest first, each under its name', () => {
    const { left, headers, cells } = matrixCells(figures([[100, [1, 2, 3]]]), 800, 500, priceToY());
    expect(left).toBe(800 - 3 * COLUMN_WIDTH);
    expect(headers.map((h) => [h.expiry, h.x])).toEqual([[at(1), 690], [at(2), 734], [at(3), 778]]);
    expect(cells.map((c) => [c.x, c.width])).toEqual([[669, 43], [713, 43], [757, 43]]);
    expect(cells.at(-1)!.x + cells.at(-1)!.width).toBe(800);
  });

  it('drops the far columns of a narrow pane, so the board takes no more than half of it', () => {
    const matrix = figures([[100, [1, 2, 3, 400]]]);
    const narrow = matrixCells(matrix, 200, 500, priceToY());
    expect(narrow.headers.map((h) => h.expiry)).toEqual([at(1), at(2)]);
    expect(narrow.left).toBeGreaterThanOrEqual(100);
    // A figure in a dropped column takes no part in the scale.
    expect(narrow.top!.value).toBe(2);
    expect(matrixCells(matrix, 80, 500, priceToY())).toMatchObject({ headers: [], cells: [], top: null });
  });

  it('starts below the legend’s price line on a pane so narrow that the board reaches under it', () => {
    const matrix = figures([[100, [1, 1, 1]], [420, [1, 1, 1]]]);
    const wide = matrixCells(matrix, 800, 500, priceToY());
    expect([wide.headers[0].y, wide.cells.length]).toEqual([56, 6]);
    // The strike at 420 stands 80 down the pane: under the names of a narrow one.
    const narrow = matrixCells(matrix, 316, 500, priceToY());
    expect([narrow.headers[0].y, narrow.cells.length]).toEqual([84, 3]);
  });

  const ladder = figures([[100, [1]], [110, [1]], [130, [1]]]);

  it('gives every row one height from the closest gap, within its limits, so that none overlap', () => {
    // The closest two strikes are 10 apart: 0.7 of the gap on screen, at least a pixel but never past the gap, at most 14.
    for (const [scale, height] of [[0.05, 0.5], [0.12, 1], [0.5, 3.5], [1, 7], [3, 14]]) {
      const { cells } = matrixCells(ladder, 800, 500, priceToY(scale));
      expect(cells).toHaveLength(3);
      for (const cell of cells) expect(cell.height).toBeCloseTo(height, 8);
      // Ascending by strike, so upwards on screen: each row ends above where the one below it starts.
      for (let i = 1; i < cells.length; i++) expect(cells[i].y + cells[i].height).toBeLessThanOrEqual(cells[i - 1].y + 1e-9);
    }
  });

  it('drops the rows off the pane and under the expiry names, which then take no part in the scale', () => {
    const matrix = figures([[-20, [900]], [100, [1]], [450, [800]]]);
    const { cells, top } = matrixCells(matrix, 800, 500, priceToY());
    expect(cells.map((c) => c.value)).toEqual([1]);
    expect(top!.value).toBe(1);
  });

  it('leaves out a strike the chart cannot place', () => {
    expect(matrixCells(ladder, 800, 500, () => null).cells).toEqual([]);
  });
});
