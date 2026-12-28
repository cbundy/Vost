import { describe, expect, it } from 'vitest';
import { orderFlowKey, orderFlowSupport, parseOrderFlowKey } from './orderFlow.ts';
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

  it('serves exactly Binance, Binance Perps and Coinbase', () => {
    expect(PROVIDER_CATALOG.map((p) => p.id).filter(orderFlowSupport)).toEqual(['binance', 'coinbase', 'binance-perps']);
    expect(orderFlowSupport('nope')).toBe(false);
  });
});
