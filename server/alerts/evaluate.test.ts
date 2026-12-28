import { describe, expect, it } from 'vitest';
import type { Alert, AlertCondition, AlertTrigger, LegacyAlertCondition } from '../../shared/alerts.ts';
import type { Candle } from '../../shared/market.ts';
import { evaluate, expire } from './evaluate.ts';
import { editAlert, legacyCondition, newAlert, parseAlertInput } from './model.ts';
import { migrateV1 } from './store.ts';

const bar = (time: number, close: number): Candle => ({ time, open: close, high: close, low: close, close, volume: 0 });
const make = (conditions: AlertCondition[], over: Partial<Alert> = {}): Alert => ({
  ...newAlert(parseAlertInput({ provider: 'binance', symbol: 'BTCUSDT', conditions }, 0), 'a1', 1),
  ...over,
});
const level = (condition: LegacyAlertCondition, at = 100): Alert => make([legacyCondition(condition, at)]);

/** One update: [bar time, close, closed]. */
type Step = [number, number, boolean?];

/** Feeds updates through the rule, keeping the closed candles as the server does; returns the indexes that fired. */
function feed(alert: Alert, steps: Step[]): { alert: Alert; firedAt: number[] } {
  const closedBars: Candle[] = [];
  const firedAt: number[] = [];
  steps.forEach(([time, close, closed = false], i) => {
    const next = evaluate(alert, bar(time, close), closed, closedBars.filter((c) => c.time < time), 1000 + i);
    if (next.fireCount > alert.fireCount) firedAt.push(i);
    alert = next;
    if (closed) closedBars.push(bar(time, close));
  });
  return { alert, firedAt };
}

/** Prices one after another, all updates of one forming bar. */
const run = (alert: Alert, prices: number[]): { alert: Alert; firedAt: number[] } => feed(alert, prices.map((p): Step => [0, p]));

describe('evaluate: level crossings', () => {
  it('the first price only records the side', () => {
    const a = evaluate(level('crossing-up'), bar(0, 150), false, [], 5);
    expect(a.status).toBe('active');
    expect(a.lastPrice).toBe(150);
  });

  it('crossing-up fires from below to the level and from below to above', () => {
    expect(run(level('crossing-up'), [90, 100]).firedAt).toEqual([1]);
    expect(run(level('crossing-up'), [90, 120]).firedAt).toEqual([1]);
  });

  it('crossing-up ignores a fall and a start above', () => {
    expect(run(level('crossing-up'), [120, 90, 80]).firedAt).toEqual([]);
    expect(run(level('crossing-up'), [120, 130]).firedAt).toEqual([]);
  });

  it('crossing-down fires from above to the level and to below', () => {
    expect(run(level('crossing-down'), [120, 100]).firedAt).toEqual([1]);
    expect(run(level('crossing-down'), [120, 90]).firedAt).toEqual([1]);
    expect(run(level('crossing-down'), [90, 120]).firedAt).toEqual([]);
  });

  it('a start exactly on the level fires nothing until the price has left it and come back', () => {
    expect(run(level('crossing-up'), [100, 110]).firedAt).toEqual([]);
    expect(run(level('crossing'), [100, 100, 100]).firedAt).toEqual([]);
    expect(run(level('crossing'), [100, 90]).firedAt).toEqual([]);
    expect(run(level('crossing'), [100, 90, 100]).firedAt).toEqual([2]);
  });

  it('crossing fires in either direction', () => {
    expect(run(level('crossing'), [90, 110]).firedAt).toEqual([1]);
    expect(run(level('crossing'), [110, 90]).firedAt).toEqual([1]);
  });

  it('records the trigger and then ignores further prices', () => {
    const { alert, firedAt } = run(level('crossing-up'), [90, 110, 90, 120, 80]);
    expect(firedAt).toEqual([1]);
    expect(alert).toMatchObject({ status: 'triggered', triggeredAt: 1001, triggerPrice: 110, lastPrice: 110, fireCount: 1, lastFiredAt: 1001 });
  });

  it('returns the same object when nothing changes, and ignores a non-finite price', () => {
    const a = evaluate(level('crossing-up'), bar(0, 90), false, [], 1);
    expect(evaluate(a, bar(0, 90), false, [], 2)).toBe(a);
    expect(evaluate(a, bar(0, NaN), false, [], 2)).toBe(a);
  });

  it('editing a triggered alert re-arms it', () => {
    const { alert } = run(level('crossing-up'), [90, 110]);
    const again = editAlert(alert, { level: 200 }, 5);
    expect(again).toMatchObject({ status: 'active', conditions: [{ kind: 'crosses-above', level: 200 }], lastPrice: null, triggeredAt: null, triggerPrice: null });
    expect(run(again, [150, 210]).firedAt).toEqual([1]);
  });
});

describe('evaluate: the other kinds', () => {
  const fired = (condition: AlertCondition, prices: number[]): number[] => run(make([condition], { trigger: 'every-time' }), prices).firedAt;

  it('greater-than and less-than hold from the first observation, and not on the level itself', () => {
    expect(fired({ kind: 'greater-than', level: 100 }, [101])).toEqual([0]);
    expect(fired({ kind: 'greater-than', level: 100 }, [100, 101])).toEqual([1]);
    expect(fired({ kind: 'less-than', level: 100 }, [99])).toEqual([0]);
    expect(fired({ kind: 'less-than', level: 100 }, [100, 99])).toEqual([1]);
  });

  const channel = { lower: 100, upper: 120 };

  it('inside-channel and outside-channel, the edges being inside', () => {
    expect(fired({ kind: 'inside-channel', ...channel }, [90, 100, 110, 130, 120])).toEqual([1, 4]);
    expect(fired({ kind: 'outside-channel', ...channel }, [100, 99, 110, 121])).toEqual([1, 3]);
  });

  it('entering-channel and exiting-channel need a previous price on the other side', () => {
    expect(fired({ kind: 'entering-channel', ...channel }, [110, 115, 90, 100, 110, 130, 120])).toEqual([3, 6]);
    expect(fired({ kind: 'exiting-channel', ...channel }, [90, 80, 110, 121, 130])).toEqual([3]);
    expect(fired({ kind: 'entering-channel', ...channel }, [110])).toEqual([]);
    expect(fired({ kind: 'exiting-channel', ...channel }, [90])).toEqual([]);
  });

  const closes = (prices: number[]): Step[] => prices.map((p, i): Step => [i * 60, p, true]);

  it('moving-up and moving-down do not hold with a short window', () => {
    const up = make([{ kind: 'moving-up', percent: 10, bars: 3 }], { trigger: 'every-time' });
    expect(feed(up, closes([100, 100, 200])).firedAt).toEqual([]);
    const down = make([{ kind: 'moving-down', percent: 10, bars: 3 }], { trigger: 'every-time' });
    expect(feed(down, closes([100, 100, 50])).firedAt).toEqual([]);
  });

  it('moving-up measures from the lowest close of the last bars, moving-down from the highest', () => {
    const up = make([{ kind: 'moving-up', percent: 10, bars: 3 }], { trigger: 'every-time' });
    expect(feed(up, closes([100, 101, 102, 109])).firedAt).toEqual([]);
    expect(feed(up, closes([100, 101, 102, 111])).firedAt).toEqual([3]);
    // The low close has left the window of the last 3.
    expect(feed(up, closes([50, 100, 100, 100, 105])).firedAt).toEqual([3]);
    const down = make([{ kind: 'moving-down', percent: 10, bars: 3 }], { trigger: 'every-time' });
    expect(feed(down, closes([100, 99, 98, 91])).firedAt).toEqual([]);
    expect(feed(down, closes([100, 99, 98, 89])).firedAt).toEqual([3]);
  });

  it('two conditions fire only when both hold on the same candle', () => {
    const both = make([
      { kind: 'greater-than', level: 100 },
      { kind: 'less-than', level: 110 },
    ]);
    expect(run(both, [105]).firedAt).toEqual([0]);
    expect(run(both, [120, 90, 120, 90]).firedAt).toEqual([]);
    const crossing = make([
      { kind: 'crosses-above', level: 100 },
      { kind: 'greater-than', level: 200 },
    ]);
    // Crosses 100 on one bar and is above 200 on a later one.
    expect(feed(crossing, [[0, 90], [60, 150], [120, 250]]).firedAt).toEqual([]);
    expect(feed(crossing, [[0, 90], [60, 250]]).firedAt).toEqual([1]);
  });
});

describe('evaluate: close mode', () => {
  const closeOnly = make([{ kind: 'crosses-above', level: 100 }], { check: 'close', trigger: 'every-time' });

  it('ignores forming candles and takes the previous closed close as the previous price', () => {
    const { alert, firedAt } = feed(closeOnly, [
      [0, 90, true],
      [60, 150],
      [60, 95, true],
      [120, 150],
      [120, 110, true],
    ]);
    expect(firedAt).toEqual([4]);
    expect(alert).toMatchObject({ lastPrice: 110, lastBarTime: 120 });
  });

  it('ignores a replayed closed candle with the same open time, or an older one', () => {
    const once = feed(closeOnly, [
      [0, 90, true],
      [60, 110, true],
    ]).alert;
    expect(evaluate(once, bar(60, 90), true, [], 9)).toBe(once);
    expect(evaluate(once, bar(0, 90), true, [], 9)).toBe(once);
  });

  it('instant mode ignores a candle older than the last one evaluated', () => {
    const a = evaluate(level('crossing-up'), bar(60, 110), false, [], 1);
    expect(evaluate(a, bar(0, 90), true, [], 2)).toBe(a);
  });
});

describe('evaluate: trigger modes', () => {
  // Above 100 on several updates of bar 0 (with one dip), closing above; above again on bar 60, closing below.
  const steps: Step[] = [
    [0, 110],
    [0, 120],
    [0, 90],
    [0, 130],
    [0, 115, true],
    [60, 112],
    [60, 80, true],
  ];
  const fired = (trigger: AlertTrigger, check: 'instant' | 'close' = 'instant') =>
    feed(make([{ kind: 'greater-than', level: 100 }], { trigger, check }), steps);

  it.each([
    ['once', [0]],
    ['once-per-bar', [0, 5]],
    ['once-per-bar-close', [4]],
    ['every-time', [0, 3]],
  ] as const)('%s', (trigger, at) => {
    const { alert, firedAt } = fired(trigger);
    expect(firedAt).toEqual(at);
    expect(alert.fireCount).toBe(at.length);
    expect(alert.status).toBe(trigger === 'once' ? 'triggered' : 'active');
  });

  it('once-per-bar-close fires on the closed candle in close mode too', () => {
    expect(fired('once-per-bar-close', 'close').firedAt).toEqual([4]);
  });

  it('a new firing drops the delivery result of the one before', () => {
    const sent: Alert = { ...fired('once-per-bar').alert, telegram: 'failed', telegramError: 'nope' };
    const again = evaluate(sent, bar(120, 130), false, [], 50);
    expect(again.fireCount).toBe(3);
    expect(again).not.toHaveProperty('telegram');
    expect(again).not.toHaveProperty('telegramError');
  });
});

describe('expiry and pause', () => {
  it('flips to expired at its time, without firing', () => {
    const a = make([{ kind: 'greater-than', level: 100 }], { expiresAt: 500 });
    expect(expire(a, 499)).toBe(a);
    expect(expire(a, 500).status).toBe('expired');
    const after = evaluate(a, bar(0, 200), false, [], 500);
    expect(after).toMatchObject({ status: 'expired', fireCount: 0, triggeredAt: null });
    expect(evaluate(after, bar(0, 200), false, [], 501)).toBe(after);
  });

  it('never changes a paused alert', () => {
    const a = make([{ kind: 'greater-than', level: 100 }], { status: 'paused', expiresAt: 500 });
    expect(evaluate(a, bar(0, 200), true, [], 1000)).toBe(a);
    expect(expire(a, 1000)).toBe(a);
  });
});

/** The rule as it was before alerts had conditions, kept to check converted alerts against it. */
interface V1Alert {
  id: string;
  provider: string;
  symbol: string;
  condition: LegacyAlertCondition;
  level: number;
  status: 'active' | 'triggered';
  lastPrice: number | null;
  triggeredAt: number | null;
  triggerPrice: number | null;
}
function evaluateV1(alert: V1Alert, price: number, now: number): V1Alert {
  if (alert.status !== 'active' || !Number.isFinite(price)) return alert;
  const last = alert.lastPrice;
  if (last === null) return { ...alert, lastPrice: price };
  const up = last < alert.level && price >= alert.level;
  const down = last > alert.level && price <= alert.level;
  const fires = alert.condition === 'crossing-up' ? up : alert.condition === 'crossing-down' ? down : up || down;
  if (fires) return { ...alert, lastPrice: price, status: 'triggered', triggeredAt: now, triggerPrice: price };
  return last === price ? alert : { ...alert, lastPrice: price };
}

describe('parity with the version 1 rule', () => {
  const sequences = [
    [90, 100],
    [90, 120, 90],
    [120, 100, 80],
    [120, 90, 120],
    [100, 110, 90, 110],
    [100, 100, 100, 99, 100],
    [95, NaN, 105],
    [105, 95, 105, 95],
    [80, 90, 99.99, 100.01],
  ];
  const stored = [null, 90, 100, 110];

  it.each(['crossing-up', 'crossing-down', 'crossing'] as const)('%s fires at the same step and price, live bars rolling over', (condition) => {
    for (const lastPrice of stored) {
      for (const prices of sequences) {
        const old: V1Alert = { id: 'a', provider: 'binance', symbol: 'BTCUSDT', condition, level: 100, status: 'active', lastPrice, triggeredAt: null, triggerPrice: null };
        let before = old;
        let after = migrateV1(old)!;
        // Two updates a bar, the second one closing it.
        prices.forEach((p, i) => {
          before = evaluateV1(before, p, i);
          after = evaluate(after, bar(Math.floor(i / 2) * 60, p), i % 2 === 1, [], i);
          expect([after.status, after.triggeredAt, after.triggerPrice, after.lastPrice], `${condition} ${lastPrice} [${prices}] @${i}`).toEqual([
            before.status,
            before.triggeredAt,
            before.triggerPrice,
            before.lastPrice,
          ]);
        });
      }
    }
  });
});
