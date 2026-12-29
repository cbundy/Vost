import { afterEach, describe, expect, it, vi } from 'vitest';
import { toPrefixed } from '../../../shared/symbolPrefixes.ts';
import { PROVIDER_CATALOG } from '../../../shared/providerCatalog.ts';
import {
  OPTIONS_STUDIES,
  compactMoney,
  formatExpiry,
  formatExpiryDate,
  formatExpiryDay,
  formatMove,
  formatMovePercent,
  formatRatio,
  formatStrike,
  formatTimeLeft,
  formatVolPoints,
  optionsCurrency,
} from './options';

describe('optionsCurrency', () => {
  it.each([
    ['BTCUSDT', 'binance', 'BTC'],
    ['btcusd', 'mexc', 'BTC'],
    ['BTC-PERP', '', 'BTC'],
    ['BTC-PERPETUAL', '', 'BTC'],
    ['BTC-USD', 'coinbase', 'BTC'],
    ['BTC-USD', 'yahoo', 'BTC'],
    ['BTC/USDT', '', 'BTC'],
    ['BTC_USDT', 'gate', 'BTC'],
    ['BTC-USDT-SWAP', 'okx-perps', 'BTC'],
    ['BTCUSDT.P', '', 'BTC'],
    ['XBTUSD', 'kraken', 'BTC'],
    ['XBT', '', 'BTC'],
    ['BTC', 'hyperliquid-perps', 'BTC'],
    ['UBTC/USDC', 'hyperliquid-spot', 'BTC'],
    ['BTCEUR', 'binance', 'BTC'],
    ['ETHUSDT', 'bybit', 'ETH'],
    ['ETH-PERP', '', 'ETH'],
    ['ETHBTC', 'binance', 'ETH'],
    ['ETHXBT', 'kraken', 'ETH'],
    ['ETH', 'hyperliquid-perps', 'ETH'],
    ['BINANCE:BTCUSDT.P', '', 'BTC'],
    ['Binance · BINANCE:BTCUSDT · 1h · 28 Dec 2026', 'binance', 'BTC'],
    ['BTCUSDT', 'csv', 'BTC'],
  ])('%s of %s is %s', (symbol, providerId, currency) => {
    expect(optionsCurrency(symbol, providerId)).toBe(currency);
  });

  it.each([
    ['AAPL', 'yahoo'],
    // Grayscale's funds trade under the coins' names.
    ['BTC', 'yahoo'],
    ['ETH', 'yahoo'],
    ['BTC=F', 'yahoo'],
    ['Yahoo Finance · US:BTC · 1d', 'yahoo'],
    ['SSE:600519', 'cn-hk'],
    ['SOLUSDT', 'binance'],
    ['WBTCUSDT', 'binance'],
    ['SOL-BTC', 'coinbase'],
    ['ETHFIUSDT', 'binance'],
    ['DEMO', 'demo'],
    ['my prices', 'csv'],
    ['', ''],
  ])('%s of %s has no options', (symbol, providerId) => {
    expect(optionsCurrency(symbol, providerId)).toBeNull();
  });

  it('reads every popular BTC and ETH symbol of every provider, also by its prefixed name', () => {
    let checked = 0;
    for (const provider of PROVIDER_CATALOG) {
      for (const { symbol } of provider.popularSymbols) {
        const coin = /^(U?BTC|XBT)/.test(symbol) ? 'BTC' : /^U?ETH/.test(symbol) ? 'ETH' : null;
        if (!coin) continue;
        checked++;
        expect(optionsCurrency(symbol, provider.id), `${provider.id} ${symbol}`).toBe(coin);
        expect(optionsCurrency(toPrefixed(provider.id, symbol)), toPrefixed(provider.id, symbol)).toBe(coin);
      }
    }
    expect(checked).toBeGreaterThan(20);
  });
});

describe('figures as text', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('writes compact money with its sign and unit', () => {
    expect([54.4e6, -30.7e6, 8.9e6, 1.2e9, 12_345, -950, 999_950, 0].map(compactMoney)).toEqual([
      '+$54.4M',
      '-$30.7M',
      '+$8.9M',
      '+$1.2B',
      '+$12.3K',
      '-$950',
      '+$1.0M',
      '$0',
    ]);
  });

  it('writes strikes, the move, the ratio and vol points', () => {
    expect(formatStrike(52_000)).toBe('52,000');
    expect(formatMove(907.6)).toBe('±908');
    expect(formatMove(1234.4)).toBe('±1,234');
    expect(formatMovePercent(1.82)).toBe('±1.8%');
    expect(formatRatio(0.789)).toBe('0.79');
    expect([0.044, -0.0312, 0.0001].map(formatVolPoints)).toEqual(['+4.4', '-3.1', '0.0']);
  });

  it('writes "-" for a figure that does not exist', () => {
    for (const format of [compactMoney, formatStrike, formatMove, formatMovePercent, formatRatio, formatVolPoints]) {
      expect([format(null), format(undefined), format(Number.NaN)]).toEqual(['-', '-', '-']);
    }
  });

  it('writes the expiry in UTC whatever the zone of the machine', () => {
    const expiry = Date.UTC(2026, 11, 28, 8);
    for (const zone of ['Pacific/Kiritimati', 'America/Los_Angeles']) {
      vi.stubEnv('TZ', zone);
      expect(new Date(expiry).getHours(), zone).not.toBe(8);
      expect(formatExpiry(expiry)).toBe('Mon 28 Dec, 08:00 UTC');
      expect(formatExpiryDay(expiry)).toBe('Dec 28');
    }
  });

  it('counts started hours, and days past 48 hours', () => {
    const expiry = Date.UTC(2026, 11, 28, 8);
    const left = (hours: number) => formatTimeLeft(expiry, expiry - hours * 3_600_000);
    expect([22.7, 48, 49, 24 * 30, -1].map(left)).toEqual(['23h', '48h', '2d 1h', '30d 0h', '0h']);
  });

  it('lists the twelve studies in the order of the still', () => {
    expect(OPTIONS_STUDIES.map((s) => s.name)).toEqual([
      'GEX Profile',
      'Expected Move',
      'GEX Curve',
      'Strike Lanes',
      'Greek Exposure',
      'Options Heatmap',
      'Exposure History',
      'Options Dashboard',
      'Options Odds Cloud',
      'Spot Exposures',
      'Strike Breakdown',
      'Strike Matrix',
    ]);
  });
});

describe('formatExpiryDate', () => {
  it('gives the year only outside the current UTC year', () => {
    const now = Date.UTC(2026, 11, 31, 23, 30);
    expect(formatExpiryDate(Date.UTC(2026, 11, 28, 8), now)).toBe('Dec 28');
    expect(formatExpiryDate(Date.UTC(2027, 0, 1, 8), now)).toBe('Jan 1, 2027');
    // The last minutes of a UTC year are already the next one east of Greenwich: the zone must not decide.
    expect(formatExpiryDate(Date.UTC(2026, 11, 31, 23, 45), now)).toBe('Dec 31');
  });
});
