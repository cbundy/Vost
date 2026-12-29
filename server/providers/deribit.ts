/**
 * Deribit's public options data (no key): the calls behind `/api/options`,
 * parsed into plain rows. Deribit quotes option prices in the coin itself and IV
 * in percent; the rows carry USD and decimals. See docs/DATA-SOURCES.md.
 */
import { DVOL_MAX_ROWS, type DvolResolution, type OptionsCurrency, type OptionTrade } from '../../shared/options.ts';
import { UpstreamError } from './errors.ts';
import { upstreamJson, type UpstreamContext } from './upstream.ts';

const HOST = 'www.deribit.com';
const BASE = `https://${HOST}/api/v2/public`;
/** The most trades Deribit answers at once. */
const TRADE_PAGE = 1000;
export const DVOL_DAYS = 7;
/** The most DVOL candles Deribit answers at once (seen on the live API; its reference states none). */
const DVOL_PAGE = 1000;
/** Enough pages for the row cap, with one to spare: a `continuation` that never ends stops here. */
export const DVOL_MAX_PAGES = Math.ceil(DVOL_MAX_ROWS / DVOL_PAGE) + 1;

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

function trade(r: Row): OptionTrade {
  const side = text(r, 'direction');
  if (side !== 'buy' && side !== 'sell') throw bad(`unknown direction ${side}`);
  const amount = need(r, 'amount');
  return {
    id: text(r, 'trade_id'),
    instrument: text(r, 'instrument_name'),
    side,
    size: num(r.contracts) ?? amount,
    premium: need(r, 'price') * amount * need(r, 'index_price'),
    iv: need(r, 'iv') / 100,
    time: need(r, 'timestamp'),
    combo: Boolean(r.combo_id) || (num(r.block_trade_leg_count) ?? 0) > 1,
    block: Boolean(r.block_trade_id),
  };
}

export interface DeribitTradePage {
  /** Oldest first. */
  trades: OptionTrade[];
  /** Deribit has newer trades in the asked range than this page's. */
  more: boolean;
}

/**
 * The option trades from `from` to `to`, oldest first, in at most `maxPages` pages. A page starts at the time
 * of the one before's newest trade, so trades of that millisecond come again: the caller drops repeats by `id`.
 */
export async function* deribitTradesSince(currency: OptionsCurrency, from: number, to: number, ctx: UpstreamContext, maxPages: number): AsyncGenerator<DeribitTradePage> {
  let start = from;
  for (let page = 0; page < maxPages; page++) {
    const result = await call('get_last_trades_by_currency_and_time', { currency, kind: 'option', start_timestamp: start, end_timestamp: to, count: TRADE_PAGE, sorting: 'asc' }, ctx);
    if (!isRow(result) || typeof result.has_more !== 'boolean') throw bad('unexpected answer');
    const trades = rows(result.trades).map(trade);
    yield { trades, more: result.has_more };
    if (!result.has_more) return;
    // A whole page within one millisecond would be asked for again and again: step past it instead.
    const newest = trades.at(-1)?.time ?? start;
    start = newest > start ? newest : start + 1;
  }
}

/** The index price: spot, in USD. */
export async function deribitIndexPrice(currency: OptionsCurrency, ctx: UpstreamContext): Promise<number> {
  const result = await call('get_index_price', { index_name: `${currency.toLowerCase()}_usd` }, ctx);
  if (!isRow(result)) throw bad('unexpected answer');
  const price = need(result, 'index_price');
  if (price <= 0) throw bad('index_price is not positive');
  return price;
}

/** The `[time ms, close]` of a `get_volatility_index_data` result, whose entries are [time, open, high, low, close]. */
function dvolCloses(result: unknown): Array<[number, number]> {
  const data = isRow(result) ? result.data : undefined;
  if (!Array.isArray(data)) throw bad('unexpected answer');
  return data.map((c: unknown) => {
    const time = Array.isArray(c) ? num(c[0]) : null;
    const close = Array.isArray(c) ? num(c[4]) : null;
    if (time === null || close === null) throw bad('unexpected DVOL row');
    return [time, close];
  });
}

/** Hourly DVOL closes of the `DVOL_DAYS` before `now`. */
export async function deribitDvol(currency: OptionsCurrency, ctx: UpstreamContext, now: number): Promise<Array<[number, number]>> {
  return dvolCloses(await call('get_volatility_index_data', { currency, start_timestamp: now - DVOL_DAYS * 86_400_000, end_timestamp: now, resolution: 3600 }, ctx));
}

/**
 * The `[time ms, close]` of every DVOL candle that starts from `startMs` to `endMs`, ascending. Deribit answers the
 * newest page first; its `continuation` is the `end_timestamp` of the next older one.
 */
export async function deribitDvolRange(
  currency: OptionsCurrency,
  ctx: UpstreamContext,
  { startMs, endMs, resolution }: { startMs: number; endMs: number; resolution: DvolResolution },
): Promise<Array<[number, number]>> {
  const closes = new Map<number, number>();
  let end = endMs;
  for (let page = 0; page < DVOL_MAX_PAGES; page++) {
    const result = await call('get_volatility_index_data', { currency, start_timestamp: startMs, end_timestamp: end, resolution: resolution === 86_400 ? '1D' : resolution }, ctx);
    for (const [time, close] of dvolCloses(result)) if (time >= startMs && time <= endMs) closes.set(time, close);
    const next = (result as Row).continuation;
    if (next !== null && num(next) === null) throw bad('unexpected continuation');
    if (next === null || (next as number) < startMs) return [...closes].sort((a, b) => a[0] - b[0]);
    end = next as number;
  }
  throw bad(`DVOL did not end within ${DVOL_MAX_PAGES} pages`);
}
