/** The catalog is pinned to the client's registry in `client/src/lib/backtest/mcpCatalog.test.ts`. */
import { describe, expect, it } from 'vitest';
import { buildRunConfig, CONFIG_DEFAULTS } from './strategies.ts';

describe('buildRunConfig', () => {
  const base = { provider: 'binance', symbol: 'BTCUSDT', timeframe: '1h' };

  it('merges the given params and settings over the defaults', () => {
    const config = buildRunConfig({ ...base, strategyId: 'bollinger', params: { mult: '2.5', mode: 1 }, feeBps: 0, allowShort: true, stopLossPct: '3' });
    expect(config).toEqual({ ...CONFIG_DEFAULTS, feeBps: 0, allowShort: true, stopLossPct: 3, strategyId: 'bollinger', params: { length: 20, mult: 2.5, mode: 1, direction: 1 } });
  });

  it.each([
    [{ strategyId: 'moon' }, /Unknown strategy "moon"\. Use one of: sma_cross, /],
    [{ strategyId: 'custom' }, /Unknown strategy/],
    [{ strategyId: 'composed' }, /Unknown strategy/],
    [{ strategyId: 'sma_cross', params: { speed: 1 } }, /Unknown param "speed" of sma_cross\. Its params: fast, slow, direction\./],
    [{ strategyId: 'sma_cross', params: { fast: 0 } }, /params\.fast must be a whole number from 1 to 500/],
    [{ strategyId: 'sma_cross', params: { fast: 501 } }, /params\.fast/],
    [{ strategyId: 'sma_cross', params: { fast: 2.5 } }, /params\.fast/],
    [{ strategyId: 'sma_cross', params: { fast: 'ten' } }, /params\.fast/],
    [{ strategyId: 'sma_cross', params: { direction: 4 } }, /params\.direction must be one of: 1 \(Long only\)/],
    [{ strategyId: 'sma_cross', params: [1] }, /params must be an object/],
    [{}, /either strategyId .* or a Pine script/],
    [{ strategyId: 'sma_cross', source: 'x' }, /not both/],
    [{ strategyId: 'pine' }, /give source/],
    [{ source: 'x', params: { fast: 1 } }, /own input defaults/],
    [{ strategyId: 'sma_cross', initialCapital: 0 }, /initialCapital/],
    [{ strategyId: 'sma_cross', positionSizePct: 101 }, /positionSizePct/],
    [{ strategyId: 'sma_cross', feeBps: -1 }, /feeBps/],
    [{ strategyId: 'sma_cross', allowShort: 'yes' }, /allowShort/],
    [{ strategyId: 'sma_cross', takeProfitPct: 0 }, /takeProfitPct/],
  ])('refuses %j', (args, message) => {
    expect(() => buildRunConfig({ ...base, ...args })).toThrow(message);
  });
});
