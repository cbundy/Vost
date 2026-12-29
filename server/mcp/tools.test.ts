import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Alert } from '../../shared/alerts.ts';
import { MAX_BARS } from '../../shared/market.ts';
import { PROVIDER_CATALOG } from '../../shared/providerCatalog.ts';
import { queryApi } from '../api.ts';
import { RUN_WAIT_MS } from './actions.ts';
import { fakeStatus, fakeToolDeps, kline } from './testing.ts';
import { boundResult, DEFAULT_BARS, runTool, TOOLS, type ToolDeps } from './tools.ts';

let world: ReturnType<typeof fakeToolDeps>;
let logged: string[];

beforeEach(() => {
  world = fakeToolDeps();
  logged = [];
});

async function run(name: string, args: Record<string, unknown> = {}, deps: ToolDeps = world.deps): Promise<{ isError: boolean; text: string; data: any }> {
  const out = await runTool(TOOLS.find((t) => t.name === name)!, deps, args, (line) => logged.push(line));
  return { ...out, data: out.isError ? undefined : JSON.parse(out.text) };
}

it('offers the read tools, each only reading, and the eleven actions', () => {
  const reading = ['list_providers', 'search_symbols', 'get_history', 'get_market_lists', 'list_alerts', 'list_watchlists', 'get_status', 'list_jobs', 'get_job', 'list_strategies'];
  const trading = ['place_paper_order', 'modify_paper_order', 'cancel_paper_order', 'flatten_paper_position'];
  const acting = ['run_backtest', 'create_alert', 'edit_alert', 'delete_alert', 'create_watchlist', 'add_to_watchlist', 'remove_from_watchlist'];
  expect(TOOLS.map((t) => t.name)).toEqual([...reading, ...acting, 'get_paper_account', ...trading]);
  expect(TOOLS.filter((t) => t.readOnly).map((t) => t.name)).toEqual([...reading, 'get_paper_account']);
  expect(TOOLS.filter((t) => t.destructive).map((t) => t.name)).toEqual(['delete_alert', 'remove_from_watchlist', 'cancel_paper_order', 'flatten_paper_position']);
  expect(TOOLS.every((t) => t.description && t.inputSchema.type === 'object')).toBe(true);
});

describe('market data', () => {
  it('list_providers returns the catalog', async () => {
    expect((await run('list_providers')).data.providers).toEqual(PROVIDER_CATALOG);
  });

  it('search_symbols asks the provider', async () => {
    world.world.upstream = () => ({ symbols: ['BTC', 'ETH'].map((b) => ({ symbol: `${b}USDT`, status: 'TRADING', baseAsset: b, quoteAsset: 'USDT' })) });
    const out = await run('search_symbols', { provider: 'binance', query: 'eth' });
    expect(out.data.symbols.map((s: { symbol: string }) => s.symbol)).toEqual(['ETHUSDT']);
  });

  it('get_history returns compact rows and reports the outcome like the REST API', async () => {
    const onOutcome = vi.fn();
    world.deps.api.onOutcome = onOutcome;
    world.world.upstream = () => [kline(0), kline(3_600_000)];
    const out = await run('get_history', { provider: 'binance', symbol: ' btcusdt ', timeframe: '1h', bars: 2 });
    expect(out.data).toEqual({
      provider: 'binance',
      symbol: 'btcusdt',
      timeframe: '1h',
      columns: ['time', 'open', 'high', 'low', 'close', 'volume'],
      rows: [[0, 1, 3, 0.5, 2, 9], [3600, 1, 3, 0.5, 2, 9]],
    });
    expect(onOutcome).toHaveBeenCalledWith('binance', 'history', expect.objectContaining({ ok: true }));
  });

  it(`get_history asks for ${DEFAULT_BARS} bars by default and at most ${MAX_BARS}`, async () => {
    const asked: string[] = [];
    const onOutcome = vi.fn();
    world.deps.api.onOutcome = onOutcome;
    world.world.upstream = (u) => {
      asked.push(u.searchParams.get('limit')!);
      return [kline(0)];
    };
    await run('get_history', { provider: 'binance', symbol: 'BTCUSDT', timeframe: '1h' });
    expect(asked).toEqual([String(DEFAULT_BARS)]);
    // Above the limit is cut to it, where the REST API would refuse it; Binance then pages by 1000.
    const out = await run('get_history', { provider: 'binance', symbol: 'BTCUSDT', timeframe: '1h', bars: MAX_BARS + 5 });
    expect(out.isError).toBe(false);
    expect(asked[1]).toBe('1000');
  });

  it('get_history reads a from/to range', async () => {
    world.world.upstream = () => [kline(0), kline(3_600_000), kline(7_200_000)];
    const out = await run('get_history', { provider: 'binance', symbol: 'BTCUSDT', timeframe: '1h', from: 3600, to: 7200 });
    expect(out.data.rows.map((r: number[]) => r[0])).toEqual([3600, 7200]);
    expect(world.urls[0]).toContain('endTime=7200999');
  });

  it.each([
    [{ symbol: 'A', timeframe: '1h' }, { symbol: 'A', timeframe: '1h' }],
    [{ provider: 'nope', symbol: 'A', timeframe: '1h' }, { provider: 'nope', symbol: 'A', timeframe: '1h' }],
    [{ provider: 'binance', timeframe: '1h' }, { provider: 'binance', timeframe: '1h' }],
    [{ provider: 'binance', symbol: 'A', timeframe: '120m' }, { provider: 'binance', symbol: 'A', timeframe: '120m' }],
    [{ provider: 'binance', symbol: 'A', timeframe: '1h', bars: 0 }, { provider: 'binance', symbol: 'A', timeframe: '1h', bars: '0' }],
    [{ provider: 'binance', symbol: 'A', timeframe: '1h', from: 'yesterday' }, { provider: 'binance', symbol: 'A', timeframe: '1h', from: 'yesterday' }],
  ] as Array<[Record<string, unknown>, Record<string, string>]>)('get_history refuses %j with the REST message', async (args, params) => {
    const rest = await queryApi(world.deps.api, '/api/history', { bars: '300', ...params }).then(() => '', (e: Error) => e.message);
    expect(rest).not.toBe('');
    expect(await run('get_history', args)).toMatchObject({ isError: true, text: rest });
  });

  it('refuses an argument of the wrong type', async () => {
    expect(await run('get_history', { provider: ['binance'] })).toMatchObject({ isError: true, text: 'provider must be a string' });
  });

  it('reports an upstream failure as an error result and logs it', async () => {
    world.world.upstream = () => new Response('down', { status: 500 });
    const out = await run('get_history', { provider: 'binance', symbol: 'BTCUSDT', timeframe: '1h' });
    expect(out.isError).toBe(true);
    expect(out.text).toContain('HTTP 500');
    expect(logged[0]).toMatch(/^\[mcp\] get_history: /);
  });

  it('get_market_lists returns what /api/market-lists does', async () => {
    const lists = [{ id: 'top', name: 'Top', items: [] }];
    world.deps.api.marketLists = { get: async () => lists } as never;
    expect((await run('get_market_lists')).data).toEqual({ lists });
  });

  it('hides the detail of an unexpected failure', async () => {
    world.deps.api.marketLists = { get: async () => Promise.reject(new Error('secret path')) } as never;
    expect(await run('get_market_lists')).toMatchObject({ isError: true, text: 'Internal server error' });
    expect(logged[0]).toContain('secret path');
  });
});

describe('what Vost keeps', () => {
  it('list_alerts returns the stored alerts', async () => {
    world.world.alerts = [{ id: 'a', provider: 'binance', symbol: 'BTCUSDT', level: 1 } as unknown as Alert];
    expect((await run('list_alerts')).data).toEqual({ alerts: world.world.alerts });
  });

  it('list_watchlists is empty when nothing is saved, else the saved lists', async () => {
    expect((await run('list_watchlists')).data).toEqual({ lists: [], tags: [] });
    const saved = { version: 1, activeListId: 'x', lists: [{ id: 'x', name: 'Default', sections: [] }], tags: [] };
    world.world.settings['watchlists.v1'] = saved;
    expect((await run('list_watchlists')).data).toEqual(saved);
  });

  it('get_status returns the status response', async () => {
    expect((await run('get_status')).data).toEqual(fakeStatus);
  });
});

describe('jobs', () => {
  const job = { id: 'j1', kind: 'run' as const, scope: 's', state: 'done' as const, progress: 1, created: 1 };
  const trades = Array.from({ length: 500 }, (_, i) => ({ id: i, pnl: 1 }));
  const perBar = Array.from({ length: 5000 }, (_, i) => ({ time: i, equity: 1 }));
  const result = { type: 'result', result: { metrics: { totalReturnPct: 12, trades: 500, maxDrawdownBars: 7 }, trades, equity: perBar, buyHold: perBar.map(() => 1), signals: perBar, candles: perBar } };

  it('list_jobs returns the summaries without results', async () => {
    world.world.jobs = [{ ...job, result }];
    expect((await run('list_jobs')).data).toEqual({ jobs: [job] });
  });

  it('get_job keeps the metrics, drops per-bar series and cuts long lists', async () => {
    world.world.jobs = [{ ...job, result }];
    const { data, text } = await run('get_job', { id: 'j1' });
    expect(data).toMatchObject(job);
    expect(data.result.result.metrics).toEqual({ totalReturnPct: 12, trades: 500, maxDrawdownBars: 7 });
    expect(data.result.result.trades).toHaveLength(20);
    expect(Object.keys(data.result.result)).toEqual(['metrics', 'trades']);
    expect(data.shortened).toContain('result.result.trades: first 20 of 500');
    expect(data.shortened).toContain('result.result.candles: 5000 entries left out');
    expect(text.length).toBeLessThan(5000);
  });

  it('get_job answers the summary alone when there is no result, and refuses an unknown id like the REST API', async () => {
    world.world.jobs = [{ ...job, state: 'running' as never }];
    expect((await run('get_job', { id: 'j1' })).data).toEqual({ ...job, state: 'running' });
    expect(await run('get_job', { id: 'zz' })).toMatchObject({ isError: true, text: 'No job zz' });
    expect(await run('get_job')).toMatchObject({ isError: true, text: 'Missing id' });
  });

  it('cuts harder when 20 items of a list are still too much, and gives up on a result that never fits', () => {
    const wide = { rows: Array.from({ length: 50 }, () => ({ params: Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`p${i}`, i])) })) };
    const cut = boundResult(wide);
    expect((cut.result as typeof wide).rows).toHaveLength(5);
    expect(cut.shortened).toEqual(['result.rows: first 5 of 50']);
    const huge = Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`k${i}`, 'some value']));
    expect(boundResult(huge)).toEqual({ shortened: ['result: too large to return; open it in Vost'] });
    expect(boundResult({ source: 'x'.repeat(10_000) }).result).toEqual({ source: `${'x'.repeat(500)}… (10000 characters)` });
  });
});

describe('run_backtest', () => {
  const ARGS = { provider: 'binance', symbol: 'BTCUSDT', timeframe: '1h', strategyId: 'sma_cross', params: { fast: 5 } };
  const final = { type: 'result', result: { metrics: { totalReturnPct: 3 }, trades: Array.from({ length: 50 }, (_, i) => ({ id: i })), equity: [{ time: 1 }] } };
  let asked: URL[];

  beforeEach(() => {
    asked = [];
    world.world.upstream = (u) => {
      asked.push(u);
      return [kline(0), kline(3_600_000), kline(7_200_000)];
    };
  });
  afterEach(() => void vi.useRealTimers());

  const done = (): void => {
    world.world.onJob = (id) => queueMicrotask(() => world.world.updateJob(id, { state: 'done', progress: 1, result: final }));
  };

  it('posts a run job with the fetched candles and returns the trimmed result', async () => {
    done();
    const out = await run('run_backtest', ARGS);
    expect(out.isError).toBe(false);
    expect(asked[0].searchParams.get('limit')).toBe('1000'); // 2000 bars by default, which Binance pages by 1000
    expect(world.world.created).toEqual([
      {
        kind: 'run',
        scope: 'mcp',
        request: {
          type: 'run',
          candles: [0, 3600, 7200].map((time) => ({ time, open: 1, high: 3, low: 0.5, close: 2, volume: 9 })),
          config: { strategyId: 'sma_cross', params: { fast: 5, slow: 30, direction: 1 }, initialCapital: 10000, positionSizePct: 100, feeBps: 10, slippageBps: 5, allowShort: false, stopLossPct: null, takeProfitPct: null },
        },
      },
    ]);
    expect(out.data.job).toMatchObject({ id: 'job-1', state: 'done', scope: 'mcp' });
    expect(out.data.result.result.metrics).toEqual({ totalReturnPct: 3 });
    expect(out.data.result.result.trades).toHaveLength(20);
    expect(out.data.result.result.equity).toBeUndefined();
    expect(world.world.listeners.size).toBe(0);
    expect(logged).toEqual([expect.stringMatching(/^\[mcp\] run_backtest ok \(provider=binance symbol=BTCUSDT timeframe=1h strategy=sma_cross bars=3 job=job-1 ms=\d+\)$/)]);
  });

  it('runs a Pine source with its market, and keeps the source out of the log', async () => {
    done();
    const source = '//@version=6\nstrategy("secret sauce")';
    await run('run_backtest', { provider: 'binance', symbol: ' BTCUSDT ', timeframe: '1h', source, bars: 3 });
    expect((world.world.created[0].request as any).config).toMatchObject({ strategyId: 'pine', pineCode: source, params: {}, market: { providerId: 'binance', symbol: 'BTCUSDT', interval: '1h' } });
    expect(logged).toEqual([expect.stringContaining('strategy=pine')]);
    expect(logged[0]).not.toContain('secret sauce');
  });

  it('returns a job that failed as an error with its message', async () => {
    world.world.onJob = (id) => queueMicrotask(() => world.world.updateJob(id, { state: 'failed', error: 'Not enough data' }));
    expect(await run('run_backtest', ARGS)).toMatchObject({ isError: true, text: 'Not enough data' });
    expect(logged).toEqual([expect.stringMatching(/^\[mcp\] run_backtest failed \(.* job=job-1 ms=\d+\)$/)]);
    expect(world.world.listeners.size).toBe(0);
  });

  it('sees a job that ended before it could subscribe', async () => {
    world.world.onJob = (id) => world.world.updateJob(id, { state: 'done', result: final });
    expect((await run('run_backtest', ARGS)).data.job.state).toBe('done');
  });

  it('gives the job id at the deadline and leaves the job running', async () => {
    vi.useFakeTimers();
    let settled = false;
    const call = run('run_backtest', ARGS).finally(() => (settled = true));
    await vi.advanceTimersByTimeAsync(RUN_WAIT_MS - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const out = await call;
    expect(out.data).toEqual({ job: expect.objectContaining({ id: 'job-1', state: 'running' }), note: 'still running: read it with get_job' });
    expect(world.world.jobs[0].state).toBe('running');
    expect(world.world.listeners.size).toBe(0);
    expect(logged).toEqual([expect.stringMatching(/^\[mcp\] run_backtest still-running \(.* job=job-1 ms=50000\)$/)]);
  });

  it('stops waiting when the client goes away, and leaves the job running', async () => {
    const controller = new AbortController();
    world.world.onJob = () => setTimeout(() => controller.abort(), 0);
    const out = await runTool(TOOLS.find((t) => t.name === 'run_backtest')!, world.deps, ARGS, (l) => logged.push(l), controller.signal);
    expect(JSON.parse(out.text).job).toMatchObject({ id: 'job-1', state: 'running' });
    expect(world.world.jobs[0].state).toBe('running');
    expect(world.world.listeners.size).toBe(0);
  });

  it('passes on why a job cannot be created', async () => {
    world.world.refuseJobs = { ok: false, status: 503, error: 'server jobs unavailable: run npm run build' };
    expect(await run('run_backtest', ARGS)).toMatchObject({ isError: true, text: 'server jobs unavailable: run npm run build' });
    expect(logged).toEqual([expect.stringContaining('[mcp] run_backtest failed (')]);
  });

  it('refuses a bad strategy before any upstream call', async () => {
    const out = await run('run_backtest', { ...ARGS, strategyId: 'moon' });
    expect(out.isError).toBe(true);
    expect(out.text).toContain('sma_cross');
    expect(asked).toEqual([]);
    expect(logged).toEqual([expect.stringContaining('[mcp] run_backtest input-error (')]);
  });

  it('gives the REST error for a bad history request, and creates no job', async () => {
    const rest = await queryApi(world.deps.api, '/api/history', { provider: 'binance', symbol: 'BTCUSDT', timeframe: '1h', bars: '20001' }).then(() => '', (e: Error) => e.message);
    expect(await run('run_backtest', { ...ARGS, bars: 20001 })).toMatchObject({ isError: true, text: rest });
    expect(world.world.created).toEqual([]);
  });

  it('logs one line for an upstream failure and for an unexpected one', async () => {
    world.world.upstream = () => new Response('down', { status: 500 });
    expect((await run('run_backtest', ARGS)).text).toContain('HTTP 500');
    world.world.upstream = () => [kline(0)];
    world.deps.jobs.create = async () => Promise.reject(new Error('disk\ngone'));
    expect(await run('run_backtest', ARGS)).toMatchObject({ isError: true, text: 'Internal server error' });
    expect(logged).toHaveLength(2);
    expect(logged[1]).toContain('error=Error: disk gone)');
  });
});

describe('alert actions', () => {
  const NEW = { provider: 'binance', symbol: 'btcusdt', condition: 'crossing-up', level: 100, note: 'private words' };

  it('creates, edits and deletes an alert, logging one line each without the note', async () => {
    const { alert } = (await run('create_alert', NEW)).data;
    expect(alert).toMatchObject({ symbol: 'BTCUSDT', conditions: [{ kind: 'crosses-above', level: 100 }], note: 'private words', status: 'active' });
    expect((await run('edit_alert', { id: alert.id, level: '120', note: 'other words' })).data.alert).toMatchObject({ conditions: [{ kind: 'crosses-above', level: 120 }], note: 'other words' });
    expect(world.world.alerts).toHaveLength(1);
    expect((await run('delete_alert', { id: alert.id })).data).toEqual({ deleted: alert.id });
    expect(world.world.alerts).toEqual([]);
    expect(logged).toEqual([
      `[mcp] create_alert ok (provider=binance symbol=btcusdt id=${alert.id})`,
      `[mcp] edit_alert ok (id=${alert.id})`,
      `[mcp] delete_alert ok (id=${alert.id})`,
    ]);
  });

  it('takes the new fields, and pauses', async () => {
    const fields = { conditions: [{ kind: 'inside-channel', lower: 1, upper: 2 }], interval: '1h', check: 'close', trigger: 'once-per-bar', expiresAt: '5000', notify: { email: true } };
    const { alert } = (await run('create_alert', { provider: 'binance', symbol: 'BTCUSDT', ...fields })).data;
    expect(alert).toMatchObject({ ...fields, expiresAt: 5000, notify: { toast: true, email: true } });
    expect((await run('edit_alert', { id: alert.id, status: 'paused' })).data.alert).toMatchObject({ status: 'paused' });
    expect((await run('edit_alert', { id: alert.id, trigger: 'every-time', expiresAt: null })).data.alert).toMatchObject({ status: 'active', trigger: 'every-time', expiresAt: null });
  });

  it('refuses both forms together', async () => {
    expect(await run('create_alert', { ...NEW, conditions: [{ kind: 'less-than', level: 1 }] })).toMatchObject({ isError: true, text: expect.stringContaining('not both') });
  });

  it('gives the validation message of the service', async () => {
    expect(await run('create_alert', { ...NEW, level: -1 })).toMatchObject({ isError: true, text: 'level must be a number above 0' });
    expect(await run('edit_alert', { id: 'x', condition: 'sideways' })).toMatchObject({ isError: true, text: expect.stringContaining('condition must be one of') });
    expect(logged.map((l) => l.split(' ')[2])).toEqual(['input-error', 'input-error']);
  });

  it('refuses an unknown or missing id', async () => {
    for (const name of ['edit_alert', 'delete_alert']) {
      expect(await run(name, { id: 'zz' })).toMatchObject({ isError: true, text: 'No alert zz' });
      expect(await run(name)).toMatchObject({ isError: true, text: 'Missing id' });
    }
  });

  it('gives the REST texts when alerts cannot be saved', async () => {
    world.world.writable = false;
    expect(await run('create_alert', NEW)).toMatchObject({ isError: true, text: 'Alerts cannot be saved: the data folder is not writable. Check VOST_DATA_DIR.' });
    world.world.writable = true;
    world.world.saveError = 'disk full';
    expect(await run('create_alert', NEW)).toMatchObject({ isError: true, text: 'Alerts could not be saved (disk full). Check VOST_DATA_DIR.' });
    expect(world.world.alerts).toEqual([]);
    expect(logged.map((l) => l.split(' ')[2])).toEqual(['failed', 'failed']);
  });

  it('keeps a log line one line whatever the caller sends', async () => {
    await run('delete_alert', { id: 'a\n[mcp] delete_alert ok (id=b)' });
    expect(logged).toHaveLength(1);
    expect(logged[0]).not.toContain('\n');
  });
});

describe('list_strategies', () => {
  it('lists the built-in strategies and pine', async () => {
    const { strategies } = (await run('list_strategies')).data;
    expect(strategies.map((s: { id: string }) => s.id)).toEqual(expect.arrayContaining(['sma_cross', 'buy_hold', 'pine']));
    expect(strategies[0].params[0]).toEqual({ key: 'fast', type: 'int', default: 10, min: 1, max: 500 });
  });
});

describe('watchlist actions', () => {
  const stored = (): any => world.world.settings['watchlists.v1'];
  const itemsOf = (listIndex = 0): string[] => stored().lists[listIndex].sections.flatMap((s: any) => s.items.map((i: any) => i.symbol));
  const sec = (id: string, name: string) => ({ id, name, items: [] });
  const two = () => ({
    version: 1,
    activeListId: 'b',
    lists: [
      { id: 'a', name: 'Crypto', sections: [sec('a1', ''), sec('a2', 'Majors')] },
      { id: 'b', name: 'Stocks', sections: [sec('b1', 'Tech'), sec('b2', 'tech')] },
      { id: 'c', name: 'crypto', sections: [sec('c1', '')] },
    ],
    tags: [],
  });
  const added = [{ name: 'watchlists.v1', writer: null }];

  it('create_watchlist adds a list, leaves the active one and logs one line', async () => {
    world.world.settings['watchlists.v1'] = two();
    const out = await run('create_watchlist', { name: '  Ideas ' });
    expect(out.data.list).toMatchObject({ name: 'Ideas', sections: [{ name: '', items: [] }] });
    expect(stored().lists.map((l: any) => l.name)).toEqual(['Crypto', 'Stocks', 'crypto', 'Ideas']);
    expect(stored().activeListId).toBe('b');
    expect(world.world.changes).toEqual(added);
    expect(logged).toEqual([`[mcp] create_watchlist ok (id=${out.data.list.id})`]);
  });

  it('seeds the list the page shows when nothing is stored', async () => {
    const out = await run('add_to_watchlist', { provider: 'binance', symbol: ' AVAXUSDT ' });
    expect(out.data).toMatchObject({ added: { provider: 'binance', symbol: 'AVAXUSDT' }, list: { name: 'Default' }, section: { name: 'Binance' } });
    expect(stored().lists).toHaveLength(1);
    expect(stored().lists[0].sections.map((s: any) => s.name)).toEqual([...PROVIDER_CATALOG.map((p) => p.name), 'Demo (offline)']);
    expect(itemsOf()).toEqual(expect.arrayContaining(['BTCUSDT', 'AVAXUSDT', 'DEMO']));
    expect(world.world.changes).toEqual(added);
    expect(world.urls).toEqual([]); // nothing asked upstream
    expect(logged).toEqual([`[mcp] add_to_watchlist ok (provider=binance symbol=AVAXUSDT list=${out.data.list.id})`]);
  });

  it('adds to the active list and first section by default, else to the ones named by id or name', async () => {
    world.world.settings['watchlists.v1'] = two();
    await run('add_to_watchlist', { provider: 'binance', symbol: 'A', label: 'Ay' });
    await run('add_to_watchlist', { provider: 'binance', symbol: 'B', list: 'a', section: 'MAJORS' });
    await run('add_to_watchlist', { provider: 'binance', symbol: 'C', list: 'STOCKS', section: 'b2' });
    expect(stored().lists[1].sections[0].items).toMatchObject([{ providerId: 'binance', symbol: 'A', label: 'Ay' }]);
    expect(stored().lists[0].sections[1].items).toMatchObject([{ symbol: 'B', label: 'B' }]);
    expect(stored().lists[1].sections[1].items).toMatchObject([{ symbol: 'C' }]);
    expect(stored().activeListId).toBe('b');
    expect(world.world.changes).toHaveLength(3);
    expect(logged).toHaveLength(3);
  });

  it('remove_from_watchlist removes the symbol from the named list only', async () => {
    world.world.settings['watchlists.v1'] = two();
    await run('add_to_watchlist', { provider: 'binance', symbol: 'A', list: 'a' });
    await run('add_to_watchlist', { provider: 'binance', symbol: 'A' });
    const out = await run('remove_from_watchlist', { provider: 'binance', symbol: 'A', list: 'a' });
    expect(out.data).toEqual({ removed: { provider: 'binance', symbol: 'A' }, list: { id: 'a', name: 'Crypto' } });
    expect([itemsOf(0), itemsOf(1)]).toEqual([[], ['A']]);
    expect(world.world.changes).toHaveLength(3);
    expect(logged.at(-1)).toBe('[mcp] remove_from_watchlist ok (provider=binance symbol=A list=a)');
  });

  it.each([
    ['add_to_watchlist', { provider: 'nope', symbol: 'A' }, 'Unknown provider "nope"'],
    ['add_to_watchlist', { provider: 'binance', symbol: '  ' }, 'Missing symbol'],
    ['add_to_watchlist', { provider: 'binance', symbol: 'x'.repeat(65) }, 'symbol must be at most 64 characters'],
    ['add_to_watchlist', { provider: 'binance', symbol: 'A', list: 'Forex' }, 'No list "Forex"; the lists are "Crypto" (id a), "Stocks" (id b), "crypto" (id c)'],
    ['add_to_watchlist', { provider: 'binance', symbol: 'A', list: 'CRYPTO' }, 'More than one list is named "CRYPTO": give the id of one of "Crypto" (id a), "crypto" (id c)'],
    ['add_to_watchlist', { provider: 'binance', symbol: 'A', section: 'Energy' }, 'No section "Energy"; the sections are "Tech" (id b1), "tech" (id b2)'],
    ['add_to_watchlist', { provider: 'binance', symbol: 'A', section: 'TECH' }, 'More than one section is named "TECH"'],
    ['add_to_watchlist', { provider: 'binance', symbol: 'HELD' }, 'HELD (binance) is already on the list "Stocks"'],
    ['remove_from_watchlist', { provider: 'binance', symbol: 'A' }, 'A (binance) is not on the list "Stocks"'],
    ['create_watchlist', { name: ' ' }, 'Missing name'],
    ['create_watchlist', { name: 'x'.repeat(81) }, 'name must be at most 80 characters'],
  ])('%s refuses %j and changes nothing', async (name, args, message) => {
    const before: any = two();
    before.lists[1].sections[1].items.push({ providerId: 'binance', symbol: 'HELD', label: 'HELD', tags: [], note: '', addedAt: 1 });
    world.world.settings['watchlists.v1'] = structuredClone(before);
    const out = await run(name, args);
    expect(out.isError).toBe(true);
    expect(out.text).toContain(message);
    expect(stored()).toEqual(before);
    expect(world.world.changes).toEqual([]);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain(`[mcp] ${name} input-error (`);
  });

  it('leaves stored watchlists it cannot read as they are', async () => {
    world.world.settings['watchlists.v1'] = { version: 2 };
    const out = await run('create_watchlist', { name: 'Ideas' });
    expect(out).toMatchObject({ isError: true, text: 'The stored watchlists cannot be read, so they were left as they are' });
    expect(stored()).toEqual({ version: 2 });
    expect(world.world.changes).toEqual([]);
  });

  it.each([
    ['cannot be written', () => (world.world.settingsWritable = false), 'Settings cannot be saved: the data folder is not writable. Check VOST_DATA_DIR.'],
    ['fails to save', () => (world.world.settingsSaveError = 'disk full'), 'Settings could not be saved (disk full). Check VOST_DATA_DIR.'],
  ])('gives the settings message when the data folder %s', async (_what, breakIt, message) => {
    breakIt();
    for (const [name, args] of [
      ['create_watchlist', { name: 'Ideas' }],
      ['add_to_watchlist', { provider: 'binance', symbol: 'A' }],
      ['remove_from_watchlist', { provider: 'binance', symbol: 'BTCUSDT' }],
    ] as const) {
      logged = [];
      expect(await run(name, args)).toMatchObject({ isError: true, text: message });
      expect(logged).toHaveLength(1);
      expect(logged[0]).toContain(`[mcp] ${name} failed (`);
    }
    expect(stored()).toBeUndefined();
    expect(world.world.changes).toEqual([]);
  });
});

describe('prefixed symbols', () => {
  it('get_history takes one with the provider left out and reports the native pair', async () => {
    world.world.upstream = () => [kline(0)];
    const out = await run('get_history', { symbol: 'binance:ethusdt', timeframe: '1h', bars: 1 });
    expect(out.data).toMatchObject({ provider: 'binance', symbol: 'ETHUSDT' });
    expect(world.urls[0]).toContain('symbol=ETHUSDT');
  });

  it('get_history asks Yahoo for SAP.DE when given XETR:SAP', async () => {
    world.world.upstream = () => ({ chart: { result: [] } });
    await run('get_history', { symbol: 'XETR:SAP', timeframe: '1d' });
    expect(world.urls[0]).toContain('finance.yahoo.com/v8/finance/chart/SAP.DE');
  });

  it('refuses a provider that disagrees with the prefix, naming both', async () => {
    const out = await run('get_history', { provider: 'binance', symbol: 'XETR:SAP', timeframe: '1h' });
    expect(out.isError).toBe(true);
    expect(out.text).toBe('provider "binance" does not match the symbol "XETR:SAP", which is on "yahoo"');
    expect(world.urls).toEqual([]);
  });

  it('leaves a native symbol with an unknown prefix to the given provider', async () => {
    world.world.upstream = () => [kline(0)];
    const out = await run('get_history', { provider: 'binance', symbol: 'FOO:BAR', timeframe: '1h' });
    expect(out.isError ? out.text : out.data.symbol).toContain('FOO:BAR');
  });

  it('add_to_watchlist stores the native pair, and remove_from_watchlist takes the prefixed one', async () => {
    const added = await run('add_to_watchlist', { symbol: 'BINANCE:DOTUSDT' });
    expect(added.data.added).toEqual({ provider: 'binance', symbol: 'DOTUSDT' });
    expect(logged.at(-1)).toContain('provider=binance symbol=DOTUSDT');
    const removed = await run('remove_from_watchlist', { symbol: 'BINANCE:DOTUSDT' });
    expect(removed.data.removed).toEqual({ provider: 'binance', symbol: 'DOTUSDT' });
  });

  it('create_alert stores the native pair', async () => {
    const out = await run('create_alert', { symbol: 'CME:ES', condition: 'crossing', level: 5000 });
    expect(out.isError ? out.text : out.data.alert).toMatchObject({ provider: 'yahoo', symbol: 'ES=F' });
  });

  it('finds a Euronext listing with a Yahoo search', async () => {
    world.world.upstream = (u) => (u.pathname === '/v1/finance/search' ? { quotes: [{ symbol: 'ASML' }, { symbol: 'ASML.AS' }] } : { chart: { result: [] } });
    await run('get_history', { symbol: 'EURONEXT:ASML', timeframe: '1d' });
    expect(world.urls.some((u) => u.includes('/v8/finance/chart/ASML.AS'))).toBe(true);
    const none = await run('get_history', { symbol: 'EURONEXT:NOPE', timeframe: '1d' });
    expect(none.text).toContain('No Euronext listing found for "NOPE"');
  });

  it('asks for a provider only in search_symbols', () => {
    const requiring = TOOLS.filter((t) => t.inputSchema.required?.includes('provider')).map((t) => t.name);
    expect(requiring).toEqual(['search_symbols']);
  });
});
