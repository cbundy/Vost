/** The pure firing rule of an alert. */
import type { Alert, AlertCondition } from '../../shared/alerts.ts';
import type { Candle } from '../../shared/market.ts';

/** An active alert whose time is up becomes `expired`; anything else is returned as it is. */
export function expire(alert: Alert, now: number): Alert {
  return alert.status === 'active' && alert.expiresAt !== null && alert.expiresAt <= now ? { ...alert, status: 'expired' } : alert;
}

function holds(c: AlertCondition, prev: number | null, price: number, window: readonly Candle[]): boolean {
  const inside = (p: number, lower: number, upper: number): boolean => lower <= p && p <= upper;
  switch (c.kind) {
    case 'crosses-above':
      return prev !== null && prev < c.level && price >= c.level;
    case 'crosses-below':
      return prev !== null && prev > c.level && price <= c.level;
    case 'crossing':
      return prev !== null && ((prev < c.level && price >= c.level) || (prev > c.level && price <= c.level));
    case 'greater-than':
      return price > c.level;
    case 'less-than':
      return price < c.level;
    case 'inside-channel':
      return inside(price, c.lower, c.upper);
    case 'outside-channel':
      return !inside(price, c.lower, c.upper);
    case 'entering-channel':
      return prev !== null && !inside(prev, c.lower, c.upper) && inside(price, c.lower, c.upper);
    case 'exiting-channel':
      return prev !== null && inside(prev, c.lower, c.upper) && !inside(price, c.lower, c.upper);
    case 'moving-up':
    case 'moving-down': {
      if (window.length < c.bars) return false;
      const closes = window.slice(-c.bars).map((k) => k.close);
      return c.kind === 'moving-up' ? price >= Math.min(...closes) * (1 + c.percent / 100) : price <= Math.max(...closes) * (1 - c.percent / 100);
    }
  }
}

/**
 * The alert after seeing `candle` (`closed` once it is final): the same object
 * when nothing changes. `window` holds the closed candles before it, newest
 * last. A firing is `fireCount` growing. Only an active alert is evaluated.
 *
 * A candle older than the last one evaluated is stale (a polled feed reports
 * the previous bar again each round) and is ignored; in `close` mode so is the
 * same candle again (a live feed replays its last one to a new subscriber).
 */
export function evaluate(alert: Alert, candle: Candle, closed: boolean, window: readonly Candle[], now: number): Alert {
  const current = expire(alert, now);
  if (current !== alert || alert.status !== 'active') return current;
  const price = candle.close;
  if (!Number.isFinite(price) || (alert.check === 'close' && !closed)) return alert;
  if (alert.lastBarTime !== null && (alert.check === 'close' ? candle.time <= alert.lastBarTime : candle.time < alert.lastBarTime)) return alert;

  const held = alert.conditions.every((c) => holds(c, alert.lastPrice, price, window));
  const newBar = alert.lastFiredBar !== candle.time;
  const fires =
    held &&
    (alert.trigger === 'once' ||
      (alert.trigger === 'once-per-bar' && newBar) ||
      (alert.trigger === 'once-per-bar-close' && closed && newBar) ||
      (alert.trigger === 'every-time' && !alert.held));

  if (!fires) {
    if (alert.lastPrice === price && alert.lastBarTime === candle.time && alert.held === held) return alert;
    return { ...alert, lastPrice: price, lastBarTime: candle.time, held };
  }
  // The delivery result on record belongs to the previous firing.
  const { telegram: _sent, telegramError: _error, message: _message, webhook: _webhook, webhookError: _webhookError, ...rest } = alert;
  return {
    ...rest,
    lastPrice: price,
    lastBarTime: candle.time,
    held,
    status: alert.trigger === 'once' ? 'triggered' : 'active',
    fireCount: alert.fireCount + 1,
    lastFiredAt: now,
    lastFiredBar: candle.time,
    triggeredAt: now,
    triggerPrice: price,
  };
}
