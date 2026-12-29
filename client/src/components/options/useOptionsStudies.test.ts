import { describe, expect, it } from 'vitest';
import { defaultIndicator } from '../../lib/indicatorCompute';
import { optionsStudies } from '../../lib/optionsStudies';
import { priceLegendRows } from '../../lib/paneLegend';
import { fetchNote, historyNote, NO_OPTIONS_FOR_SYMBOL, NO_OPTIONS_HISTORY, OPTIONS_UNAVAILABLE, ownNotes, splitStudies, studyFeed } from './useOptionsStudies';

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

describe('the Options Heatmap’s feed', () => {
  const heatmap = optionsStudies([defaultIndicator('options-heatmap')]);
  const both = optionsStudies([defaultIndicator('options-heatmap'), defaultIndicator('gex-profile')]);
  const none = { data: null, error: null };
  const empty = { data: { rows: [] } as never, error: null };
  const failed = { data: null, error: 'HTTP 500' };

  it('polls no snapshot on a chart with only the heatmap, and no history with only snapshot studies', () => {
    expect(studyFeed(splitStudies(heatmap).live.length, btc).currency).toBeNull();
    expect(studyFeed(splitStudies(heatmap).heatmaps.length, btc).currency).toBe('BTC');
    const profile = splitStudies(optionsStudies([defaultIndicator('gex-profile')]));
    expect(studyFeed(profile.heatmaps.length, btc).currency).toBeNull();
    expect(studyFeed(splitStudies(heatmap).heatmaps.length, demo)).toEqual({ currency: null, note: NO_OPTIONS_FOR_SYMBOL });
  });

  it('notes a failed fetch and an empty history only while there are no rows', () => {
    expect(historyNote(none)).toBeNull();
    expect(historyNote(empty)).toBe(NO_OPTIONS_HISTORY);
    expect(historyNote(failed)).toBe(OPTIONS_UNAVAILABLE);
    expect(historyNote({ ...empty, error: 'HTTP 500' })).toBe(OPTIONS_UNAVAILABLE);
    expect(historyNote({ data: { rows: [{}] } as never, error: 'HTTP 500' })).toBeNull();
  });

  it('puts each feed’s note on the studies it feeds alone', () => {
    const [map, profile] = both;
    expect(ownNotes(both, failed, { data: { rows: [{}] } as never, error: null })).toEqual({ [profile.id]: OPTIONS_UNAVAILABLE });
    expect(ownNotes(both, none, empty)).toEqual({ [map.id]: NO_OPTIONS_HISTORY });
    const rows = priceLegendRows(both, '1h', {}, null, null, ownNotes(both, none, empty));
    expect(rows.map((r) => [r.name, r.note])).toEqual([['Options Heatmap', NO_OPTIONS_HISTORY], ['GEX Profile', undefined]]);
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
