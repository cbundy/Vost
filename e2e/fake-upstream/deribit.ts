/**
 * Deribit's public options API in its real shape: a small deterministic chain
 * around a fixed spot, for BTC and ETH. Prices are in the coin, IV in percent.
 * The expiries are 08:00 UTC, 2, 9 and 30 days from today, so they stay ahead.
 */
import type { RestReply } from './rest.ts';

const SPOT: Record<string, number> = { BTC: 100_000, ETH: 4_000 };
const EXPIRY_DAYS = [2, 9, 30];
/** Strikes as a share of spot. */
const STRIKES = [0.8, 0.9, 0.95, 1, 1.05, 1.1, 1.2];
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

interface FakeOption {
  instrument_name: string;
  strike: number;
  option_type: 'call' | 'put';
  expiration_timestamp: number;
  days: number;
}

function chain(currency: string, nowSec: number): FakeOption[] {
  const today = Math.floor(nowSec / 86_400) * 86_400;
  return EXPIRY_DAYS.flatMap((days) => {
    const expiry = (today + days * 86_400 + 8 * 3600) * 1000;
    const date = new Date(expiry);
    const code = `${date.getUTCDate()}${MONTHS[date.getUTCMonth()]}${String(date.getUTCFullYear()).slice(2)}`;
    return STRIKES.flatMap((share) =>
      (['call', 'put'] as const).map((type) => {
        // Whole dollars, as Deribit lists them: 100000 * 1.1 alone is 110000.00000000001.
        const strike = Math.round(SPOT[currency] * share);
        return { instrument_name: `${currency}-${code}-${strike}-${type === 'call' ? 'C' : 'P'}`, strike, option_type: type, expiration_timestamp: expiry, days };
      }),
    );
  });
}

function summaryRow(o: FakeOption, spot: number) {
  const distance = o.strike / spot - 1;
  const markIv = 55 + Math.abs(distance) * 60 - distance * 20;
  const spread = (markIv / 100) * Math.sqrt(o.days / 365);
  const intrinsic = Math.max(0, o.option_type === 'call' ? -distance : distance);
  const mark = intrinsic + 0.4 * spread * Math.exp(-((distance / spread) ** 2) / 2) + 0.0002;
  return {
    instrument_name: o.instrument_name,
    bid_price: Number((mark * 0.98).toFixed(5)),
    ask_price: Number((mark * 1.02).toFixed(5)),
    mark_price: mark,
    mark_iv: Number(markIv.toFixed(2)),
    open_interest: Math.round(1000 - Math.abs(distance) * 3000 + (o.option_type === 'call' ? 200 : 0)),
    volume: 10,
    underlying_price: spot,
    interest_rate: 0,
    quote_currency: o.instrument_name.split('-')[0],
  };
}

/** Deribit's DVOL resolutions, in seconds. */
const DVOL_STEPS: Record<string, number> = { '1': 1, '60': 60, '3600': 3600, '43200': 43_200, '1D': 86_400 };
const DVOL_PAGE = 1000;

/** One trade, or one group of trades, every two minutes: about 800 a day, so a day fits one page of 1000. */
const TRADE_SLOT_MS = 120_000;

/**
 * The trades from `start` to `end`, oldest first. Each is fixed by its time slot, so asking twice answers the
 * same ids. Every hour holds a two-leg combo, a sweep of three fills and a block of 25 contracts on the nearest
 * expiry's lowest put, which over a day is more than its open interest.
 */
function trades(currency: string, nowSec: number, start: number, end: number): Array<Record<string, unknown>> {
  const options = chain(currency, nowSec);
  const spot = SPOT[currency];
  const out: Array<Record<string, unknown>> = [];
  for (let slot = Math.ceil(start / TRADE_SLOT_MS); slot * TRADE_SLOT_MS <= end; slot++) {
    let fill = 0;
    const add = (option: FakeOption, direction: 'buy' | 'sell', amount: number, extra: Record<string, unknown> = {}) => {
      const row = summaryRow(option, spot);
      out.push({ trade_id: `${currency}-${slot}-${fill++}`, timestamp: slot * TRADE_SLOT_MS, instrument_name: option.instrument_name, direction, amount, contracts: amount, price: Number(row.mark_price.toFixed(4)), iv: row.mark_iv, index_price: spot, ...extra });
    };
    const option = options[slot % options.length];
    const side = slot % 2 ? 'sell' : 'buy';
    const kind = slot % 30;
    if (kind === 0) {
      const combo = { combo_id: `${currency}-COMBO-${slot}` };
      add(option, 'buy', 2, combo);
      add(options[(slot + 2) % options.length], 'sell', 2, combo);
    } else if (kind === 10) add(options[1], 'buy', 25, { block_trade_id: `${currency}-BLOCK-${slot}`, block_trade_leg_count: 1 });
    else if (kind === 20) for (const amount of [3, 2, 1]) add(option, side, amount);
    else add(option, side, 1 + (slot % 5));
  }
  return out;
}

export function deribit(url: URL, nowSec: number): RestReply {
  const method = url.pathname.replace('/api/v2/public/', '');
  const currency = method === 'get_index_price' ? (url.searchParams.get('index_name') ?? '').replace('_usd', '').toUpperCase() : (url.searchParams.get('currency') ?? '');
  const spot = SPOT[currency];
  if (!spot) return { status: 400, body: { jsonrpc: '2.0', error: { code: -32602, message: 'Invalid params' } } };
  const result = (value: unknown): RestReply => ({ body: { jsonrpc: '2.0', result: value } });
  const nowMs = nowSec * 1000;

  if (method === 'get_instruments') {
    return result(chain(currency, nowSec).map(({ days: _days, ...o }) => ({ ...o, contract_size: 1, kind: 'option', quote_currency: currency })));
  }
  if (method === 'get_book_summary_by_currency') return result(chain(currency, nowSec).map((o) => summaryRow(o, spot)));
  if (method === 'get_index_price') return result({ index_price: spot, estimated_delivery_price: spot });
  if (method === 'get_last_trades_by_currency_and_time') {
    const start = Number(url.searchParams.get('start_timestamp'));
    const end = Math.min(Number(url.searchParams.get('end_timestamp')), nowMs);
    const count = Number(url.searchParams.get('count') ?? 10);
    const all = trades(currency, nowSec, start, end);
    if (url.searchParams.get('sorting') !== 'asc') all.reverse();
    return result({ trades: all.slice(0, count), has_more: all.length > count });
  }
  if (method === 'get_volatility_index_data') {
    const resolution = DVOL_STEPS[url.searchParams.get('resolution') ?? ''];
    if (!resolution) return { status: 400, body: { jsonrpc: '2.0', error: { code: -32602, message: 'Invalid params' } } };
    const step = resolution * 1000;
    const first = Math.ceil(Number(url.searchParams.get('start_timestamp')) / step) * step;
    const last = Math.floor(Math.min(Number(url.searchParams.get('end_timestamp')), nowMs) / step) * step;
    // The newest page first, as Deribit answers it; `continuation` ends the next older one.
    const from = Math.max(first, last - (DVOL_PAGE - 1) * step);
    const data: number[][] = [];
    for (let t = from; t <= last; t += step) {
      // A wave of a few days on a slower one of some months, so a year has a range to rank in.
      const close = Number((55 + 5 * Math.sin(t / 36_000_000) + 8 * Math.sin(t / 4_000_000_000)).toFixed(2));
      data.push([t, close, close + 0.5, close - 0.5, close]);
    }
    return result({ data, continuation: from > first ? from - step : null });
  }
  return { status: 404, body: { error: `the fake upstream has nothing at ${url.pathname}` } };
}
