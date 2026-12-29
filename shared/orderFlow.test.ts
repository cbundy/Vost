import { describe, expect, it } from 'vitest';
import { liquidationSupport, orderFlowKey, orderFlowSupport, parseOrderFlowKey } from './orderFlow.ts';
import { PROVIDER_CATALOG } from './providerCatalog.ts';

describe('order flow keys', () => {
  it('round-trips, splitting on the first ":" only', () => {
    for (const [provider, symbol] of [['binance', 'BTCUSDT'], ['coinbase', 'BTC-USD'], ['cn-hk', 'SSE:600519'], ['x', 'A:B:C']]) {
      expect(parseOrderFlowKey(orderFlowKey(provider, symbol))).toEqual({ provider, symbol });
    }
  });

  it.each(['', 'binance', 'binance:', ':BTCUSDT', ':'])('rejects "%s"', (key) => {
    expect(parseOrderFlowKey(key)).toBeNull();
  });

  it('serves every crypto exchange, and not the stock sources', () => {
    const ids = PROVIDER_CATALOG.map((p) => p.id);
    expect(ids.filter(orderFlowSupport).sort()).toEqual(
      ['binance', 'binance-perps', 'bybit', 'bybit-perps', 'coinbase', 'gate', 'hyperliquid-perps', 'hyperliquid-spot', 'kraken', 'mexc', 'okx', 'okx-perps'],
    );
    for (const id of ['yahoo', 'cn-hk', 'nope']) expect(orderFlowSupport(id)).toBe(false);
  });

  it('has liquidations on the Binance, Bybit and OKX perpetuals only', () => {
    expect(PROVIDER_CATALOG.map((p) => p.id).filter(liquidationSupport).sort()).toEqual(['binance-perps', 'bybit-perps', 'okx-perps']);
  });
});
