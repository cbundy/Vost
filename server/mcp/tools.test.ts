import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Alert } from '../../shared/alerts.ts';
import { MAX_BARS } from '../../shared/market.ts';
import { PROVIDER_CATALOG } from '../../shared/providerCatalog.ts';
import { queryApi } from '../api.ts';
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

it('offers the read tools, each only reading', () => {
  expect(TOOLS.map((t) => t.name)).toEqual(['list_providers', 'search_symbols', 'get_history', 'get_market_lists', 'list_alerts', 'list_watchlists', 'get_status', 'list_jobs', 'get_job']);
  expect(TOOLS.every((t) => t.readOnly && t.description && t.inputSchema.type === 'object')).toBe(true);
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
    world.world.alerts = [{ id: 'a', provider: 'binance', symbol: 'BTCUSDT', level: 1 } as Alert];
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
