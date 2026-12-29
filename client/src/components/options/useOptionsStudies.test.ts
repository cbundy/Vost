import { describe, expect, it } from 'vitest';
import { defaultIndicator } from '../../lib/indicatorCompute';
import { optionsStudies } from '../../lib/optionsStudies';
import { priceLegendRows } from '../../lib/paneLegend';
import { AWAITING_FLOW } from './flowByStrike';
import { NOT_ENOUGH_DVOL } from './ivRank';
import { dvolNote, dvolReaders, rankNote, rankStudies, exposureNote, fetchNote, historyNote, historyReaders, netFlowNote, NO_OPTIONS_FOR_SYMBOL, NO_OPTIONS_HISTORY, OPTIONS_UNAVAILABLE, ownNotes, snapshotReaders, splitStudies, studyFeed, volHistoryNote } from './useOptionsStudies';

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
    expect(ownNotes(both, failed, { data: { rows: [{}] } as never, error: null }, 'UTC')).toEqual({ [profile.id]: OPTIONS_UNAVAILABLE });
    expect(ownNotes(both, none, empty, 'UTC')).toEqual({ [map.id]: NO_OPTIONS_HISTORY });
    const rows = priceLegendRows(both, '1h', {}, null, null, ownNotes(both, none, empty, 'UTC'));
    expect(rows.map((r) => [r.name, r.note])).toEqual([['Options Heatmap', NO_OPTIONS_HISTORY], ['GEX Profile', undefined]]);
  });
});

describe('Exposure History’s feed', () => {
  const exposure = defaultIndicator('exposure-history');
  const heatmap = defaultIndicator('options-heatmap');
  const none = { data: null, error: null };
  const empty = { data: { rows: [] } as never, error: null };

  it('reads the history with the heatmap: one feed for both', () => {
    expect(historyReaders([exposure])).toBe(1);
    expect(historyReaders([exposure, heatmap, defaultIndicator('gex-profile')])).toBe(2);
    expect(historyReaders([defaultIndicator('rsi')])).toBe(0);
    expect(studyFeed(historyReaders([exposure]), btc).currency).toBe('BTC');
    expect(splitStudies(optionsStudies([exposure]))).toEqual({ live: [], heatmaps: [] });
  });

  it('notes its pane as the heatmap is noted, and only while it is drawn', () => {
    expect(exposureNote([exposure], null, none)).toBeNull();
    expect(exposureNote([exposure], null, empty)).toBe(NO_OPTIONS_HISTORY);
    expect(exposureNote([exposure], null, { data: null, error: 'HTTP 500' })).toBe(OPTIONS_UNAVAILABLE);
    expect(exposureNote([exposure], NO_OPTIONS_FOR_SYMBOL, none)).toBe(NO_OPTIONS_FOR_SYMBOL);
    expect(exposureNote([heatmap], null, empty)).toBeNull();
  });
});

describe('the volatility history studies’ feed', () => {
  const iv = defaultIndicator('implied-volatility');
  const rr = defaultIndicator('risk-reversal-skew');
  const none = { data: null, error: null };
  const answered = (rows: unknown[]) => ({ data: { rows } as never, error: null });

  it('reads the history, one feed with the other history studies', () => {
    expect(historyReaders([iv, rr])).toBe(2);
    expect(historyReaders([iv, rr, defaultIndicator('exposure-history'), defaultIndicator('options-heatmap')])).toBe(4);
    expect(snapshotReaders([iv, rr])).toBe(0);
    expect(splitStudies(optionsStudies([iv, rr]))).toEqual({ live: [], heatmaps: [] });
  });

  it('notes no history yet when no row carries the study’s own figure', () => {
    const upgraded = answered([{ atmIv: null, rr25: null }, { atmIv: null, rr25: null }]);
    expect(volHistoryNote('implied-volatility', [iv], null, upgraded)).toBe(NO_OPTIONS_HISTORY);
    const onlyIv = answered([{ atmIv: null, rr25: null }, { atmIv: 0.5, rr25: null }]);
    expect(volHistoryNote('implied-volatility', [iv, rr], null, onlyIv)).toBeNull();
    expect(volHistoryNote('risk-reversal-skew', [iv, rr], null, onlyIv)).toBe(NO_OPTIONS_HISTORY);
    expect(volHistoryNote('risk-reversal-skew', [rr], null, answered([{ atmIv: null, rr25: 0 }]))).toBeNull();
  });

  it('notes the symbol and a failed fetch, and only while drawn', () => {
    expect(volHistoryNote('implied-volatility', [iv], null, none)).toBeNull();
    expect(volHistoryNote('implied-volatility', [iv], null, answered([]))).toBe(NO_OPTIONS_HISTORY);
    expect(volHistoryNote('implied-volatility', [iv], null, { data: null, error: 'HTTP 500' })).toBe(OPTIONS_UNAVAILABLE);
    expect(volHistoryNote('implied-volatility', [iv], NO_OPTIONS_FOR_SYMBOL, none)).toBe(NO_OPTIONS_FOR_SYMBOL);
    expect(volHistoryNote('implied-volatility', [rr], null, answered([]))).toBeNull();
  });
});

describe('the flow studies’ feed', () => {
  const strike = defaultIndicator('flow-by-strike');
  const net = defaultIndicator('net-flow');
  const none = { data: null, error: null };
  const failed = { data: null, error: 'HTTP 500' };
  const snapshot = (contracts: unknown[], minutes: unknown[]) => ({ data: { flow: { contracts, minutes } } as never, error: null });
  const history = { data: null, error: null };

  it('starts the snapshot feed for Net Flow alone, and for Flow by Strike', () => {
    expect(snapshotReaders([net])).toBe(1);
    expect(snapshotReaders([strike, net])).toBe(2);
    expect(snapshotReaders([defaultIndicator('options-heatmap'), defaultIndicator('rsi')])).toBe(0);
    expect(studyFeed(snapshotReaders([net]), btc).currency).toBe('BTC');
    expect(historyReaders([strike, net])).toBe(0);
  });

  it('notes on Flow by Strike that trades are awaited: no snapshot, or no contract traded', () => {
    const studies = optionsStudies([strike]);
    expect(ownNotes(studies, none, history, 'UTC')).toEqual({ [strike.id]: AWAITING_FLOW });
    expect(ownNotes(studies, snapshot([], []), history, 'UTC')).toEqual({ [strike.id]: AWAITING_FLOW });
    expect(ownNotes(studies, snapshot([{}], []), history, 'UTC')).toEqual({});
    expect(ownNotes(studies, failed, history, 'UTC')).toEqual({ [strike.id]: OPTIONS_UNAVAILABLE });
  });

  it('notes on Strike Lanes since when they are drawn, in the chart’s zone, or that trades are awaited', () => {
    const lanes = defaultIndicator('strike-lanes');
    const studies = optionsStudies([lanes]);
    const traded = (strikeMinutes: unknown[]) => ({ data: { flow: { from: Date.UTC(2026, 11, 28, 10), strikeMinutes } } as never, error: null });
    expect(ownNotes(studies, traded([[0, 90, 1, 0]]), history, 'Asia/Tokyo')).toEqual({ [lanes.id]: 'Lanes from 28 Dec 2026, 19:00' });
    expect(ownNotes(studies, traded([]), history, 'UTC')).toEqual({ [lanes.id]: AWAITING_FLOW });
    expect(ownNotes(studies, none, history, 'UTC')).toEqual({ [lanes.id]: AWAITING_FLOW });
    expect(ownNotes(studies, failed, history, 'UTC')).toEqual({ [lanes.id]: OPTIONS_UNAVAILABLE });
  });

  it('notes the Net Flow pane likewise, the symbol and fetch notes first', () => {
    expect(netFlowNote([net], null, none)).toBe(AWAITING_FLOW);
    expect(netFlowNote([net], null, snapshot([{}], []))).toBe(AWAITING_FLOW);
    expect(netFlowNote([net], null, snapshot([], [[0, 1, 1]]))).toBeNull();
    expect(netFlowNote([net], null, failed)).toBe(OPTIONS_UNAVAILABLE);
    expect(netFlowNote([net], NO_OPTIONS_FOR_SYMBOL, none)).toBe(NO_OPTIONS_FOR_SYMBOL);
    expect(netFlowNote([strike], null, none)).toBeNull();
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

describe('the DVOL studies’ feed', () => {
  const dvol = defaultIndicator('dvol');
  const rank = defaultIndicator('iv-rank');
  const none = { data: null, error: null };
  const failed = { data: null, error: 'HTTP 502' };
  const closes = (...values: number[]) => ({ data: { rows: values.map((v, i) => [i, v]) } as never, error: null });

  it('reads no snapshot and no recorded history', () => {
    expect(snapshotReaders([dvol, rank])).toBe(0);
    expect(historyReaders([dvol, rank])).toBe(0);
    expect([dvolReaders([dvol, rank]), rankStudies(optionsStudies([dvol, rank])).length]).toEqual([1, 1]);
  });

  it('notes the DVOL pane: no options for the symbol, or a failed fetch with nothing drawn', () => {
    expect(dvolNote([dvol], NO_OPTIONS_FOR_SYMBOL, none)).toBe(NO_OPTIONS_FOR_SYMBOL);
    expect(dvolNote([dvol], null, none)).toBeNull();
    expect(dvolNote([dvol], null, failed)).toBe(OPTIONS_UNAVAILABLE);
    expect(dvolNote([dvol], null, { ...closes(50), error: 'HTTP 502' })).toBeNull();
    expect(dvolNote([rank], null, failed)).toBeNull();
  });

  it('notes on IV Rank a failed fetch, or a year with no range', () => {
    expect(rankNote(none)).toBeNull();
    expect(rankNote(failed)).toBe(OPTIONS_UNAVAILABLE);
    expect(rankNote(closes())).toBe(NOT_ENOUGH_DVOL);
    expect(rankNote(closes(55, 55))).toBe(NOT_ENOUGH_DVOL);
    expect(rankNote(closes(40, 60))).toBeNull();
  });

  it('puts IV Rank’s note on it alone, and the other feeds’ notes not on it', () => {
    const studies = optionsStudies([rank, defaultIndicator('gex-profile')]);
    const [mine, profile] = studies;
    const history = { data: null, error: null };
    expect(ownNotes(studies, failed, history, 'UTC', closes(55))).toEqual({ [profile.id]: OPTIONS_UNAVAILABLE, [mine.id]: NOT_ENOUGH_DVOL });
    expect(ownNotes(studies, failed, history, 'UTC', closes(40, 60))).toEqual({ [profile.id]: OPTIONS_UNAVAILABLE });
  });
});
