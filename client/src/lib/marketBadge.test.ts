import { describe, expect, it } from 'vitest';
import type { MarketInfo } from '../../../shared/market.ts';
import { marketBadge, marketKey } from './marketBadge';

const at = (iso: string) => Date.parse(iso) / 1000;
const NOON = at('2026-06-10T10:00:00Z');
const sap: MarketInfo = {
  exchange: 'XETRA',
  marketId: 'XETR',
  currency: 'EUR',
  timeZone: 'Europe/Berlin',
  sessionStart: at('2026-06-10T07:00:00Z'),
  sessionEnd: at('2026-06-10T15:30:00Z'),
  live: false,
  delayMinutes: 15,
  source: 'the delay page',
};

describe('marketBadge', () => {
  it('names the delay, with the exchange, the hours in its zone and the source', () => {
    expect(marketBadge(sap, NOON)).toEqual({
      currency: 'EUR',
      badge: { state: 'delayed', label: 'Delayed 15m', title: "XETRA\nToday's hours: 09:00-17:30 (Europe/Berlin)\nDelayed 15 minutes. Source: the delay page" },
    });
  });
  it('is closed outside the session, and names the day of another one', () => {
    const after = marketBadge(sap, at('2026-06-10T15:30:00Z'));
    expect(after.badge).toMatchObject({ state: 'closed', label: 'Market closed' });
    expect(marketBadge(sap, at('2026-06-10T06:59:00Z')).badge?.state).toBe('closed');
    expect(marketBadge(sap, at('2026-06-09T10:00:00Z')).badge?.title).toContain('Hours on Wednesday: 09:00-17:30');
  });
  it('is real-time without a delay when not streamed, and live when streamed', () => {
    expect(marketBadge({ ...sap, delayMinutes: 0 }, NOON).badge).toMatchObject({ state: 'realtime', label: 'Real-time' });
    const live = marketBadge({ ...sap, delayMinutes: 0, live: true, sessionStart: null, sessionEnd: null }, NOON).badge!;
    expect(live).toMatchObject({ state: 'live', label: 'Live' });
    expect(live.title).toContain('Trades 24 hours, 7 days');
  });
  it('has no badge when the delay is unknown', () => {
    expect(marketBadge({ ...sap, delayMinutes: null }, NOON)).toEqual({ currency: 'EUR', badge: null });
  });
});

describe('marketKey', () => {
  const chart = { providerId: 'yahoo', providerName: 'Yahoo Finance', symbol: 'SAP.DE', dataLabel: 'Yahoo Finance · XETR:SAP · 1d', activeDatasetId: null };
  it('names the market of the loaded bars', () => {
    expect(marketKey(chart)).toBe('yahoo:SAP.DE');
  });
  it('is null for demo data, a local dataset, and bars of another symbol', () => {
    expect(marketKey({ ...chart, providerId: 'demo', providerName: 'Demo', symbol: 'DEMO', dataLabel: 'Demo · DEMO · 1d' })).toBeNull();
    expect(marketKey({ ...chart, activeDatasetId: 'd1', dataLabel: 'Local · x' })).toBeNull();
    expect(marketKey({ ...chart, symbol: 'AAPL' })).toBeNull();
    expect(marketKey({ ...chart, dataLabel: '' })).toBeNull();
  });
});
