import { describe, expect, it } from 'vitest';
import { UTC_CALENDAR } from '../../../shared/timeframes';
import type { Candle } from '../types';
import { compositeSessions, cutProfiles, profileSession, sessionRule, splitSessions, tpoCalendar, tpoLetter, type TpoSession, type ValueArea } from './tpo';
import { DEFAULT_TPO_SETTINGS, type TpoSettings } from './tpoSettings';

const HALF = 1800;
/** 2023-11-14 00:00:00 UTC. */
const DAY0 = 1_699_920_000;
const bar = (time: number, low: number, high: number): Candle => ({ time, open: low, high, low, close: high, volume: 1 });
/** One UTC session of 30m bars, one per `[low, high]`. */
const session = (ranges: readonly (readonly [number, number])[]): TpoSession => splitSessions(ranges.map(([l, h], i) => bar(DAY0 + i * HALF, l, h)), HALF)[0];
const area = (pct: number, over: Partial<ValueArea> = {}): ValueArea => ({ pct, method: 'two', fromVolume: false, ...over });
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
      { index: 0, low: 10, high: 14, open: 10, close: 14, fills: [{ low: 10, high: 11, volume: 1 }, { low: 13, high: 14, volume: 1 }] },
      { index: 1, low: 9, high: 10, open: 9, close: 10, fills: [{ low: 9, high: 10, volume: 1 }] },
    ]);
  });

  it('gives a daily bar, as a block, a session of one letter', () => {
    const out = splitSessions([bar(DAY0, 1, 2), bar(DAY0 + 86_400, 1, 2)], 86_400);
    expect(out.map((s) => s.blocks.map((b) => b.index))).toEqual([[0], [0]]);
  });
});

describe('profileSession', () => {
  it('lists the letters of each row, a price on a row edge belonging to the row above', () => {
    const out = profileSession(session([[100, 119], [110, 120], [130, 135]]), 10, area(70))!;
    expect(out.rows.map((r) => [r.price, letters(r.blocks)])).toEqual([
      [100, 'A'],
      [110, 'AB'],
      [120, 'B'],
      [130, 'C'],
    ]);
    expect(out.singlePrints).toEqual([0, 2, 3]);
  });

  it('keeps a price no block traded as an empty row', () => {
    const out = profileSession(session([[0, 0.5], [3, 3.5]]), 1, area(70))!;
    expect(out.rows.map((r) => r.blocks.length)).toEqual([1, 0, 0, 1]);
    expect(out.singlePrints).toEqual([0, 3]);
  });

  it('does not lose a row to float error at a tenth', () => {
    const out = profileSession(session([[0.3, 0.3]]), 0.1, area(70))!;
    expect(out.rows.map((r) => r.price)).toEqual([0.3]);
  });

  it('takes the point of control nearest the mid price, then the lower', () => {
    // Rows 1 and 4 hold two letters each; the range is 0 to 5.5, so row 4 is the nearer to its middle.
    const near = profileSession(session([[0, 0.5], [1, 1.5], [1, 1.5], [3, 3.5], [3, 3.5], [5, 5.5]]), 1, area(70))!;
    expect(near.rows[near.poc].price).toBe(3);
    // Rows 1 and 3 are equally far from the middle of 0.5 to 4.5.
    const tied = profileSession(session([[0.5, 0.5], [1, 1], [1, 1], [3, 3], [3, 3], [4.5, 4.5]]), 1, area(70))!;
    expect(tied.rows[tied.poc].price).toBe(1);
  });

  /** A session whose row `i` holds `counts[i]` letters. */
  const shaped = (counts: readonly number[]) => session(counts.flatMap((n, price) => Array.from({ length: n }, () => [price, price] as const)));

  it('widens the value area two rows at a time, towards the pair with more letters, to 70%', () => {
    // 20 letters, 14 wanted. From the 6 at row 3: above 4+1, below 3+2 (the lower on a tie) makes 11; then above
    // (4+1) beats below (1) and makes 16. One row at a time would have stopped at 1..4.
    const out = profileSession(shaped([1, 2, 3, 6, 4, 1, 3]), 1, area(70))!;
    expect([out.poc, out.vaLow, out.vaHigh]).toEqual([3, 1, 5]);
  });

  it('looks past the neighbouring row to the pair beyond it', () => {
    // 16 letters, 11.2 wanted. Above the 6 lie 1+5, below 3+1: the pair above wins though its near row is the smaller.
    const out = profileSession(shaped([1, 3, 6, 1, 5]), 1, area(70))!;
    expect([out.poc, out.vaLow, out.vaHigh]).toEqual([2, 2, 4]);
  });

  it('takes the single row left at an edge, and the whole session at 100%', () => {
    const out = profileSession(shaped([2, 5, 1]), 1, area(100))!;
    expect([out.poc, out.vaLow, out.vaHigh]).toEqual([1, 0, 2]);
  });

  it('reads the initial balance off the first two blocks', () => {
    expect(profileSession(session([[100, 110], [95, 105], [80, 130]]), 5, area(70))!.initialBalance).toEqual({ low: 95, high: 110 });
  });

  it('is null for a session without blocks or a row size', () => {
    expect(profileSession({ time: 0, open: 0, end: 0, blocks: [], openPrice: 0, closePrice: 0 }, 1, area(70))).toBeNull();
    expect(profileSession(session([[1, 2]]), 0, area(70))).toBeNull();
  });
});

describe('profileSession\'s value area settings', () => {
  /** One block per candle: `n` of them in the row from price `i`, each of `volumes[i]` volume. */
  const weighted = (counts: readonly number[], volumes: readonly number[] = counts.map(() => 1)) =>
    splitSessions(
      counts.flatMap((n, price) => Array.from({ length: n }, () => ({ price, volume: volumes[price] }))).map(({ price, volume }, i) => ({ ...bar(DAY0 + i * HALF, price, price), volume })),
      HALF,
    )[0];
  const read = (s: TpoSession, pct: number, over: Partial<ValueArea> = {}) => {
    const out = profileSession(s, 1, area(pct, over))!;
    return [out.poc, out.vaLow, out.vaHigh];
  };

  it('grows one row or two at a time, to 50% and to 100%', () => {
    const counts = [1, 2, 3, 6, 4, 1, 3];
    expect(read(weighted(counts), 50)).toEqual([3, 1, 3]);
    expect(read(weighted(counts), 50, { method: 'one' })).toEqual([3, 3, 4]);
    expect(read(weighted(counts), 100)).toEqual([3, 0, 6]);
    expect(read(weighted(counts), 100, { method: 'one' })).toEqual([3, 0, 6]);
  });

  it('takes the POC and the value area from the volume where that lies away from the letters', () => {
    // Most letters in row 1, most volume in row 5.
    const s = weighted([2, 4, 2, 1, 1, 1], [1, 1, 1, 1, 10, 30]);
    expect(read(s, 50)).toEqual([1, 1, 3]);
    expect(read(s, 50, { fromVolume: true })).toEqual([5, 5, 5]);
    expect(read(s, 80, { fromVolume: true })).toEqual([5, 3, 5]);
    expect(read(s, 80, { fromVolume: true, method: 'one' })).toEqual([5, 4, 5]);
  });

  it('breaks a tie in volume towards the mid, then the lower, whatever the float error', () => {
    // Row 1 holds 0.1 three times, row 3 0.3 once.
    const s = weighted([0, 3, 0, 1, 0], [0, 0.1, 0, 0.3, 0]);
    expect(profileSession(s, 1, area(70, { fromVolume: true }))!.rows[0].price).toBe(1);
    expect(read(s, 10, { fromVolume: true })[0]).toBe(0);
  });

  it('spreads each candle over the rows it covers in proportion to overlap, a candle without range into its own', () => {
    const out = profileSession(
      splitSessions([{ ...bar(DAY0, 5, 30), volume: 100 }, { ...bar(DAY0 + 900, 12, 12), volume: 7 }, { ...bar(DAY0 + HALF, 10, 20), volume: 10 }], HALF)[0],
      10,
      area(70),
    )!;
    // Rows 0, 10, 20 and 30: the first candle covers 5 of 25 in row 0, and nothing of the row its high is on the edge of.
    expect(out.volumes).toEqual([20, 57, 40, 0]);
    expect(out.volumes.reduce((sum, v) => sum + v, 0)).toBe(117);
    expect([out.low, out.high]).toEqual([5, 30]);
  });

  it('goes by the letters where the session has no volume', () => {
    const s = weighted([1, 2, 3, 6, 4, 1, 3], [0, 0, 0, 0, 0, 0, 0]);
    expect(read(s, 70, { fromVolume: true })).toEqual(read(s, 70));
    expect(read(s, 70)).toEqual([3, 1, 5]);
  });

  it('keeps each candle of a cut and of a composite profile', () => {
    const sessions = splitSessions([0, 1, 2, 3].map((i) => ({ ...bar(DAY0 + i * HALF, i, i), volume: i + 1 })), HALF);
    const volumes = (list: TpoSession[]) => list.map((s) => s.blocks.flatMap((b) => b.fills.map((f) => f.volume)));
    const cutInTwo = cutProfiles(sessions, 2, HALF);
    expect(volumes(cutInTwo)).toEqual([[1, 2], [3, 4]]);
    expect(volumes(compositeSessions(cutInTwo, 2))).toEqual([[1, 2, 3, 4]]);
    expect(cutInTwo.map((s) => s.end)).toEqual([DAY0 + 2 * HALF, DAY0 + 4 * HALF]);
    expect([sessions[0].end, compositeSessions(cutInTwo, 2)[0].end]).toEqual([DAY0 + 4 * HALF, DAY0 + 4 * HALF]);
  });
});

const ZONE = 'America/New_York';
const utc = (month: number, day: number, hour = 0, minute = 0) => Date.UTC(2024, month - 1, day, hour, minute) / 1000;
/** A New York wall time in January 2024, five hours behind UTC. */
const ny = (day: number, hour: number, minute = 0) => utc(1, day, hour + 5, minute);
const CRYPTO = { timeZone: 'Etc/UTC', sessionStart: null, sessionEnd: null };
const STOCK = { timeZone: ZONE, sessionStart: ny(8, 9, 30), sessionEnd: ny(8, 16) };
const at = (...times: number[]) => times.map((t) => bar(t, 1, 2));
const cut = (patch: Partial<TpoSettings>, times: number[], info: typeof CRYPTO | typeof STOCK = CRYPTO, blockSeconds = HALF) =>
  splitSessions(at(...times), blockSeconds, sessionRule({ ...DEFAULT_TPO_SETTINGS, ...patch }, info, blockSeconds, 'Asia/Tokyo'));
/** Each session's first candle and letters. */
const shape = (sessions: TpoSession[]) => sessions.map((s) => [s.time, s.blocks.map((b) => tpoLetter(b.index)).join('')]);
const HOURS = { customSessions: true, tradingHour: 'custom', startMinutes: 9.5 * 60, endMinutes: 16 * 60, timeZone: 'exchange' } as const;

describe('sessionRule', () => {
  it('cuts the default sessions exactly as the market\'s calendar does', () => {
    const times = Array.from({ length: 400 }, (_, i) => utc(3, 7) + i * HALF);
    for (const info of [CRYPTO, STOCK, null]) {
      const rule = sessionRule(DEFAULT_TPO_SETTINGS, info, HALF);
      expect(splitSessions(at(...times), HALF, rule)).toEqual(splitSessions(at(...times), HALF, tpoCalendar(info)));
    }
  });

  it('starts weeks on Monday and months on the 1st, in UTC for a market that never closes', () => {
    // Sunday 7 and Monday 8 January 2024.
    expect(shape(cut({ session: 'weekly' }, [utc(1, 7, 23, 30), utc(1, 8), utc(1, 14, 23, 30)], CRYPTO, 3600))).toEqual([
      [utc(1, 7, 23, 30), expect.any(String)],
      [utc(1, 8), expect.any(String)],
    ]);
    expect(cut({ session: 'weekly' }, [utc(1, 8), utc(1, 9, 1)]).map((s) => [s.open, s.blocks.map((b) => b.index)])).toEqual([[utc(1, 8), [0, 50]]]);
    expect(cut({ session: 'monthly' }, [utc(1, 31, 23, 30), utc(2, 1), utc(2, 29)]).map((s) => s.open)).toEqual([utc(1, 1), utc(2, 1)]);
  });

  it('starts weeks and months at midnight of the exchange zone on an exchange market', () => {
    // 00:00 in New York is 05:00 UTC.
    expect(cut({ session: 'weekly' }, [ny(7, 23, 30), ny(8, 0)], STOCK).map((s) => s.open)).toEqual([ny(1, 0), ny(8, 0)]);
    expect(cut({ session: 'monthly' }, [utc(2, 1, 4), utc(2, 1, 5)], STOCK).map((s) => s.open)).toEqual([utc(1, 1, 5), utc(2, 1, 5)]);
  });

  it('keeps only the custom hours, counted from their start', () => {
    expect(shape(cut(HOURS, [ny(8, 9), ny(8, 9, 30), ny(8, 15, 30), ny(8, 16), ny(9, 10)], STOCK))).toEqual([
      [ny(8, 9, 30), 'AM'],
      [ny(9, 10), 'B'],
    ]);
  });

  it('reads the custom hours in the chosen zone', () => {
    const times = [utc(1, 8, 0, 30), utc(1, 8, 9, 30), utc(1, 8, 14, 30)];
    const first = (timeZone: TpoSettings['timeZone']) => cut({ ...HOURS, timeZone }, times, STOCK).map((s) => s.time);
    expect(first('utc')).toEqual([utc(1, 8, 9, 30)]);
    expect(first('exchange')).toEqual([utc(1, 8, 14, 30)]);
    // 09:30 in Tokyo is 00:30 UTC.
    expect(first('browser')).toEqual([utc(1, 8, 0, 30)]);
  });

  it('takes an end equal to the start as a full day, from that time', () => {
    const out = cut({ ...HOURS, startMinutes: 600, endMinutes: 600, timeZone: 'utc' }, [utc(1, 8, 9, 30), utc(1, 8, 10), utc(1, 9, 9, 30), utc(1, 9, 10)]);
    expect(out.map((s) => [s.open, s.blocks.map((b) => b.index)])).toEqual([
      [utc(1, 7, 10), [47]],
      [utc(1, 8, 10), [0, 47]],
      [utc(1, 9, 10), [0]],
    ]);
  });

  it('runs a window that ends before it starts past midnight', () => {
    const night = { ...HOURS, startMinutes: 22 * 60, endMinutes: 2 * 60, timeZone: 'utc' } as const;
    expect(shape(cut(night, [utc(1, 8, 21, 30), utc(1, 8, 22), utc(1, 9, 1, 30), utc(1, 9, 2), utc(1, 9, 22)]))).toEqual([
      [utc(1, 8, 22), 'AH'],
      [utc(1, 9, 22), 'A'],
    ]);
  });

  it('makes the time outside the window an evening session of its own', () => {
    const times = [ny(8, 9, 30), ny(8, 15, 30), ny(8, 16), ny(9, 9), ny(9, 9, 30)];
    const out = cut({ ...HOURS, dayEvening: true }, times, STOCK);
    expect(out.map((s) => [s.time, s.open, s.blocks.length])).toEqual([
      [ny(8, 9, 30), ny(8, 9, 30), 2],
      [ny(8, 16), ny(8, 16), 2],
      [ny(9, 9, 30), ny(9, 9, 30), 1],
    ]);
    // Without custom sessions the switch does nothing.
    expect(cut({ ...HOURS, customSessions: false, dayEvening: true }, times, STOCK)).toHaveLength(2);
  });

  it('only filters the candles of a week or a month by the window', () => {
    const out = cut({ ...HOURS, session: 'weekly', dayEvening: true }, [ny(8, 9), ny(8, 10), ny(9, 17), ny(10, 10), ny(15, 10)], STOCK);
    expect(out.map((s) => [s.time, s.open, s.blocks.length])).toEqual([
      [ny(8, 10), ny(8, 0), 2],
      [ny(15, 10), ny(15, 0), 1],
    ]);
  });

  it('takes the exchange\'s regular hours for the chart session, and the UTC day where there are none', () => {
    const chart = { customSessions: true, tradingHour: 'chart', startMinutes: 60, endMinutes: 120 } as const;
    // Across the daylight saving change of 10 March: 09:30 is 14:30 UTC before it and 13:30 after.
    expect(shape(cut(chart, [utc(3, 8, 14), utc(3, 8, 14, 30), utc(3, 8, 21), utc(3, 11, 13, 30), utc(3, 11, 20)], STOCK))).toEqual([
      [utc(3, 8, 14, 30), 'A'],
      [utc(3, 11, 13, 30), 'A'],
    ]);
    expect(shape(cut({ ...chart, dayEvening: true }, [utc(1, 8), utc(1, 8, 23, 30), utc(1, 9)]))).toEqual([
      [utc(1, 8), 'Av'],
      [utc(1, 9), 'A'],
    ]);
  });

  it('applies no window to bars of a day or longer', () => {
    expect(cut(HOURS, [utc(1, 8), utc(1, 9)], CRYPTO, 86_400)).toHaveLength(2);
    expect(cut({ session: 'weekly' }, [utc(1, 8), utc(1, 9), utc(1, 12)], CRYPTO, 86_400)[0].blocks.map((b) => b.index)).toEqual([0, 1, 4]);
  });

  it('cuts blocks of the size asked for', () => {
    const times = Array.from({ length: 24 }, (_, i) => utc(1, 8) + i * 300);
    expect(shape(cut({}, times, CRYPTO, 3600))).toEqual([[utc(1, 8), 'AB']]);
    expect(shape(cut({}, times, CRYPTO, 300))).toEqual([[utc(1, 8), 'ABCDEFGHIJKLMNOPQRSTUVWX']]);
  });
});

describe('cutProfiles', () => {
  const day = (first: number) => Array.from({ length: 10 }, (_, i) => first + i * HALF);

  it('cuts each session into profiles of so many blocks from its open, each starting at its first block', () => {
    const sessions = cut({}, [...day(DAY0), ...day(DAY0 + 86_400)]);
    expect(shape(cutProfiles(sessions, 4, HALF))).toEqual(
      [DAY0, DAY0 + 86_400].flatMap((d) => [
        [d, 'ABCD'],
        [d + 4 * HALF, 'EFGH'],
        [d + 8 * HALF, 'IJ'],
      ]),
    );
    expect(cutProfiles(sessions, 0, HALF)).toBe(sessions);
  });

  it('counts from the open where the session\'s first candle comes later', () => {
    expect(shape(cutProfiles(cut({}, [DAY0 + 3 * HALF, DAY0 + 4 * HALF]), 4, HALF))).toEqual([
      [DAY0 + 3 * HALF, 'D'],
      [DAY0 + 4 * HALF, 'E'],
    ]);
  });
});

describe('compositeSessions', () => {
  const sessions = cut({}, Array.from({ length: 7 }, (_, d) => [DAY0 + d * 86_400, DAY0 + d * 86_400 + HALF]).flat());

  it('merges profiles back from the newest, keeping each block\'s own letter', () => {
    expect(shape(compositeSessions(sessions, 3))).toEqual([
      [DAY0, 'AB'],
      [DAY0 + 86_400, 'ABABAB'],
      [DAY0 + 4 * 86_400, 'ABABAB'],
    ]);
    const newest = profileSession(compositeSessions(sessions, 3).at(-1)!, 1, area(70))!;
    expect(letters(newest.rows[0].blocks)).toBe('ABABAB');
  });

  it('is off at 0', () => {
    expect(compositeSessions(sessions, 0)).toBe(sessions);
    expect(shape(compositeSessions(sessions, 1))).toEqual(shape(sessions));
  });
});

describe('the opening and closing price', () => {
  const trade = (time: number, open: number, close: number): Candle => ({ time, open, high: Math.max(open, close), low: Math.min(open, close), close, volume: 1 });
  const bars = [trade(DAY0, 5, 6), trade(DAY0 + 900, 8, 7), trade(DAY0 + HALF, 3, 4), trade(DAY0 + 86_400, 20, 21), trade(DAY0 + 86_400 + HALF, 22, 23)];
  const prices = (sessions: TpoSession[]) => sessions.map((s) => [s.openPrice, s.closePrice]);

  it('is the session\'s first open and last close', () => {
    expect(prices(splitSessions(bars, HALF))).toEqual([[5, 4], [20, 23]]);
  });

  it('is each cut profile\'s own', () => {
    expect(prices(cutProfiles(splitSessions(bars, HALF), 1, HALF))).toEqual([[5, 7], [3, 4], [20, 21], [22, 23]]);
  });

  it('runs from the first session\'s open to the last\'s close in a composite', () => {
    expect(prices(compositeSessions(splitSessions(bars, HALF), 2))).toEqual([[5, 23]]);
  });

  it('lies in the rows the profile marks', () => {
    const out = profileSession(splitSessions(bars, HALF)[0], 1, area(70))!;
    expect([out.openRow, out.closeRow, out.firstRows, out.lastRows]).toEqual([2, 1, [2, 5], [0, 1]]);
  });
});
