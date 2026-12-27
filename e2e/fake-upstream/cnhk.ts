/**
 * Eastmoney and Tencent in their real formats, for the `cn-hk` source: rows on
 * trading sessions only (weekdays, with the lunch break), minute rows stamped
 * with the bar's end, weeks and months with their last trading day.
 */
import { barAt, DEPTH_BARS } from './data.ts';
import type { RestReply } from './rest.ts';

/** The symbol Eastmoney answers with HTTP 500, so its chart shows the switch to Tencent. */
export const EASTMONEY_FAILS = '600000';

/** `[stamp, open, close, high, low, volume]`, the columns both sources write. */
type Row = string[];

const DAY = 86_400;
/** Both exchanges' zones are UTC+8 all year. */
const OFFSET = 8 * 3600;
const hm = (h: number, m = 0): number => h * 3600 + m * 60;
const MAINLAND_SESSIONS: Array<[number, number]> = [[hm(9, 30), hm(11, 30)], [hm(13), hm(15)]];
const HK_SESSIONS: Array<[number, number]> = [[hm(9, 30), hm(12)], [hm(13), hm(16)]];
const MINUTES: Record<string, number> = { m1: 1, m5: 5, m15: 15, m30: 30, m60: 60 };

/** How far the adjustment moves the prices, so a back adjusted chart visibly differs. */
const SCALE: Record<string, number> = { forward: 1, none: 1.02, back: 6.4 };

const weekday = (day: number): boolean => ![0, 6].includes(new Date(day * DAY * 1000).getUTCDay());
const date = (day: number): string => new Date(day * DAY * 1000).toISOString().slice(0, 10);
const clock = (seconds: number): string => `${String(Math.floor(seconds / 3600)).padStart(2, '0')}:${String((seconds % 3600) / 60).padStart(2, '0')}`;

function row(code: string, stamp: string, time: number, step: number, scale: number, nowSec: number): Row {
  const b = barAt(code, time, step, nowSec);
  const price = (p: number) => (p * scale).toFixed(2);
  return [stamp, price(b.open), price(b.close), price(b.high), price(b.low), String(Math.round(b.volume * 100))];
}

interface Want {
  code: string;
  /** `m1`...`m60`, `day`, `week` or `month`. */
  period: string;
  hongKong: boolean;
  adjustment: 'forward' | 'back' | 'none';
  count: number;
  /** Keep rows whose stamp this accepts. */
  keep(stamp: string): boolean;
  nowSec: number;
}

/** The newest `count` rows, ascending. */
function rows({ code, period, hongKong, adjustment, count, keep, nowSec }: Want): Row[] {
  const out: Row[] = [];
  const today = Math.floor((nowSec + OFFSET) / DAY);
  const scale = SCALE[adjustment];
  const minutes = MINUTES[period];
  const limit = Math.min(count, DEPTH_BARS);
  let previous = '';
  for (let day = today; out.length < limit && day > today - 3000 * (period === 'month' ? 30 : period === 'week' ? 7 : 1); day--) {
    if (!weekday(day) || day <= 365) continue;
    if (minutes) {
      for (const [open, close] of [...(hongKong ? HK_SESSIONS : MAINLAND_SESSIONS)].reverse()) {
        const ends: number[] = [];
        for (let start = open; start < close; start += minutes * 60) ends.push(Math.min(start + minutes * 60, close));
        for (const end of ends.reverse()) {
          const time = day * DAY + end - OFFSET - minutes * 60;
          const stamp = `${date(day)} ${clock(end)}`;
          if (out.length < limit && time <= nowSec && keep(stamp)) out.push(row(code, stamp, time, minutes * 60, scale, nowSec));
        }
      }
    } else {
      // Walking back, the first trading day met in a week or month is its last one.
      const bucket = period === 'week' ? String(Math.floor((day + 3) / 7)) : period === 'month' ? date(day).slice(0, 7) : date(day);
      // A day has no bar before its 9:30 open.
      if (bucket === previous || !keep(date(day)) || day * DAY + hm(9, 30) - OFFSET > nowSec) continue;
      previous = bucket;
      const step = period === 'week' ? 7 * DAY : period === 'month' ? 30 * DAY : DAY;
      out.push(row(code, date(day), day * DAY, step, scale, nowSec));
    }
  }
  return out.reverse();
}

const notFound = (url: URL): RestReply => ({ status: 404, body: { error: `the fake upstream has nothing at ${url.pathname}` } });
const digits = (s: string): string => s.replace(/\D/g, '');

const EASTMONEY_PERIODS: Record<string, string> = { '1': 'm1', '5': 'm5', '15': 'm15', '30': 'm30', '60': 'm60', '101': 'day', '102': 'week', '103': 'month' };

export function eastmoneyHistory(url: URL, nowSec: number): RestReply {
  if (url.pathname !== '/api/qt/stock/kline/get') return notFound(url);
  const [market, code = ''] = (url.searchParams.get('secid') ?? '').split('.');
  if (code === EASTMONEY_FAILS) return { status: 500, body: { rc: 1 } };
  const period = EASTMONEY_PERIODS[url.searchParams.get('klt') ?? ''];
  if (!period) return { body: { rc: 102, data: null } };
  const end = url.searchParams.get('end') ?? '';
  const fqt = url.searchParams.get('fqt');
  const found = rows({
    code,
    period,
    hongKong: market !== '0' && market !== '1',
    adjustment: fqt === '2' ? 'back' : fqt === '0' ? 'none' : 'forward',
    count: Number(url.searchParams.get('lmt')),
    keep: (stamp) => digits(stamp).slice(0, 8) <= end,
    nowSec,
  });
  return { body: { rc: 0, data: { code, klines: found.map((r) => [...r, '0.00'].join(',')) } } };
}

/** `param=sh600519,day,,<end>,<count>,qfq` (daily) or `sh600519,m60,<end>,<count>` (minute). */
export function tencentHistory(url: URL, nowSec: number): RestReply {
  const minute = url.pathname === '/appstock/app/kline/mkline';
  if (!minute && url.pathname !== '/appstock/app/fqkline/get') return notFound(url);
  const parts = (url.searchParams.get('param') ?? '').split(',');
  const [full = '', period = ''] = parts;
  const code = full.slice(2);
  // Like the real host: no Hong Kong minute bars.
  if (minute && full.startsWith('hk')) return { body: { code: -1, msg: 'param error', data: [] } };
  const [end, count, adjust] = minute ? [parts[2], parts[3], ''] : [parts[3], parts[4], parts[5]];
  const found = rows({
    code,
    period,
    hongKong: full.startsWith('hk'),
    adjustment: adjust === 'hfq' ? 'back' : adjust === 'qfq' || minute ? 'forward' : 'none',
    count: Number(count),
    keep: (stamp) => !end || (minute ? digits(stamp) < end : stamp <= end),
    nowSec,
  });
  const out = minute ? found.map(([stamp, ...rest]) => [digits(stamp), ...rest, {}]) : found;
  return { body: { code: 0, msg: '', data: { [full]: { [`${adjust}${period}`]: out } } } };
}

interface Listing {
  code: string;
  name: string;
  /** Eastmoney's market number and class, and Tencent's market and type. */
  market: string;
  classify: string;
  tencent: [string, string];
}

const listing = (code: string, name: string, market: string, classify: string, tencent: [string, string]): Listing => ({ code, name, market, classify, tencent });
const LISTINGS: Listing[] = [
  listing('600519', '贵州茅台', '1', 'AStock', ['sh', 'GP-A']),
  listing('600000', '浦发银行', '1', 'AStock', ['sh', 'GP-A']),
  listing('000001', '平安银行', '0', 'AStock', ['sz', 'GP-A']),
  listing('000001', '上证指数', '1', 'Index', ['sh', 'ZS']),
  listing('000300', '沪深300', '1', 'Index', ['sh', 'ZS']),
  listing('399006', '创业板指', '0', 'Index', ['sz', 'ZS']),
  listing('00700', '腾讯控股', '116', 'HK', ['hk', 'GP']),
  listing('HSI', '恒生指数', '100', 'HK', ['hk', 'ZS']),
];

const matching = (query: string): Listing[] => LISTINGS.filter((l) => l.code.toLowerCase().startsWith(query.toLowerCase()) || l.name.includes(query));

export function eastmoneySearch(url: URL): RestReply {
  if (url.pathname !== '/api/suggest/get') return notFound(url);
  const Data = matching(url.searchParams.get('input') ?? '').map((l) => ({ Code: l.code, Name: l.name, Classify: l.classify, MktNum: l.market }));
  return { body: { QuotationCodeTable: { Data: Data.length ? Data : null, Status: 0 } } };
}

export function tencentSearch(url: URL): RestReply {
  if (url.pathname !== '/s3/') return notFound(url);
  const escape = (s: string) => [...s].map((c) => (c.charCodeAt(0) < 128 ? c : `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)).join('');
  const hits = matching(url.searchParams.get('q') ?? '').map((l) => [l.tencent[0], l.code, escape(l.name), '', l.tencent[1]].join('~'));
  return { type: 'text/plain; charset=utf-8', body: `v_hint="${hits.join('^') || 'N'}";` };
}
