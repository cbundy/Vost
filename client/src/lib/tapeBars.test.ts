import { describe, expect, it } from 'vitest';
import { MAX_TAPE_BARS, TapeBars } from './tapeBars';

const T = 1_700_000_000;
const trade = (second: number, price: number, size = 1, ms = 0) => ({ time: (T + second) * 1000 + ms, price, size, side: 'buy' as const });
const row = (b: TapeBars['bars'][number]) => [b.time - T, b.open, b.high, b.low, b.close, b.volume];

describe('TapeBars', () => {
  it('folds trades into their second', () => {
    const tape = new TapeBars();
    for (const t of [trade(0, 10, 1, 1), trade(0, 12, 2, 500), trade(0, 9, 1, 999), trade(1, 11)]) tape.add(t);
    expect(tape.bars.map(row)).toEqual([
      [0, 10, 12, 9, 9, 4],
      [1, 11, 11, 11, 11, 1],
    ]);
  });

  it('takes open and close by trade time, not arrival', () => {
    const tape = new TapeBars();
    for (const t of [trade(0, 11, 1, 500), trade(0, 10, 1, 100), trade(0, 12, 1, 300)]) tape.add(t);
    expect(tape.bars.map(row)).toEqual([[0, 10, 12, 10, 11, 3]]);
  });

  it('fills seconds without a trade with flat bars at the previous close', () => {
    const tape = new TapeBars();
    tape.advance(T + 5); // nothing to repeat yet
    expect(tape.bars).toEqual([]);
    tape.add(trade(0, 10));
    tape.add(trade(3, 14));
    tape.advance(T + 5);
    expect(tape.bars.map(row)).toEqual([
      [0, 10, 10, 10, 10, 1],
      [1, 10, 10, 10, 10, 0],
      [2, 10, 10, 10, 10, 0],
      [3, 14, 14, 14, 14, 1],
      [4, 14, 14, 14, 14, 0],
      [5, 14, 14, 14, 14, 0],
    ]);
  });

  it('folds a late trade into its own second and moves the flat bars after it', () => {
    const tape = new TapeBars();
    tape.add(trade(0, 10));
    tape.advance(T + 3);
    tape.take();
    expect(tape.add(trade(1, 13, 2))).toBe(true);
    expect(tape.bars.map(row)).toEqual([
      [0, 10, 10, 10, 10, 1],
      [1, 13, 13, 13, 13, 2],
      [2, 13, 13, 13, 13, 0],
      [3, 13, 13, 13, 13, 0],
    ]);
    expect(tape.take()).toEqual({ from: 1, reset: false });
    expect(tape.take()).toBeNull();
  });

  it('drops a trade older than the oldest bar', () => {
    const tape = new TapeBars();
    tape.add(trade(5, 10));
    expect(tape.add(trade(4, 99))).toBe(false);
    expect(tape.bars.map(row)).toEqual([[5, 10, 10, 10, 10, 1]]);
  });

  it(`keeps at most ${MAX_TAPE_BARS} bars`, () => {
    const tape = new TapeBars();
    tape.add(trade(0, 10));
    tape.advance(T + MAX_TAPE_BARS - 1);
    expect(tape.take()).toEqual({ from: 0, reset: false });
    tape.add(trade(MAX_TAPE_BARS, 11));
    expect(tape.bars).toHaveLength(MAX_TAPE_BARS);
    expect([tape.bars[0].time - T, tape.bars.at(-1)!.time - T]).toEqual([1, MAX_TAPE_BARS]);
    expect(tape.take()).toEqual({ from: 0, reset: true });
    // A gap longer than the store leaves only the newest hour.
    tape.add(trade(100_000, 12));
    expect(tape.bars).toHaveLength(MAX_TAPE_BARS);
    expect([tape.bars[0].time - T, tape.bars[0].close, tape.bars.at(-1)!.close]).toEqual([100_000 - MAX_TAPE_BARS + 1, 11, 12]);
  });
});
