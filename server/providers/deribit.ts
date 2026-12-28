/**
 * Deribit's public options data (no key): the five calls behind `/api/options`,
 * parsed into plain rows. Deribit quotes option prices in the coin itself and IV
 * in percent; the rows carry USD and decimals. See docs/DATA-SOURCES.md.
 */
import type { OptionsCurrency, OptionTrade } from '../../shared/options.ts';
import { UpstreamError } from './errors.ts';
import { upstreamJson, type UpstreamContext } from './upstream.ts';

const HOST = 'www.deribit.com';
const BASE = `https://${HOST}/api/v2/public`;
export const TRADE_COUNT = 100;
export const DVOL_DAYS = 7;

/** The static facts of one option. */
export interface DeribitInstrument {
  name: string;
  strike: number;
  expiry: number;
  type: 'call' | 'put';
  /** Coins per contract (1 on BTC and ETH). */
  contractSize: number;
}

/** The market of one option, from the book summary. */
export interface DeribitBook {
  name: string;
  /** USD: the coin price times `forward`. */
  bid: number | null;
  ask: number | null;
  mark: number | null;
  markIv: number | null;
  openInterest: number;
  volume: number;
  /** Deribit's `underlying_price` for the instrument's expiry, in USD. */
  forward: number;
}

type Row = Record<string, unknown>;

const bad = (what: string): UpstreamError => new UpstreamError('deribit', HOST, null, what);

const isRow = (v: unknown): v is Row => typeof v === 'object' && v !== null;

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** A field every usable row has; its absence means the answer is not what we read. */
function need(row: Row, field: string): number {
  const v = num(row[field]);
  if (v === null) throw bad(`answer without ${field}`);
  return v;
}

function text(row: Row, field: string): string {
  const v = row[field];
  if (typeof v !== 'string') throw bad(`answer without ${field}`);
  return v;
}

function rows(v: unknown): Row[] {
  if (!Array.isArray(v) || !v.every(isRow)) throw bad('unexpected answer');
  return v;
}

/** One public method: the JSON-RPC `result`; an `error` or a missing result is an `UpstreamError`. */
async function call(method: string, params: Record<string, string | number>, ctx: UpstreamContext): Promise<unknown> {
  const query = new URLSearchParams(Object.entries(params).map(([k, v]): [string, string] => [k, String(v)]));
  const body = await upstreamJson<unknown>('deribit', `${BASE}/${method}?${query}`, ctx);
  if (!isRow(body)) throw bad('unexpected answer');
  if (body.error !== undefined) throw bad(`${method}: ${JSON.stringify(body.error).slice(0, 180)}`);
  if (body.result === undefined) throw bad(`${method}: answer without result`);
  return body.result;
}

export async function deribitInstruments(currency: OptionsCurrency, ctx: UpstreamContext): Promise<DeribitInstrument[]> {
  return rows(await call('get_instruments', { currency, kind: 'option' }, ctx)).map((r) => {
    const type = text(r, 'option_type');
    if (type !== 'call' && type !== 'put') throw bad(`unknown option_type ${type}`);
    return { name: text(r, 'instrument_name'), strike: need(r, 'strike'), expiry: need(r, 'expiration_timestamp'), type, contractSize: need(r, 'contract_size') };
  });
}

/** Rows without a forward are left out: their coin prices cannot be turned into USD. */
export async function deribitBook(currency: OptionsCurrency, ctx: UpstreamContext): Promise<DeribitBook[]> {
  return rows(await call('get_book_summary_by_currency', { currency, kind: 'option' }, ctx)).flatMap((r) => {
    const forward = num(r.underlying_price);
    if (forward === null || forward <= 0) return [];
    const usd = (field: string): number | null => {
      const coin = num(r[field]);
      return coin === null ? null : coin * forward;
    };
    const iv = num(r.mark_iv);
    return [
      {
        name: text(r, 'instrument_name'),
        bid: usd('bid_price'),
        ask: usd('ask_price'),
        mark: usd('mark_price'),
        markIv: iv === null ? null : iv / 100,
        openInterest: num(r.open_interest) ?? 0,
        volume: num(r.volume) ?? 0,
        forward,
      },
    ];
  });
}

export async function deribitTrades(currency: OptionsCurrency, ctx: UpstreamContext): Promise<OptionTrade[]> {
  const result = await call('get_last_trades_by_currency', { currency, kind: 'option', count: TRADE_COUNT, sorting: 'desc' }, ctx);
  return rows(isRow(result) ? result.trades : undefined).map((r) => {
    const side = text(r, 'direction');
    if (side !== 'buy' && side !== 'sell') throw bad(`unknown direction ${side}`);
    const amount = need(r, 'amount');
    return {
      instrument: text(r, 'instrument_name'),
      side,
      size: num(r.contracts) ?? amount,
      premium: need(r, 'price') * amount * need(r, 'index_price'),
      iv: need(r, 'iv') / 100,
      time: need(r, 'timestamp'),
    };
  });
}

/** The index price: spot, in USD. */
export async function deribitIndexPrice(currency: OptionsCurrency, ctx: UpstreamContext): Promise<number> {
  const result = await call('get_index_price', { index_name: `${currency.toLowerCase()}_usd` }, ctx);
  if (!isRow(result)) throw bad('unexpected answer');
  const price = need(result, 'index_price');
  if (price <= 0) throw bad('index_price is not positive');
  return price;
}

/** Hourly DVOL closes of the `DVOL_DAYS` before `now`. */
export async function deribitDvol(currency: OptionsCurrency, ctx: UpstreamContext, now: number): Promise<Array<[number, number]>> {
  const result = await call('get_volatility_index_data', { currency, start_timestamp: now - DVOL_DAYS * 86_400_000, end_timestamp: now, resolution: 3600 }, ctx);
  const data = isRow(result) ? result.data : undefined;
  if (!Array.isArray(data)) throw bad('unexpected answer');
  // Each entry is [time, open, high, low, close].
  return data.map((c: unknown) => {
    const time = Array.isArray(c) ? num(c[0]) : null;
    const close = Array.isArray(c) ? num(c[4]) : null;
    if (time === null || close === null) throw bad('unexpected DVOL row');
    return [time, close];
  });
}
