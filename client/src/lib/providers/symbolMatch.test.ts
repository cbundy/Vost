import { describe, expect, it } from 'vitest';
import { groupByMarket, groupSymbols } from './symbolMatch';

describe('groupSymbols', () => {
  it('groups by quote asset in first-seen order', () => {
    const g = groupSymbols(
      [
        { symbol: 'A', label: 'A / USDT' },
        { symbol: 'B', label: 'B / BTC' },
        { symbol: 'C', label: 'C / USDT' },
      ],
      'quote',
    );
    expect(g.map((x) => x.title)).toEqual(['USDT', 'BTC']);
    expect(g[0].items.map((s) => s.symbol)).toEqual(['A', 'C']);
  });
  it('groups by type', () => {
    const g = groupSymbols([{ symbol: 'A', type: 'etf' }, { symbol: 'B', type: 'stock' }, { symbol: 'C' }, { symbol: 'D', type: 'etf' }], 'type');
    expect(g.map((x) => x.title)).toEqual(['etf', 'stock', 'other']);
    expect(g[0].items).toHaveLength(2);
  });
});

describe('groupByMarket', () => {
  const row = (providerId: string, market: string, symbol: string) => ({ providerId, market, symbol });

  it('puts the chart provider first and groups Yahoo rows by market', () => {
    const rows = [row('binance', 'Binance', 'SAPUSDT'), row('yahoo', 'Deutsche Börse XETRA', 'SAP.DE'), row('yahoo', 'NYSE', 'SAP'), row('yahoo', 'Deutsche Börse XETRA', 'SAPA.DE')];
    expect(groupByMarket(rows, 'yahoo').map((g) => [g.title, g.items.map((x) => x.symbol)])).toEqual([
      ['Deutsche Börse XETRA', ['SAP.DE', 'SAPA.DE']],
      ['NYSE', ['SAP']],
      ['Binance', ['SAPUSDT']],
    ]);
    expect(groupByMarket(rows, 'binance')[0].title).toBe('Binance');
  });
});
