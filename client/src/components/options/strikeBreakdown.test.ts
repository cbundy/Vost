import { describe, expect, it } from 'vitest';
import type { OptionsSnapshot } from '../../../../shared/options.ts';
import { breakdown, breakdownBars, breakdownExpiry, breakdownNote, painLabel, painLabelRight } from './strikeBreakdown';

const DAY = 86_400_000;
/** Mon 28 Dec 2026, 08:00 UTC. */
const NOW = Date.UTC(2026, 11, 28, 8);
const GONE = NOW - DAY;
const NEAR = NOW + 3 * DAY;
const NEXT = NOW + 10 * DAY;

const option = (expiry: number, strike: number, type: 'call' | 'put', openInterest: number, contractSize = 1) => ({ expiry, strike, type, openInterest, contractSize });

const chain = (instruments: unknown[], expiries = [GONE, NEAR, NEXT]) => ({ asOf: NOW, expiries, instruments }) as unknown as OptionsSnapshot;

const snapshot = chain([
  option(GONE, 100, 'call', 999),
  option(NEAR, 110, 'call', 40),
  option(NEAR, 90, 'call', 10),
  option(NEAR, 90, 'put', 30),
  option(NEAR, 100, 'call', 2, 10),
  option(NEAR, 100, 'put', 5),
  option(NEAR, 110, 'put', 0),
  option(NEXT, 90, 'call', 5),
  option(NEXT, 90, 'put', 1),
  option(NEXT, 100, 'call', 6),
  option(NEXT, 100, 'put', 7),
  option(NEXT, 110, 'call', 8),
  option(NEXT, 110, 'put', 50),
]);

/** A pane 400 wide on which a price of p stands at 500 - 3p, so strikes ten apart are 30 pixels apart. */
const bars = (s: OptionsSnapshot, nth: number) => breakdownBars(breakdown(s, nth)!.rows, 400, (p) => 500 - 3 * p);

describe('Strike Breakdown', () => {
  it('counts the expiries ahead, nearest first, and adds up each strike’s calls and puts in coins', () => {
    expect([breakdownExpiry(snapshot, 0), breakdownExpiry(snapshot, 1), breakdownExpiry(snapshot, 2)]).toEqual([NEAR, NEXT, null]);
    expect(breakdown(snapshot, 0)!.rows).toEqual([
      { strike: 90, call: 10, put: 30 },
      { strike: 100, call: 20, put: 5 },
      { strike: 110, call: 40, put: 0 },
    ]);
    expect(breakdown(snapshot, 1)!.rows).toEqual([
      { strike: 90, call: 5, put: 1 },
      { strike: 100, call: 6, put: 7 },
      { strike: 110, call: 8, put: 50 },
    ]);
  });

  it('takes each expiry’s max pain alone', () => {
    // NEAR: at 90 the puts are paid 5 x 10 = 50; at 100 the calls are paid 10 x 10 = 100; at 90 is least.
    expect(breakdown(snapshot, 0)!.pain).toBe(90);
    // NEXT: at 110 the calls are paid 5 x 20 + 6 x 10 = 160; at 100 the calls 50 and the puts 50 x 10 = 500.
    expect(breakdown(snapshot, 1)!.pain).toBe(110);
  });

  it('gives a tie in max pain to the lowest strike', () => {
    const tied = chain([option(NEAR, 90, 'call', 5), option(NEAR, 110, 'put', 5), option(NEAR, 100, 'call', 0)]);
    expect(breakdown(tied, 0)!.pain).toBe(90);
  });

  it('notes an expiry past the last, and one without open interest', () => {
    expect(breakdownNote(snapshot, 0)).toBeNull();
    expect(breakdown(snapshot, 2)).toBeNull();
    expect(breakdownNote(snapshot, 2)).toBe('Only 2 expiries ahead');
    expect(breakdownNote(chain([], [NEAR]), 7)).toBe('Only 1 expiry ahead');
    const empty = chain([option(NEAR, 100, 'call', 0)]);
    expect(breakdownNote(empty, 0)).toBe('No open interest for Dec 31');
    expect(breakdown(empty, 0)!.pain).toBeNull();
    expect(bars(empty, 0)).toEqual([]);
  });

  it('draws the calls above and the puts below each strike, as long as their share of the largest of either side', () => {
    // The largest single figure is the 40 calls: a quarter of 400. Each half of a slot is 14 / 2 high.
    expect(bars(snapshot, 0).map(({ strike, side, x, y, width, height }) => [strike, side, x, y, width, height])).toEqual([
      [90, 'call', 375, 223, 25, 7],
      [90, 'put', 325, 230, 75, 7],
      [100, 'call', 350, 193, 50, 7],
      [100, 'put', 387.5, 200, 12.5, 7],
      [110, 'call', 300, 163, 100, 7],
    ]);
  });

  it('labels the largest call bar and the largest put bar with their open interest in coins', () => {
    expect(bars(snapshot, 0).filter((b) => b.label).map((b) => [b.strike, b.side, b.label])).toEqual([
      [90, 'put', { text: 'P 30', y: 233.5 }],
      [110, 'call', { text: 'C 40', y: 166.5 }],
    ]);
    const big = chain([option(NEAR, 100, 'call', 1234), option(NEAR, 100, 'put', 900)]);
    // Both on one strike: the labels move apart to a line's height, the call's staying on top.
    expect(bars(big, 0).map((b) => b.label)).toEqual([
      { text: 'C 1.2K', y: 194 },
      { text: 'P 900', y: 206 },
    ]);
  });

  it('writes max pain with its strike, expiry date and time left', () => {
    expect(painLabel(100_000, NEAR, NEAR - 29 * 3_600_000)).toBe('Max pain 100,000 · Dec 31 · 29h');
    expect(painLabel(4000, NEAR, NOW)).toBe('Max pain 4,000 · Dec 31 · 3d 0h');
  });

  it('moves the max pain label left of the bar labels standing where it would', () => {
    const span = (from: number, to: number, y: number) => ({ from, to, y });
    const right = (...taken: ReturnType<typeof span>[]) => painLabelRight(192, 290, 100, taken, 4);
    expect(right()).toBe(290);
    // A label on another line, or beside the text, takes no room from it.
    expect(right(span(270, 296, 150), span(296, 320, 192), span(100, 180, 192))).toBe(290);
    expect(right(span(270, 296, 196))).toBe(266);
    // Past the first, it must clear the next one too, in whichever order they come.
    expect(right(span(230, 260, 188), span(270, 296, 196))).toBe(226);
    // No room left of it: the text stays on the pane.
    expect(right(span(50, 296, 192))).toBe(104);
  });
});
