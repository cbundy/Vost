import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseCnHkSymbol } from '../../../shared/cnhk.ts';
import type { Candle, Timeframe } from '../../../shared/market.ts';
import { bucketStart, buildBars } from '../../../shared/timeframes.ts';
import { InputError, NotFoundError, UpstreamError } from '../errors.ts';
import { ctxFor, fakeFetch, type FakeFetch } from '../testing.ts';
import type { AdapterContext, HistoryRequest } from '../types.ts';
import * as eastmoney from './eastmoney.ts';
import { createCnHkAdapter, EASTMONEY_COOLDOWN_MS, EASTMONEY_TIMEOUT_MS } from './index.ts';
import { calendarOf, candlesFrom } from './rows.ts';
import * as tencent from './tencent.ts';

/*
 * The Tencent fixtures and the Eastmoney search fixtures are recorded answers
 * (2026-12-27, quote blocks trimmed). `eastmoney-modelled-*` are NOT recordings:
 * push2his.eastmoney.com refused every connection while this was written, so they
 * put the Tencent rows in Eastmoney's `date,open,close,high,low,volume,amount` form.
 */
const text = (name: string): string => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const fixture = (name: string): unknown => JSON.parse(text(name));

const sh = parseCnHkSymbol('SSE:600519');
const sz = parseCnHkSymbol('SZSE:399006');
const hk = parseCnHkSymbol('HKEX:00700');
const tencentCandles = (name: string, symbol: typeof sh, tf: Timeframe): Candle[] => candlesFrom(tencent.parseHistory(fixture(name), symbol, tf), tf, symbol.exchange);
const at = (iso: string): number => Date.parse(iso) / 1000;
/** Shanghai and Hong Kong are both UTC+8, all year. */
const local = (s: string): number => at(`${s.replace(' ', 'T')}:00+08:00`);
const stamps = (candles: Candle[]): string[] => candles.map((c) => new Date((c.time + 8 * 3600) * 1000).toISOString().slice(0, 16).replace('T', ' '));

describe('parsing', () => {
  it.each([
    ['sh600519', sh, 'day', '1d'],
    ['sh600519', sh, 'week', '1w'],
    ['sh600519', sh, 'm60', '1h'],
    ['sh600519', sh, 'm1', '1m'],
    ['sz399006', sz, 'day', '1d'],
    ['sz399006', sz, 'week', '1w'],
    ['sz399006', sz, 'm60', '1h'],
    ['sz399006', sz, 'm1', '1m'],
    ['hk00700', hk, 'day', '1d'],
    ['hk00700', hk, 'week', '1w'],
  ] as const)('%s %s: both sources give the same candles, volume in the same unit', (code, symbol, name, tf) => {
    const t = tencentCandles(`tencent-${code}-${name}.json`, symbol, tf);
    const e = eastmoney.parseHistory(fixture(`eastmoney-modelled-${code}-${name}.json`), symbol, tf);
    expect(t.length).toBeGreaterThan(4);
    expect(e.map((c) => c.time)).toEqual(t.map((c) => c.time));
    for (const [i, c] of e.entries()) {
      expect([c.open, c.high, c.low, c.close]).toEqual([t[i].open, t[i].high, t[i].low, t[i].close].map((v) => Number(v.toFixed(2))));
      expect(c.volume).toBe(Math.trunc(t[i].volume));
    }
  });

  it('reads open, close, high, low in the order the sources write them', () => {
    expect(tencentCandles('tencent-sh600519-day.json', sh, '1d').at(-1)).toEqual({ time: local('2026-12-25 09:30'), open: 1518.75, close: 1531.49, high: 1537.7, low: 1518, volume: 20681 });
  });

  it('moves a minute row from the end of its bar to its start', () => {
    expect(stamps(tencentCandles('tencent-sh600519-m60.json', sh, '1h')).slice(-4)).toEqual(['2026-12-25 09:30', '2026-12-25 10:30', '2026-12-25 13:00', '2026-12-25 14:00']);
    expect(stamps(tencentCandles('tencent-sz399006-m1.json', sz, '1m')).at(-1)).toBe('2026-12-25 14:59');
  });

  it("starts Hong Kong's half-hour bar before lunch where the hour before it ended", () => {
    const row = (stamp: string) => [stamp, '1', '1', '1', '1', '1'];
    const candles = candlesFrom(['10:30', '11:30', '12:00', '14:00'].map((t) => row(`2026-12-23 ${t}`)), '1h', 'HKEX');
    expect(stamps(candles).map((s) => s.slice(11))).toEqual(['09:30', '10:30', '11:30', '13:00']);
  });

  it("joins the call auction's 9:30 row to the first bar", () => {
    const rows = [['202612250930', '10', '10', '10', '10', '5'], ['202612250931', '10', '12', '13', '9', '7']];
    expect(candlesFrom(rows, '1m', 'SSE')).toEqual([{ time: local('2026-12-25 09:30'), open: 10, high: 13, low: 9, close: 12, volume: 12 }]);
  });

  it('stamps week and month rows where a bar built from days is stamped', () => {
    const calendar = calendarOf('SSE');
    // Dated by their last trading day: the Thursday before a holiday, and a month that begins on a weekend.
    const rows = (dates: string[]) => dates.map((d) => [d, '1', '2', '3', '0.5', '10']);
    for (const [tf, dates, days] of [
      ['1w', ['2026-12-17', '2026-12-25'], ['2026-12-14', '2026-12-17', '2026-12-22', '2026-12-25']],
      ['1M', ['2026-10-30', '2026-11-30'], ['2026-10-08', '2026-10-30', '2026-11-02', '2026-11-30']],
    ] as const) {
      const native = candlesFrom(rows([...dates]), tf, 'SSE');
      const built = buildBars(candlesFrom(rows([...days]), '1d', 'SSE'), tf, calendar);
      expect(native.map((c) => c.time)).toEqual(built.map((c) => c.time));
      expect(native.every((c) => bucketStart(c.time, tf, calendar) === c.time)).toBe(true);
    }
    const week = tencentCandles('tencent-sh600519-week.json', sh, '1w');
    expect(stamps(week).at(-1)).toBe('2026-12-21 09:30');
  });

  it('takes an empty answer as no candles', () => {
    expect(eastmoney.parseHistory({ rc: 102, data: null }, sh, '1d')).toEqual([]);
    expect(tencent.parseHistory({ code: 0, msg: '', data: { sh600519: { day: [] } } }, sh, '1d')).toEqual([]);
    expect(tencent.parseHistory({ code: 0, msg: '', data: { sh600519: { qt: {}, m60: [] } } }, sh, '1h')).toEqual([]);
  });

  it('refuses an error body', () => {
    expect(() => tencent.parseHistory(fixture('tencent-hk00700-m60.json'), hk, '1h')).toThrow(/param error/);
    expect(() => tencent.parseHistory(fixture('tencent-hk00700-m1.json'), hk, '1m')).toThrow(UpstreamError);
    expect(() => eastmoney.parseHistory({ error: 'nope' }, sh, '1d')).toThrow(UpstreamError);
    expect(() => eastmoney.parseSearch({})).toThrow(UpstreamError);
    expect(() => tencent.parseSearch('<html>')).toThrow(UpstreamError);
  });

  it('writes the adjustment and the market into both URLs', () => {
    for (const [suffix, fqt, fq] of [['', '1', 'qfq'], [':back', '2', 'hfq'], [':none', '0', '']]) {
      const symbol = parseCnHkSymbol(`SSE:600519${suffix}`);
      expect(new URL(eastmoney.historyUrl(symbol, '1d', 10)).searchParams.get('fqt')).toBe(fqt);
      expect(new URL(tencent.historyUrl(symbol, '1d', 10)).searchParams.get('param')).toBe(`sh600519,day,,,10,${fq}`);
    }
    expect(['SSE:600519', 'SZSE:000001', 'HKEX:00700', 'HKEX:HSI', 'HKEX:HSCEI', 'HKEX:HSTECH'].map((s) => eastmoney.secid(parseCnHkSymbol(s)))).toEqual(['1.600519', '0.000001', '116.00700', '100.HSI', '100.HSCEI', '124.HSTECH']);
  });

  it('keeps A-shares, indices and Hong Kong listings from the recorded searches', () => {
    const em = (name: string) => eastmoney.parseSearch(fixture(`eastmoney-search-${name}.json`));
    const tx = (name: string) => tencent.parseSearch(text(`tencent-search-${name}.txt`));
    const moutai = { symbol: 'SSE:600519', label: '600519 贵州茅台', exchange: 'SSE', type: 'stock' };
    expect(em('600519')).toEqual([moutai]);
    expect(tx('600519')).toEqual([moutai]);
    expect(em('000001').slice(0, 2).map((s) => [s.symbol, s.type])).toEqual([['SZSE:000001', 'stock'], ['SSE:000001', 'index']]);
    expect(tx('000001').map((s) => [s.symbol, s.type])).toEqual([['SSE:000001', 'index'], ['SZSE:000001', 'stock']]);
    expect(em('00700')[0]).toMatchObject({ symbol: 'HKEX:00700', label: '00700 腾讯控股' });
    expect(em('hsi')[0]).toMatchObject({ symbol: 'HKEX:HSI', type: 'index' });
    expect(tx('hsi').map((s) => s.symbol)).toEqual(['HKEX:HSI', 'HKEX:03136']);
    // Warrants (`QZ`), funds and US listings are left out.
    expect(tx('tengxun').map((s) => s.symbol)).toEqual(['SSE:000847', 'HKEX:00700', 'HKEX:80700', 'HKEX:01698']);
    expect([...em('000001'), ...em('hsi')].every((s) => /^(SSE|SZSE|HKEX):/.test(s.symbol))).toBe(true);
  });
});

/* ------------------------------- the adapter ------------------------------ */

const EM = 'push2his.eastmoney.com';
const TX = 'web.ifzq.gtimg.cn';
const emDay = fixture('eastmoney-modelled-sh600519-day.json');
const txDay = fixture('tencent-sh600519-day.json');
const emEmpty = { rc: 102, data: null };
const txEmpty = { code: 0, msg: '', data: { sh600519: { qfqday: [] } } };
const down = (): never => {
  throw new TypeError('fetch failed');
};

type Reply = () => unknown;

/** An adapter with its own clock and log, and a fake fetch whose answers per source a test can change. */
function setup(replies: { eastmoney?: Reply; tencent?: Reply } = {}) {
  const clock = { now: at('2026-12-27T12:00:00Z') * 1000 };
  const lines: string[] = [];
  const sources = { eastmoney: replies.eastmoney ?? (() => emDay), tencent: replies.tencent ?? (() => txDay) };
  const fake = fakeFetch((url) => (url.hostname.endsWith('eastmoney.com') ? sources.eastmoney() : sources.tencent()));
  const adapter = createCnHkAdapter({ now: () => clock.now, log: (line) => lines.push(line) });
  const history = (over: Partial<HistoryRequest> = {}, ctx: AdapterContext = ctxFor(fake)) => adapter.history(ctx, { symbol: 'SSE:600519', timeframe: '1d', bars: 6, ...over });
  return { adapter, clock, lines, sources, fake, history };
}

const hosts = (fake: FakeFetch, from = 0): string[] => fake.urls.slice(from).map((u) => new URL(u).hostname);

afterEach(() => {
  vi.useRealTimers();
});

describe('history failover', () => {
  it('asks Eastmoney alone while it answers', async () => {
    const t = setup();
    expect(await t.history()).toHaveLength(6);
    expect(hosts(t.fake)).toEqual([EM]);
    expect(t.lines).toEqual([]);
  });

  it('turns to Tencent on an HTTP 500, logs once and rests Eastmoney', async () => {
    vi.useFakeTimers();
    const t = setup({ eastmoney: () => new Response('boom', { status: 500 }) });
    const pending = t.history();
    await vi.advanceTimersByTimeAsync(3000);
    expect((await pending).at(-1)?.close).toBe(1531.49);
    expect(t.lines).toEqual([`[cn-hk] eastmoney ${EM} HTTP 500; using tencent (cooldown until ${new Date(t.clock.now + EASTMONEY_COOLDOWN_MS).toISOString()})`]);

    const seen = t.fake.urls.length;
    t.clock.now += EASTMONEY_COOLDOWN_MS - 1;
    await t.history();
    expect(hosts(t.fake, seen)).toEqual([TX]);
    expect(t.lines).toHaveLength(1);

    t.sources.eastmoney = () => emDay;
    t.clock.now += 1;
    await t.history();
    expect(hosts(t.fake, seen + 1)).toEqual([EM]);
  });

  it('gives Eastmoney only its own short time limit', async () => {
    vi.useFakeTimers();
    const t = setup();
    const hanging = (async (input: string | URL, init?: RequestInit) => {
      if (new URL(String(input)).hostname !== EM) return new Response(JSON.stringify(txDay));
      return new Promise((_, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason)));
    }) as typeof fetch;
    const pending = t.history({}, { ...ctxFor(t.fake), fetch: hanging });
    await vi.advanceTimersByTimeAsync(EASTMONEY_TIMEOUT_MS);
    expect(await pending).toHaveLength(6);
    expect(t.lines[0]).toContain(`${EM} upstream timed out after ${EASTMONEY_TIMEOUT_MS / 1000}s; using tencent`);
    expect(EASTMONEY_TIMEOUT_MS).toBeLessThan(10_000);
  });

  it('asks Tencent when Eastmoney has no rows, without resting it', async () => {
    const t = setup({ eastmoney: () => emEmpty });
    expect(await t.history()).toHaveLength(6);
    await t.history();
    expect(hosts(t.fake)).toEqual([EM, TX, EM, TX]);
    expect(t.lines[0]).toBe(`[cn-hk] eastmoney ${EM} returned no rows; using tencent`);
  });

  it('gives one UpstreamError naming both hosts when both fail, resting or not', async () => {
    const t = setup({ eastmoney: down, tencent: down });
    for (const _ of [1, 2]) {
      const err = await t.history().catch((e: unknown) => e);
      expect(err).toBeInstanceOf(UpstreamError);
      expect((err as Error).message).toContain(EM);
      expect((err as Error).message).toContain(TX);
    }
    expect(hosts(t.fake)).toEqual([EM, TX, TX]);
  });

  it('is not found when neither has rows', async () => {
    const t = setup({ eastmoney: () => emEmpty, tencent: () => txEmpty });
    await expect(t.history()).rejects.toThrow(NotFoundError);
    await expect(t.history({ from: at('2000-01-01T00:00:00Z'), to: at('2000-02-01T00:00:00Z') })).rejects.toThrow(/from 2000-01-01/);
  });

  it('rethrows an abort: no Tencent request, no log, no rest', async () => {
    const t = setup();
    const controller = new AbortController();
    t.sources.eastmoney = () => {
      controller.abort();
      throw controller.signal.reason;
    };
    await expect(t.history({}, ctxFor(t.fake, controller.signal))).rejects.toMatchObject({ name: 'AbortError' });
    expect(t.lines).toEqual([]);
    t.sources.eastmoney = () => emDay;
    await t.history();
    expect(hosts(t.fake)).toEqual([EM, EM]);
  });

  it.each([
    ['HKEX:00700', '15m', /Tencent has no HKEX 15m bars/],
    ['SSE:600519:back', '1h', /Tencent has no back adjusted 1h bars/],
  ] as const)('never passes off Tencent bars for %s %s, and keeps asking Eastmoney while it rests', async (symbol, timeframe, message) => {
    const t = setup({ eastmoney: down });
    for (const _ of [1, 2]) await expect(t.history({ symbol, timeframe })).rejects.toThrow(message);
    expect(hosts(t.fake)).toEqual([EM, EM]);
  });

  it('refuses a symbol and a timeframe it has no grammar for before any request', async () => {
    const t = setup();
    await expect(t.history({ symbol: 'NYSE:AAPL' })).rejects.toThrow(InputError);
    await expect(t.history({ timeframe: '4h' })).rejects.toThrow(InputError);
    expect(t.fake.urls).toEqual([]);
  });

  it('reports the session calendar and the market', async () => {
    const t = setup({ eastmoney: () => emDay, tencent: () => txDay });
    for (const [symbol, timeZone, currency] of [['SSE:600519', 'Asia/Shanghai', 'CNY'], ['HKEX:00700', 'Asia/Hong_Kong', 'HKD']]) {
      const onCalendar = vi.fn();
      const onMarket = vi.fn();
      await t.history({ symbol }, { ...ctxFor(t.fake), onCalendar, onMarket });
      expect(onCalendar).toHaveBeenCalledWith({ kind: 'session', timeZone, openSeconds: 34200 });
      expect(onMarket.mock.calls[0][0]).toMatchObject({ currency, live: false, delayMinutes: 15 });
      expect(t.adapter.localMarketInfo!(symbol).currency).toBe(currency);
    }
  });

  it('crops bars, `to` and a span as asked', async () => {
    const t = setup();
    const closes = async (over: Partial<HistoryRequest>) => (await t.history(over)).map((c) => c.close);
    expect(await closes({ bars: 2 })).toEqual([1526.75, 1531.49]);
    expect(await closes({ bars: 2, to: local('2026-12-23 23:00') })).toEqual([1530, 1535.84]);
    expect(await closes({ from: local('2026-12-21 00:00'), to: local('2026-12-22 23:00') })).toEqual([1500.93, 1530]);
    expect(new URL(t.fake.urls[1]).searchParams.get('end')).toBe('20261223');
    expect(new URL(t.fake.urls[1]).searchParams.get('lmt')).toBe('3');
  });

  it('asks up to the end of the week or month holding `to`', async () => {
    const t = setup();
    await t.history({ timeframe: '1w', to: local('2026-12-22 12:00') });
    await t.history({ timeframe: '1M', to: local('2026-12-02 12:00') });
    expect(t.fake.urls.map((u) => new URL(u).searchParams.get('end'))).toEqual(['20261227', '20261231']);
  });
});

describe('Tencent paging', () => {
  /** A fake that pages as Tencent does: the newest `count` rows up to `end` (dates inclusive, minute stamps exclusive). */
  function paged(rows: string[], period: string) {
    return fakeFetch((url) => {
      if (url.hostname.endsWith('eastmoney.com')) return emEmpty;
      const parts = url.searchParams.get('param')!.split(',');
      const minute = period.startsWith('m');
      const [end, count] = minute ? [parts[2], Number(parts[3])] : [parts[3], Number(parts[4])];
      const page = rows.filter((d) => !end || (minute ? d < end : d <= end)).slice(-count);
      return { code: 0, data: { sh600519: { [period]: page.map((d) => [d, '1', '2', '3', '0.5', '10']) } } };
    });
  }
  const weekdays = (n: number): string[] => {
    const out: string[] = [];
    for (let t = Date.parse('2026-12-25'); out.length < n; t -= 86_400_000) if (new Date(t).getUTCDay() % 6 !== 0) out.unshift(new Date(t).toISOString().slice(0, 10));
    return out;
  };
  const adapter = () => createCnHkAdapter({ now: () => at('2026-12-27T12:00:00Z') * 1000, log: () => undefined });
  const tencentCalls = (fake: FakeFetch) => fake.urls.filter((u) => u.includes('gtimg')).length;

  it('walks back until it has the bars', async () => {
    const fake = paged(weekdays(2000), 'day');
    const candles = await adapter().history(ctxFor(fake), { symbol: 'SSE:600519', timeframe: '1d', bars: 1500 });
    expect(candles).toHaveLength(1500);
    expect(new Set(candles.map((c) => c.time)).size).toBe(1500);
    expect(tencentCalls(fake)).toBe(3);
  });

  it('stops at the oldest row there is', async () => {
    const fake = paged(weekdays(700), 'day');
    expect(await adapter().history(ctxFor(fake), { symbol: 'SSE:600519', timeframe: '1d', bars: 5000 })).toHaveLength(700);
    expect(tencentCalls(fake)).toBe(2);
  });

  it('stops once a span is covered', async () => {
    const fake = paged(weekdays(2000), 'day');
    const candles = await adapter().history(ctxFor(fake), { symbol: 'SSE:600519', timeframe: '1d', bars: 5000, from: at('2026-10-01T00:00:00Z'), to: at('2026-12-26T00:00:00Z') });
    expect(candles[0].time).toBe(local('2026-10-01 09:30'));
    expect(tencentCalls(fake)).toBe(1);
  });

  it('pages week bars without splitting a week', async () => {
    const fridays = weekdays(4000).filter((d) => new Date(d).getUTCDay() === 5);
    const fake = paged(fridays, 'week');
    const candles = await adapter().history(ctxFor(fake), { symbol: 'SSE:600519', timeframe: '1w', bars: 700 });
    expect(candles).toHaveLength(700);
    expect(candles.every((c) => c.volume === 10)).toBe(true);
  });

  it('pages minute bars below the oldest stamp, and asks up to the bar starting at `to`', async () => {
    const stamps = weekdays(500).flatMap((d) => ['1030', '1130', '1400', '1500'].map((t) => `${d.replaceAll('-', '')}${t}`));
    const fake = paged(stamps, 'm60');
    const candles = await adapter().history(ctxFor(fake), { symbol: 'SSE:600519', timeframe: '1h', bars: 1000, to: local('2026-12-24 13:00') });
    expect(candles).toHaveLength(1000);
    expect(candles.at(-1)?.time).toBe(local('2026-12-24 13:00'));
    expect(new Set(candles.map((c) => c.time)).size).toBe(1000);
  });
});

describe('search failover', () => {
  const EMS = 'searchapi.eastmoney.com';
  const TXS = 'smartbox.gtimg.cn';
  const emHit = () => fixture('eastmoney-search-600519.json');
  const txHit = () => new Response(text('tencent-search-600519.txt'));
  const noEm = () => ({ QuotationCodeTable: { Data: null } });
  const noTx = () => new Response('v_hint="N";');
  const searching = (replies: { eastmoney?: Reply; tencent?: Reply } = {}) => {
    const t = setup({ eastmoney: emHit, tencent: txHit, ...replies });
    return { ...t, search: (q: string, signal?: AbortSignal) => t.adapter.search(ctxFor(t.fake, signal), q) };
  };
  const found = [{ symbol: 'SSE:600519', label: '600519 贵州茅台', exchange: 'SSE', type: 'stock' }];

  it('returns the popular list for an empty query, without a request', async () => {
    const t = searching();
    expect((await t.search('  ')).map((s) => s.symbol)).toEqual(['SSE:600519', 'SZSE:000001', 'SSE:000300', 'SZSE:399006', 'HKEX:00700', 'HKEX:HSI']);
    expect((await t.search('hkex:')).map((s) => s.symbol)).toEqual(['HKEX:00700', 'HKEX:HSI']);
    expect(t.fake.urls).toEqual([]);
  });

  it('searches a canonical symbol by its code and keeps its adjustment', async () => {
    const t = searching();
    expect(await t.search('SSE:600519')).toEqual(found);
    expect((await t.search('sse:600519:back'))[0].symbol).toBe('SSE:600519:back');
    expect((await t.search('600519:none'))[0].symbol).toBe('SSE:600519:none');
    expect(t.fake.urls.map((u) => new URL(u).searchParams.get('input'))).toEqual(['600519', '600519', '600519']);
  });

  it('turns to Tencent on a failure, rests Eastmoney and asks it again later', async () => {
    const t = searching({ eastmoney: down });
    expect(await t.search('600519')).toEqual(found);
    expect(t.lines).toEqual([`[cn-hk] eastmoney ${EMS} upstream fetch failed: fetch failed; using tencent (cooldown until ${new Date(t.clock.now + EASTMONEY_COOLDOWN_MS).toISOString()})`]);
    await t.search('600519');
    expect(hosts(t.fake)).toEqual([EMS, TXS, TXS]);
    t.clock.now += EASTMONEY_COOLDOWN_MS;
    await t.search('600519');
    expect(hosts(t.fake, 3)[0]).toBe(EMS);
  });

  it('asks Tencent when Eastmoney finds nothing, without resting it, and finds nothing when neither does', async () => {
    const t = searching({ eastmoney: noEm });
    expect(await t.search('600519')).toEqual(found);
    t.sources.tencent = noTx;
    expect(await t.search('zzz')).toEqual([]);
    expect(hosts(t.fake)).toEqual([EMS, TXS, EMS, TXS]);
  });

  it('gives one UpstreamError naming both hosts when both fail', async () => {
    const t = searching({ eastmoney: down, tencent: down });
    const err = await t.search('600519').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UpstreamError);
    expect((err as Error).message).toContain(EMS);
    expect((err as Error).message).toContain(TXS);
  });

  it('rethrows an abort without failover or rest', async () => {
    const t = searching();
    const controller = new AbortController();
    t.sources.eastmoney = () => {
      controller.abort();
      throw controller.signal.reason;
    };
    await expect(t.search('600519', controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    t.sources.eastmoney = emHit;
    await t.search('600519');
    expect(hosts(t.fake)).toEqual([EMS, EMS]);
    expect(t.lines).toEqual([]);
  });
});
