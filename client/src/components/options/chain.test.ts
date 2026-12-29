import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { OptionInstrument } from '../../../../shared/options.ts';
import { chainRows, coinPrice, daysToExpiry, expiryStripLabels, formatContracts, rowsAroundSpot, shownExpiry, strikeDistance } from './chain';
import { ChainTable, type ChainTableProps } from './ChainTable';
import { TradeTable } from './ChainViews';

const HOUR = 3_600_000;
const EIGHT = Date.UTC(2026, 11, 28, 8);

const option = (type: 'call' | 'put', strike: number, extra: Partial<OptionInstrument> = {}): OptionInstrument => ({
  name: `BTC-X-${strike}-${type === 'call' ? 'C' : 'P'}`,
  strike,
  expiry: EIGHT,
  type,
  markIv: 0.5,
  bid: 2600,
  ask: 2850,
  mark: 2700,
  forward: 100_000,
  openInterest: 10,
  contractSize: 1,
  volume: 1,
  delta: null,
  gamma: null,
  ...extra,
});

describe('days to expiry', () => {
  it('counts a started day whole', () => {
    expect(daysToExpiry(EIGHT, EIGHT - 22 * HOUR)).toBe(1);
    // Just after the UTC midnight before, and on the day of the expiry itself.
    expect(daysToExpiry(EIGHT, Date.UTC(2026, 11, 28, 0, 0, 1))).toBe(1);
    expect(daysToExpiry(EIGHT, EIGHT - 24 * HOUR)).toBe(1);
    expect(daysToExpiry(EIGHT, EIGHT - 24 * HOUR - 1)).toBe(2);
    expect(daysToExpiry(EIGHT, EIGHT + HOUR)).toBe(0);
  });
});

describe('expiry strip', () => {
  it('names the month on the first and where it changes, across a year', () => {
    const at = (y: number, m: number, d: number) => Date.UTC(y, m, d, 8);
    expect(expiryStripLabels([at(2026, 11, 28), at(2026, 11, 29), at(2027, 0, 1), at(2027, 0, 8)])).toEqual(['Dec 28', '29', 'Jan 1', '8']);
    // The same month a year on is a change too.
    expect(expiryStripLabels([at(2026, 11, 25), at(2027, 11, 31)])).toEqual(['Dec 25', 'Dec 31']);
  });

  it('shows the nearest future expiry until one is picked, and again when the picked one is gone', () => {
    const expiries = [EIGHT, EIGHT + 24 * HOUR, EIGHT + 48 * HOUR];
    expect(shownExpiry(expiries, null, EIGHT - HOUR)).toBe(EIGHT);
    expect(shownExpiry(expiries, null, EIGHT + 1)).toBe(expiries[1]);
    expect(shownExpiry(expiries, expiries[2], EIGHT - HOUR)).toBe(expiries[2]);
    expect(shownExpiry(expiries, EIGHT - 24 * HOUR, EIGHT - HOUR)).toBe(EIGHT);
  });
});

describe('chain rows', () => {
  it('pairs calls and puts by strike for one expiry, ascending', () => {
    const rows = chainRows([option('put', 200), option('call', 200), option('call', 100), option('put', 100, { expiry: EIGHT + HOUR })], EIGHT);
    expect(rows.map((r) => [r.strike, !!r.call, !!r.put])).toEqual([
      [100, true, false],
      [200, true, true],
    ]);
  });

  const strikes = [10, 20, 30, 40, 50, 60, 70, 80].map((strike) => ({ strike }));
  const around = (spot: number, n: number) => {
    const { rows, spotIndex } = rowsAroundSpot(strikes, spot, n);
    return [rows.map((r) => r.strike), spotIndex];
  };

  it('takes the strikes on both sides of spot', () => {
    expect(around(45, 6)).toEqual([[20, 30, 40, 50, 60, 70], 3]);
    // A strike at spot counts as at or above it: the price row sits before it.
    expect(around(40, 4)).toEqual([[20, 30, 40, 50], 2]);
    expect(around(45, 5)).toEqual([[30, 40, 50, 60, 70], 2]);
  });

  it('shows fewer at the chain’s ends, with the price row outside the strikes', () => {
    expect(around(5, 6)).toEqual([[10, 20, 30], 0]);
    expect(around(99, 6)).toEqual([[60, 70, 80], 3]);
    expect(around(45, 20)).toEqual([strikes.map((r) => r.strike), 4]);
    expect(around(45, Infinity)).toEqual([strikes.map((r) => r.strike), 4]);
  });
});

describe('figures', () => {
  it('reads a price in the coin at the forward', () => {
    expect(coinPrice(2600, 100_000)).toBe('0.0260');
    expect(coinPrice(null, 100_000)).toBe('-');
    expect(coinPrice(undefined, undefined)).toBe('-');
  });

  it('gives a strike’s distance from spot', () => {
    expect(strikeDistance(48_500, 49_742.02)).toBe('-2.50%');
    expect(strikeDistance(50_000, 49_742.02)).toBe('+0.52%');
    expect(strikeDistance(100, 100)).toBe('0.00%');
  });

  it('writes contracts compactly', () => {
    expect([0.3, 14, 77.44, 1234].map(formatContracts)).toEqual(['0.3', '14', '77.4', '1.2K']);
    expect(formatContracts(undefined)).toBe('-');
  });
});

describe('chain table', () => {
  const rows = chainRows(
    [option('call', 90, { openInterest: 40 }), option('put', 90, { bid: null }), option('call', 110, { openInterest: 10 }), option('put', 110, { volume: 8 })],
    EIGHT,
  );
  const html = (props: Partial<ChainTableProps> = {}) =>
    renderToStaticMarkup(createElement(ChainTable, { currency: 'BTC', spot: 100, rows, spotIndex: 1, sides: 'both', bar: 'openInterest', ...props }));
  const cells = (markup: string, pattern: RegExp) => [...markup.matchAll(pattern)].map((m) => m[1]);

  it('puts the underlying row between its strikes, or outside them all', () => {
    const order = (spotIndex: number) => cells(html({ spotIndex }), /<tr class="options-chain-(row|spot)"/g);
    expect(order(0)).toEqual(['spot', 'row', 'row']);
    expect(order(1)).toEqual(['row', 'spot', 'row']);
    expect(order(2)).toEqual(['row', 'row', 'spot']);
    expect(html()).toContain('<strong>BTC</strong><span>100.00</span>');
  });

  it('shades calls below spot and puts above it', () => {
    expect(cells(html(), /class="options-chain-quote ([a-z ]+)"/g)).toEqual(['call itm', 'put', 'call', 'put itm']);
  });

  it('scales each side’s bars to its own largest of the value chosen', () => {
    expect(cells(html(), /style="width:([\d.]+)%"/g)).toEqual(['100', '100', '25', '100']);
    expect(cells(html({ bar: 'volume' }), /style="width:([\d.]+)%"/g)).toEqual(['100', '12.5', '100', '100']);
  });

  it('shows one side or both, an empty side of the book as a dash, and mark IV when asked', () => {
    expect(html({ sides: 'calls' })).not.toContain('options-chain-quote put');
    expect(html({ sides: 'puts' })).not.toContain('options-chain-quote call');
    expect(html()).toContain('- × 0.0285');
    expect(html()).not.toContain('50.0%');
    expect(cells(html({ iv: true }), /(50\.0%)/g)).toHaveLength(4);
  });
});

describe('flow tape', () => {
  it('lists the trades in the order given, and says when there are none', () => {
    const trade = { id: '1', combo: false, block: false, instrument: 'BTC-X-100-C', size: 2, premium: 1500, iv: 0.555, time: Date.UTC(2026, 11, 28, 9, 42, 7) };
    const html = renderToStaticMarkup(createElement(TradeTable, { trades: [{ ...trade, side: 'sell' }, { ...trade, side: 'buy', time: trade.time - 1000 }] }));
    expect(html).toContain('<td>09:42:07</td><td>BTC-X-100-C</td><td class="sell">Sell</td><td>2</td><td>+$1.5K</td><td>55.5%</td>');
    expect(html.indexOf('09:42:07')).toBeLessThan(html.indexOf('09:42:06'));
    expect(renderToStaticMarkup(createElement(TradeTable, { trades: [] }))).toContain('No recent option trades.');
  });
});
