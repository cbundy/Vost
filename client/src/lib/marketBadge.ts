/** What the chart legend says about a market: its currency and one badge for the kind of feed (live, delayed, real-time or closed). */
import { isOpenAt } from '../../../shared/markets.ts';
import type { MarketInfo } from '../../../shared/market.ts';
import { toPrefixed } from '../../../shared/symbolPrefixes.ts';

export type BadgeState = 'live' | 'delayed' | 'realtime' | 'closed';

export interface MarketBadge {
  currency: string | null;
  /** Null when the delay of the market is unknown: only the currency shows. */
  badge: { state: BadgeState; label: string; title: string } | null;
}

/**
 * The `provider:symbol` whose facts belong on the legend, or null for none:
 * demo data, a local dataset, or bars still loading for another symbol (the
 * legend's label names what is on the chart).
 */
export function marketKey(chart: { providerId: string; providerName: string; symbol: string; dataLabel: string; activeDatasetId: string | null }): string | null {
  if (chart.providerId === 'demo' || chart.activeDatasetId !== null) return null;
  if (!chart.dataLabel.startsWith(`${chart.providerName} · ${toPrefixed(chart.providerId, chart.symbol)} · `)) return null;
  return `${chart.providerId}:${chart.symbol}`;
}

/** The hours line, in the exchange's own zone; `now` decides whether the session is today's. */
function hoursText(info: MarketInfo, now: number): string {
  if (info.sessionStart === null || info.sessionEnd === null) return 'Trades 24 hours, 7 days';
  const format = (t: number, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { timeZone: info.timeZone, ...options }).format(t * 1000);
  const time = (t: number) => format(t, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const date = (t: number) => format(t, { year: 'numeric', month: '2-digit', day: '2-digit' });
  const day = date(info.sessionEnd) === date(now) ? "Today's hours" : `Hours on ${format(info.sessionEnd, { weekday: 'long' })}`;
  return `${day}: ${time(info.sessionStart)}-${time(info.sessionEnd)} (${info.timeZone})`;
}

export function marketBadge(info: MarketInfo, now: number): MarketBadge {
  const { delayMinutes } = info;
  if (delayMinutes === null) return { currency: info.currency, badge: null };
  const [state, label]: [BadgeState, string] = !isOpenAt(info.sessionStart, info.sessionEnd, now)
    ? ['closed', 'Market closed']
    : delayMinutes > 0
      ? ['delayed', `Delayed ${delayMinutes}m`]
      : info.live
        ? ['live', 'Live']
        : ['realtime', 'Real-time'];
  const delay = delayMinutes > 0 ? `Delayed ${delayMinutes} minutes` : info.live ? 'Live, no delay' : 'No delay, not streamed';
  return { currency: info.currency, badge: { state, label, title: [info.exchange, hoursText(info, now), `${delay}. Source: ${info.source}`].join('\n') } };
}
