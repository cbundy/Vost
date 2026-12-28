import { describe, expect, it } from 'vitest';
import { defaultIndicator } from '../../lib/indicatorCompute';
import { priceLegendRows } from '../../lib/paneLegend';
import { fetchNote, NO_OPTIONS_FOR_SYMBOL, OPTIONS_UNAVAILABLE, studyFeed } from './useOptionsStudies';

const btc = { providerId: 'binance', symbol: 'BTCUSDT' };
const demo = { providerId: 'demo', symbol: 'DEMO' };

describe('what an options study is fed', () => {
  it('fetches nothing for a chart with no options study', () => {
    expect(studyFeed(0, btc)).toEqual({ currency: null, note: null });
    expect(studyFeed(0, demo)).toEqual({ currency: null, note: null });
  });

  it('follows the chart symbol and notes one without options', () => {
    expect(studyFeed(2, btc)).toEqual({ currency: 'BTC', note: null });
    expect(studyFeed(1, demo)).toEqual({ currency: null, note: NO_OPTIONS_FOR_SYMBOL });
  });

  it('notes a failed fetch only while there are no figures', () => {
    expect(fetchNote({ data: null, error: 'Deribit answered 503' })).toBe(OPTIONS_UNAVAILABLE);
    expect(fetchNote({ data: null, error: null })).toBeNull();
    expect(fetchNote({ data: {} as never, error: null })).toBeNull();
  });
});

describe('legend rows of options studies', () => {
  const specs = [defaultIndicator('gex-profile'), { ...defaultIndicator('expected-move'), visible: false }, defaultIndicator('sma')];

  it('names the studies and puts the note on the shown ones alone', () => {
    const rows = priceLegendRows(specs, '1h', {}, NO_OPTIONS_FOR_SYMBOL);
    expect(rows.map((r) => [r.name, r.hidden, r.note])).toEqual([
      ['GEX Profile', false, NO_OPTIONS_FOR_SYMBOL],
      ['Expected Move', true, undefined],
      ['SMA 50', false, undefined],
    ]);
    expect(priceLegendRows(specs, '1h', {}).some((r) => r.note)).toBe(false);
  });
});
