import { describe, expect, it } from 'vitest';
import type { FootprintBar } from './footprint';
import {
  canScan,
  describeQuery,
  describeRule,
  extendBlocked,
  extendResult,
  extensionTimes,
  fmtHitTime,
  isDefaultQuery,
  largeDeltaDefault,
  MAX_HITS,
  matchBar,
  newGroup,
  newRule,
  runScan,
  scanEdge,
  singleRuleQuery,
  timesWithin,
  type ClusterImbalanceRules,
  type ClusterQuery,
  type ClusterRule,
  type ExtendState,
  type ScanInput,
} from './clusterSearch';

const DIAGONAL: ClusterImbalanceRules = { method: 'diagonal', skipZero: true, minVolume: 0 };

/** A bar of rows of size 1, given as `[price, buy, sell]`; a footprint bar lists its highest row first. */
function barOf(...cells: [price: number, buy: number, sell: number][]): FootprintBar {
  const rows = [...cells].sort((a, b) => b[0] - a[0]).map(([price, buy, sell]) => ({ price, buy, sell, delta: buy - sell, trades: 1, slices: [] }));
  const buy = rows.reduce((n, r) => n + r.buy, 0);
  const sell = rows.reduce((n, r) => n + r.sell, 0);
  return { rows, buy, sell, volume: buy + sell, delta: buy - sell, trades: rows.length, poc: 0, maxSide: 0 };
}

const prices = (bar: FootprintBar, query: ClusterQuery, detection = DIAGONAL) => matchBar(60, bar, 1, query, detection).map((h) => h.price);
const found = (bar: FootprintBar, patch: Partial<ClusterRule>, detection = DIAGONAL) => prices(bar, singleRuleQuery(patch), detection);

describe('each condition and side', () => {
  const bar = barOf([100, 5, 1], [101, 2, 6], [102, 3, 3]);

  it('volume takes the side’s volume, or the total for either, the limit included', () => {
    expect(found(bar, { type: 'volume', minVolume: 5, side: 'buy' })).toEqual([100]);
    expect(found(bar, { type: 'volume', minVolume: 6, side: 'sell' })).toEqual([101]);
    expect(found(bar, { type: 'volume', minVolume: 8, side: 'any' })).toEqual([101]);
    expect(found(bar, { type: 'volume', minVolume: 6, side: 'any' })).toEqual([100, 101, 102]);
    // A sum of floats just short of the limit still reaches it.
    expect(found(barOf([1, 0.1 + 0.7, 0]), { type: 'volume', minVolume: 0.8, side: 'buy' })).toEqual([1]);
  });

  it('delta needs the sign of its side, or either', () => {
    expect(found(bar, { type: 'delta', minDelta: 4, side: 'buy' })).toEqual([100]);
    expect(found(bar, { type: 'delta', minDelta: 4, side: 'sell' })).toEqual([101]);
    expect(found(bar, { type: 'delta', minDelta: 4, side: 'any' })).toEqual([100, 101]);
    expect(found(bar, { type: 'delta', minDelta: 4.1, side: 'any' })).toEqual([]);
  });

  /* Diagonal: 101 buys 9 over 3 sold below, 100 sells 8 over 2 bought above. */
  const lopsided = barOf([100, 1, 8], [101, 9, 3], [102, 2, 1]);

  it('imbalance takes the rule’s ratio', () => {
    expect(found(lopsided, { type: 'imbalance', ratio: 1.5, side: 'buy' })).toEqual([]);
    expect(found(barOf([100, 1, 3], [101, 9, 1]), { type: 'imbalance', ratio: 3, side: 'buy' })).toEqual([101]);
    expect(found(barOf([100, 1, 3], [101, 9, 1]), { type: 'imbalance', ratio: 3.1, side: 'buy' })).toEqual([]);
    expect(found(barOf([100, 1, 8], [101, 2, 3]), { type: 'imbalance', ratio: 4, side: 'sell' })).toEqual([100]);
    expect(found(barOf([100, 1, 8], [101, 2, 1], [102, 9, 1]), { type: 'imbalance', ratio: 3, side: 'any' })).toEqual([100, 102]);
  });

  it('imbalance takes method, skip zero and minimum volume from the footprint’s settings', () => {
    const one = barOf([100, 9, 2], [101, 6, 0]);
    expect(found(one, { type: 'imbalance', ratio: 3, side: 'buy' }, { ...DIAGONAL, method: 'horizontal' })).toEqual([100]);
    expect(found(one, { type: 'imbalance', ratio: 3, side: 'buy' }, { method: 'horizontal', skipZero: false, minVolume: 0 })).toEqual([100, 101]);
    expect(found(one, { type: 'imbalance', ratio: 3, side: 'buy' }, { method: 'horizontal', skipZero: false, minVolume: 7 })).toEqual([100]);
  });

  it('stacked imbalances need a run of at least the rule’s rows, of one side', () => {
    const horizontal: ClusterImbalanceRules = { method: 'horizontal', skipZero: true, minVolume: 0 };
    const runs = barOf([100, 9, 1], [101, 9, 1], [102, 9, 1], [103, 1, 9], [104, 1, 9], [106, 9, 1]);
    const stacked = (side: ClusterRule['side'], minStack: number) => found(runs, { type: 'stacked', ratio: 3, minStack, side }, horizontal);
    expect(stacked('buy', 3)).toEqual([100, 101, 102]);
    expect(stacked('buy', 4)).toEqual([]);
    expect(stacked('sell', 2)).toEqual([103, 104]);
    expect(stacked('sell', 3)).toEqual([]);
    expect(stacked('any', 2)).toEqual([100, 101, 102, 103, 104]);
    expect(stacked('any', 1)).toEqual([100, 101, 102, 103, 104, 106]);
  });

  it('unfinished auction is the top row for buy, the bottom for sell', () => {
    expect(found(bar, { type: 'auction', side: 'buy' })).toEqual([102]);
    expect(found(bar, { type: 'auction', side: 'sell' })).toEqual([100]);
    expect(found(bar, { type: 'auction', side: 'any' })).toEqual([100, 102]);
    expect(found(barOf([100, 5, 0], [101, 1, 1]), { type: 'auction', side: 'any' })).toEqual([101]);
  });

  it('names a hit by the rule and the side that matched', () => {
    expect(matchBar(60, bar, 1, singleRuleQuery({ type: 'delta', minDelta: 4 }), DIAGONAL)).toEqual([
      { time: 60, price: 100, rowSize: 1, label: 'Delta ≥ 4 (Buy)' },
      { time: 60, price: 101, rowSize: 1, label: 'Delta ≤ -4 (Sell)' },
    ]);
  });
});

describe('grouping', () => {
  const bar = barOf([100, 10, 0], [101, 10, 8], [102, 1, 8]);
  const buy = newRule({ type: 'volume', side: 'buy', minVolume: 10 });
  const sell = newRule({ type: 'volume', side: 'sell', minVolume: 8 });
  const none = newRule({ type: 'volume', minVolume: 1000 });
  const all = newRule({ type: 'volume', minVolume: 1 });

  it('takes AND and OR within a group', () => {
    expect(prices(bar, { mode: 'and', groups: [newGroup([buy, sell])] })).toEqual([101]);
    expect(prices(bar, { mode: 'and', groups: [{ ...newGroup([buy, sell]), mode: 'or' }] })).toEqual([100, 101, 102]);
  });

  it('takes AND and OR between groups, mixed with the groups’ own', () => {
    const either = { ...newGroup([sell, none]), mode: 'or' as const };
    expect(prices(bar, { mode: 'and', groups: [newGroup([buy]), either] })).toEqual([101]);
    expect(prices(bar, { mode: 'or', groups: [newGroup([buy]), either] })).toEqual([100, 101, 102]);
    expect(prices(bar, { mode: 'or', groups: [newGroup([buy, none]), newGroup([all, sell])] })).toEqual([101, 102]);
  });

  it('names every rule of a group that was met, and none of one that was not', () => {
    const [hit] = matchBar(60, bar, 1, { mode: 'or', groups: [newGroup([buy, sell]), newGroup([all, none])] }, DIAGONAL);
    expect(hit.label).toBe('Volume ≥ 10 (Buy), Volume ≥ 8 (Sell)');
  });

  it('ignores an empty group, and cannot scan an empty query', () => {
    expect(prices(bar, { mode: 'and', groups: [newGroup([buy]), newGroup([])] })).toEqual([100, 101]);
    expect(canScan({ mode: 'and', groups: [] })).toBe(false);
    expect(canScan({ mode: 'and', groups: [newGroup([])] })).toBe(false);
    expect(prices(bar, { mode: 'and', groups: [] })).toEqual([]);
    expect(canScan(singleRuleQuery())).toBe(true);
  });

  it('knows the query a new search starts with', () => {
    expect(isDefaultQuery(singleRuleQuery())).toBe(true);
    expect(isDefaultQuery(singleRuleQuery({ side: 'buy' }))).toBe(false);
    expect(isDefaultQuery({ mode: 'and', groups: [newGroup(), newGroup()] })).toBe(false);
    expect(isDefaultQuery({ mode: 'and', groups: [] })).toBe(false);
  });
});

describe('the words', () => {
  it('writes out the query as the stills do', () => {
    expect(describeQuery(singleRuleQuery(), 'loaded')).toBe('Find bars in the loaded range where 3 or more consecutive imbalances formed on one side.');
    expect(describeQuery(singleRuleQuery({ side: 'buy' }), 'loaded')).toBe('Find bars in the loaded range where 3 or more consecutive buy imbalances formed.');
    expect(describeQuery(singleRuleQuery({ side: 'sell' }), 'visible')).toBe('Find bars in the visible range where 3 or more consecutive sell imbalances formed.');
    const three = '3 or more consecutive imbalances formed on one side';
    expect(describeQuery({ mode: 'and', groups: [newGroup([newRule(), newRule(), newRule()]), newGroup()] }, 'loaded')).toBe(
      `Find bars in the loaded range where (${three} AND ${three} AND ${three}) AND ${three}.`,
    );
    expect(describeQuery({ mode: 'or', groups: [{ ...newGroup([newRule({ type: 'auction', side: 'buy' }), newRule({ type: 'delta', minDelta: 5 })]), mode: 'or' }] }, 'loaded')).toBe(
      'Find bars in the loaded range where the top of the bar was left unfinished OR delta reached 5 or more either way.',
    );
    expect(describeQuery({ mode: 'and', groups: [] }, 'loaded')).toBe('Add a rule to describe the cells to find.');
  });

  it('names a rule', () => {
    expect(describeRule(newRule({ side: 'buy' }))).toBe('Stacked imbalances ≥ 3 (Buy)');
    expect(describeRule(newRule({ type: 'volume', minVolume: 2.5 }))).toBe('Volume ≥ 2.5');
    expect(describeRule(newRule({ type: 'imbalance', side: 'sell' }))).toBe('Imbalance ≥ 3x (Sell)');
    expect(describeRule(newRule({ type: 'auction' }))).toBe('Unfinished auction');
  });

  it('dates a hit in the given zone', () => {
    expect(fmtHitTime(Date.UTC(2025, 11, 6, 13) / 1000, 'UTC')).toBe('Dec 6, 13:00');
    expect(fmtHitTime(Date.UTC(2025, 11, 6, 13) / 1000, 'Asia/Tokyo')).toBe('Dec 6, 22:00');
  });
});

it('large delta is near the 99th percentile of the cells’ |delta|, to two figures', () => {
  const bars = [barOf(...Array.from({ length: 200 }, (_, i): [number, number, number] => [i, 0, (i + 1) * 1.037]))];
  expect(largeDeltaDefault(bars)).toBe(210);
  expect(largeDeltaDefault([barOf([1, 2, 2])])).toBeNull();
  expect(largeDeltaDefault([])).toBeNull();
});

describe('scanning', () => {
  const times = Array.from({ length: 20 }, (_, i) => (i + 1) * 60);
  const input = (patch: Partial<ScanInput> = {}): ScanInput => ({
    times,
    barAt: () => barOf([100, 5, 0], [101, 5, 0]),
    rowSize: 1,
    query: singleRuleQuery({ type: 'volume', minVolume: 1 }),
    detection: DIAGONAL,
    ...patch,
  });
  const run = (patch: Partial<ScanInput> = {}) => runScan(input(patch), { signal: new AbortController().signal });

  it('lists hits by time, then price, and counts the bars that hold trades', async () => {
    const result = await run({ barAt: (t) => (t <= 120 ? barOf([101, 5, 0], [100, 5, 0]) : null) });
    expect(result).toMatchObject({ scanned: 2, capped: false });
    expect(result!.hits.map((h) => [h.time, h.price])).toEqual([
      [60, 100],
      [60, 101],
      [120, 100],
      [120, 101],
    ]);
  });

  it('keeps the first hits up to the cap, and goes on counting bars', async () => {
    const wide = barOf(...Array.from({ length: 300 }, (_, i): [number, number, number] => [i, 5, 0]));
    const result = await run({ barAt: () => wide });
    expect(result!.hits).toHaveLength(MAX_HITS);
    expect(result).toMatchObject({ scanned: 20, capped: true });
    expect(result!.hits[0]).toMatchObject({ time: 60, price: 0 });
  });

  it('scans only the times given: the visible ones, or all', async () => {
    const visible = timesWithin(times, { from: 120, to: 240 });
    expect(visible).toEqual([120, 180, 240]);
    expect((await run({ times: visible }))!.scanned).toBe(3);
    expect(timesWithin(times, null)).toEqual([]);
    expect((await run())!.scanned).toBe(20);
  });

  /** A clock a millisecond further at every bar, and the bars scanned before each yield. */
  function sliced(sliceMs: number, onYield: (yields: number) => void = () => undefined) {
    let clock = 0;
    let bars = 0;
    const atYield: number[] = [];
    const abort = new AbortController();
    const promise = runScan(
      input({
        barAt: () => {
          clock++;
          bars++;
          return barOf([100, 5, 0]);
        },
      }),
      {
        signal: abort.signal,
        sliceMs,
        now: () => clock,
        yieldFn: async () => {
          atYield.push(bars);
          onYield(atYield.length);
        },
      },
    );
    return { promise, abort, atYield, bars: () => bars };
  }

  it('works in slices no longer than the given time', async () => {
    const scan = sliced(4);
    expect((await scan.promise)!.scanned).toBe(20);
    expect(scan.atYield).toEqual([0, 4, 8, 12, 16]);
  });

  it('cancelled mid-scan, stops before the next slice and has no result', async () => {
    let cancel: () => void = () => undefined;
    const scan = sliced(4, (yields) => yields === 2 && cancel());
    cancel = () => scan.abort.abort();
    expect(await scan.promise).toBeNull();
    expect(scan.bars()).toBe(4);
  });
});

describe('extending', () => {
  it('scans the bars older than the last scan’s oldest, and that one again only when it was partly filled', () => {
    expect(extensionTimes([60, 120, 180, 240], 180, false)).toEqual([60, 120]);
    expect(extensionTimes([60, 120, 180, 240], 180, true)).toEqual([60, 120, 180]);
    expect(extensionTimes([60, 120], null, false)).toEqual([60, 120]);
  });

  it('leaves out the bars a visible range scan had off screen: only newly covered ones are new', () => {
    const edge = scanEdge([120, 180, 240], [240], 100_000);
    expect(edge).toEqual({ oldest: 120, partly: false, counted: false });
    expect(extensionTimes([60, 120, 180, 240], edge.oldest, edge.partly)).toEqual([60]);
    expect(scanEdge([120, 180], [120, 180], 150_000)).toEqual({ oldest: 120, partly: true, counted: true });
    expect(scanEdge([], [], null)).toEqual({ oldest: null, partly: false, counted: false });
  });

  it('puts the older hits first and counts a bar scanned again once', () => {
    const hit = (time: number, price: number) => ({ time, price, rowSize: 1, label: 'x' });
    const before = { hits: [hit(180, 1), hit(240, 1)], scanned: 2, capped: false };
    const older = { hits: [hit(120, 1), hit(180, 1), hit(180, 2)], scanned: 2, capped: false };
    expect(extendResult(before, older, 180)).toEqual({ hits: [hit(120, 1), hit(180, 1), hit(180, 2), hit(240, 1)], scanned: 3, capped: false });
    expect(extendResult(before, { hits: [hit(120, 1)], scanned: 1, capped: false }, null)).toEqual({ hits: [hit(120, 1), hit(180, 1), hit(240, 1)], scanned: 3, capped: false });
  });
});

describe('what stops an extension', () => {
  const open: ExtendState = { fixed: false, historyStart: false, atCap: false, oldestCandle: 100, footprintBars: 500, history: { status: 'done', coveredFrom: 100_000 } };
  const why = (patch: Partial<ExtendState>) => extendBlocked({ ...open, ...patch });

  it('is nothing while the chart can page and the history can reach', () => {
    expect(why({})).toBeNull();
    expect(why({ history: { status: 'loading', backTo: null } })).toBeNull();
    expect(why({ history: { status: 'partial', coveredFrom: 200_000, reason: 'limit' } })).toBeNull();
  });

  it('is the exchange’s depth once the oldest bar is past it, a full footprint, or a chart that cannot page', () => {
    expect(why({ history: { status: 'done', coveredFrom: 100_001 } })).toBe('The exchange serves no older trades.');
    expect(why({ history: { status: 'partial', coveredFrom: 1, reason: 'full', full: true } })).toBe('The footprint holds as many trades as it can.');
    expect(why({ footprintBars: 2000 })).toBe('The footprint holds as many trades as it can.');
    expect(why({ history: { status: 'unavailable' } })).toMatch(/no trade history/);
    expect(why({ fixed: true })).toMatch(/cannot load older bars/);
    expect(why({ historyStart: true })).toBe('There are no older bars to load.');
    expect(why({ atCap: true })).toBe('The chart holds as many bars as it can.');
  });
});
