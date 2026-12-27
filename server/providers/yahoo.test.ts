import { describe, expect, it } from 'vitest';
import { marketMeta, yahooAdapter, type YahooMeta } from './yahoo.ts';
import { ctxFor, fakeFetch } from './testing.ts';

const NOW = Date.parse('2026-06-10T10:00:00Z') / 1000;
const START = Date.parse('2026-06-10T07:00:00Z') / 1000;
const END = Date.parse('2026-06-10T15:30:00Z') / 1000;

/** The fields of a SAP.DE chart `meta` as Yahoo sends them. */
const SAP: YahooMeta = {
  currency: 'EUR',
  exchangeName: 'GER',
  fullExchangeName: 'XETRA',
  instrumentType: 'EQUITY',
  exchangeTimezoneName: 'Europe/Berlin',
  currentTradingPeriod: { regular: { start: START, end: END } },
  dataGranularity: '1d',
};

describe('marketMeta', () => {
  it('reads the facts from the chart meta, the delay from the table', () => {
    expect(marketMeta('SAP.DE', SAP, NOW)).toMatchObject({
      exchange: 'XETRA',
      marketId: 'XETR',
      currency: 'EUR',
      timeZone: 'Europe/Berlin',
      sessionStart: START,
      sessionEnd: END,
      live: false,
      delayMinutes: 15,
    });
    expect(marketMeta('SAP.DE', SAP, NOW).source).toContain('XETRA');
  });

  it('falls back to the table for missing fields', () => {
    expect(marketMeta('SAP.DE', {}, NOW)).toMatchObject({ exchange: 'Deutsche Börse XETRA', currency: 'EUR', timeZone: 'Europe/Berlin', sessionStart: START, sessionEnd: END, delayMinutes: 15 });
  });

  it('gives an unknown market no delay', () => {
    expect(marketMeta('FOO', { currency: 'USD', exchangeName: 'PNK', fullExchangeName: 'OTC Markets' }, NOW)).toMatchObject({ exchange: 'OTC Markets', marketId: null, currency: 'USD', delayMinutes: null });
  });

  it('gives crypto no session, whatever period Yahoo names', () => {
    expect(marketMeta('BTC-USD', { ...SAP, currency: 'USD', exchangeName: 'CCC', instrumentType: 'CRYPTOCURRENCY' }, NOW)).toMatchObject({ marketId: 'CRYPTO', sessionStart: null, sessionEnd: null, delayMinutes: 0 });
  });
});

describe('yahooAdapter.marketInfo', () => {
  it('asks for one small daily chart', async () => {
    const fake = fakeFetch(() => ({ chart: { result: [{ meta: SAP }], error: null } }));
    expect((await yahooAdapter.marketInfo!(ctxFor(fake), 'SAP.DE')).marketId).toBe('XETR');
    expect(fake.urls).toHaveLength(1);
    expect(fake.urls[0]).toContain('/v8/finance/chart/SAP.DE?interval=1d&range=1d');
  });

  it('reports the facts from a history fetch', async () => {
    const fake = fakeFetch(() => ({ chart: { result: [{ meta: SAP, timestamp: [START], indicators: { quote: [{ open: [1], high: [2], low: [1], close: [2], volume: [3] }] } }], error: null } }));
    const seen: string[] = [];
    await yahooAdapter.history({ ...ctxFor(fake), onMarket: (f) => seen.push(`${f.marketId} ${f.currency}`) }, { symbol: 'SAP.DE', timeframe: '1d', bars: 5 });
    expect(seen).toEqual(['XETR EUR']);
  });
});
