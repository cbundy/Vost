import { describe, expect, it } from 'vitest';
import { UTC_CALENDAR } from '../../../shared/timeframes';
import type { Candle } from '../types';
import { profileSession, splitSessions, tpoCalendar, tpoLetter, type TpoSession } from './tpo';

const HALF = 1800;
/** 2023-11-14 00:00:00 UTC. */
const DAY0 = 1_699_920_000;
const bar = (time: number, low: number, high: number): Candle => ({ time, open: low, high, low, close: high, volume: 1 });
/** One UTC session of 30m bars, one per `[low, high]`. */
const session = (ranges: readonly (readonly [number, number])[]): TpoSession => splitSessions(ranges.map(([l, h], i) => bar(DAY0 + i * HALF, l, h)), HALF)[0];
const letters = (blocks: readonly number[]) => blocks.map(tpoLetter).join('');

describe('tpoLetter', () => {
  it('runs A-Z then a-z and wraps, a block before the open counting back from the end', () => {
    expect([0, 25, 26, 51, 52, 79, -1].map(tpoLetter).join(' ')).toBe('A Z a z A b z');
  });
});

describe('splitSessions', () => {
  it('cuts a market that trades around the clock at each UTC midnight', () => {
    const out = splitSessions([bar(DAY0 + 47 * HALF, 1, 2), bar(DAY0 + 48 * HALF, 3, 4), bar(DAY0 + 49 * HALF, 5, 6)], HALF, UTC_CALENDAR);
    expect(out.map((s) => [s.time, s.blocks.map((b) => tpoLetter(b.index)).join('')])).toEqual([
      [DAY0 + 47 * HALF, 'v'],
      [DAY0 + 48 * HALF, 'AB'],
    ]);
  });

  it('counts an exchange market from the open of its local day, across a daylight saving change', () => {
    const zone = 'America/New_York';
    // 9:30 in New York is 14:30 UTC on Friday 8 March 2024, and 13:30 UTC on Monday 11 March.
    const friday = Date.UTC(2024, 2, 8, 14, 30) / 1000;
    const monday = Date.UTC(2024, 2, 11, 13, 30) / 1000;
    for (const sessionStart of [friday, monday]) {
      const calendar = tpoCalendar({ timeZone: zone, sessionStart });
      expect(calendar).toEqual({ kind: 'session', timeZone: zone, openSeconds: 9.5 * 3600 });
      const out = splitSessions([bar(friday, 1, 2), bar(friday + 12 * HALF, 1, 2), bar(monday, 1, 2), bar(monday + HALF, 1, 2)], HALF, calendar);
      expect(out.map((s) => s.blocks.map((b) => tpoLetter(b.index)).join(''))).toEqual(['AM', 'AB']);
    }
  });

  it('keeps a local day together where it spans a UTC midnight', () => {
    // Tokyo opens 9:00, which is 00:00 UTC; Auckland's 10:00 open is 21:00 UTC the day before.
    const open = Date.UTC(2024, 0, 8, 21) / 1000;
    const calendar = tpoCalendar({ timeZone: 'Pacific/Auckland', sessionStart: open });
    const out = splitSessions([bar(open, 1, 2), bar(open + 3 * 3600, 1, 2)], HALF, calendar);
    expect(out).toHaveLength(1);
    expect(out[0].blocks.map((b) => b.index)).toEqual([0, 6]);
  });

  it('reads a market without sessions, or without market information, as UTC days', () => {
    expect(tpoCalendar(null)).toBe(UTC_CALENDAR);
    expect(tpoCalendar({ timeZone: 'Europe/Berlin', sessionStart: null })).toBe(UTC_CALENDAR);
  });

  it('makes one block of the finer candles inside it, over their whole range', () => {
    const out = splitSessions([bar(DAY0, 10, 11), bar(DAY0 + 900, 13, 14), bar(DAY0 + HALF, 9, 10)], HALF);
    expect(out[0].blocks).toEqual([
      { index: 0, low: 10, high: 14 },
      { index: 1, low: 9, high: 10 },
    ]);
  });

  it('gives a daily bar, as a block, a session of one letter', () => {
    const out = splitSessions([bar(DAY0, 1, 2), bar(DAY0 + 86_400, 1, 2)], 86_400);
    expect(out.map((s) => s.blocks.map((b) => b.index))).toEqual([[0], [0]]);
  });
});

describe('profileSession', () => {
  it('lists the letters of each row, a price on a row edge belonging to the row above', () => {
    const out = profileSession(session([[100, 119], [110, 120], [130, 135]]), 10, 70)!;
    expect(out.rows.map((r) => [r.price, letters(r.blocks)])).toEqual([
      [100, 'A'],
      [110, 'AB'],
      [120, 'B'],
      [130, 'C'],
    ]);
    expect(out.singlePrints).toEqual([0, 2, 3]);
  });

  it('keeps a price no block traded as an empty row', () => {
    const out = profileSession(session([[0, 0.5], [3, 3.5]]), 1, 70)!;
    expect(out.rows.map((r) => r.blocks.length)).toEqual([1, 0, 0, 1]);
    expect(out.singlePrints).toEqual([0, 3]);
  });

  it('does not lose a row to float error at a tenth', () => {
    const out = profileSession(session([[0.3, 0.3]]), 0.1, 70)!;
    expect(out.rows.map((r) => r.price)).toEqual([0.3]);
  });

  it('takes the point of control nearest the mid price, then the lower', () => {
    // Rows 1 and 4 hold two letters each; the range is 0 to 5.5, so row 4 is the nearer to its middle.
    const near = profileSession(session([[0, 0.5], [1, 1.5], [1, 1.5], [3, 3.5], [3, 3.5], [5, 5.5]]), 1, 70)!;
    expect(near.rows[near.poc].price).toBe(3);
    // Rows 1 and 3 are equally far from the middle of 0.5 to 4.5.
    const tied = profileSession(session([[0.5, 0.5], [1, 1], [1, 1], [3, 3], [3, 3], [4.5, 4.5]]), 1, 70)!;
    expect(tied.rows[tied.poc].price).toBe(1);
  });

  /** A session whose row `i` holds `counts[i]` letters. */
  const shaped = (counts: readonly number[]) => session(counts.flatMap((n, price) => Array.from({ length: n }, () => [price, price] as const)));

  it('widens the value area two rows at a time, towards the pair with more letters, to 70%', () => {
    // 20 letters, 14 wanted. From the 6 at row 3: above 4+1, below 3+2 (the lower on a tie) makes 11; then above
    // (4+1) beats below (1) and makes 16. One row at a time would have stopped at 1..4.
    const out = profileSession(shaped([1, 2, 3, 6, 4, 1, 3]), 1, 70)!;
    expect([out.poc, out.vaLow, out.vaHigh]).toEqual([3, 1, 5]);
  });

  it('looks past the neighbouring row to the pair beyond it', () => {
    // 16 letters, 11.2 wanted. Above the 6 lie 1+5, below 3+1: the pair above wins though its near row is the smaller.
    const out = profileSession(shaped([1, 3, 6, 1, 5]), 1, 70)!;
    expect([out.poc, out.vaLow, out.vaHigh]).toEqual([2, 2, 4]);
  });

  it('takes the single row left at an edge, and the whole session at 100%', () => {
    const out = profileSession(shaped([2, 5, 1]), 1, 100)!;
    expect([out.poc, out.vaLow, out.vaHigh]).toEqual([1, 0, 2]);
  });

  it('reads the initial balance off the first two blocks', () => {
    expect(profileSession(session([[100, 110], [95, 105], [80, 130]]), 5, 70)!.initialBalance).toEqual({ low: 95, high: 110 });
  });

  it('is null for a session without blocks or a row size', () => {
    expect(profileSession({ time: 0, blocks: [] }, 1, 70)).toBeNull();
    expect(profileSession(session([[1, 2]]), 0, 70)).toBeNull();
  });
});
