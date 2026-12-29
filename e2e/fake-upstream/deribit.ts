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
  if (method === 'get_last_trades_by_currency') {
    const options = chain(currency, nowSec);
    const count = Math.min(Number(url.searchParams.get('count') ?? 10), options.length);
    const trades = options.slice(0, count).map((o, i) => {
      const row = summaryRow(o, spot);
      return { timestamp: nowMs - i * 60_000, instrument_name: o.instrument_name, direction: i % 2 ? 'sell' : 'buy', amount: 1 + (i % 5), contracts: 1 + (i % 5), price: Number(row.mark_price.toFixed(4)), iv: row.mark_iv, index_price: spot };
    });
    return result({ trades, has_more: false });
  }
  if (method === 'get_volatility_index_data') {
    const start = Number(url.searchParams.get('start_timestamp'));
    const end = Number(url.searchParams.get('end_timestamp'));
    const data: number[][] = [];
    for (let t = Math.ceil(start / 3_600_000) * 3_600_000; t <= end; t += 3_600_000) {
      const close = Number((55 + 5 * Math.sin(t / 36_000_000)).toFixed(2));
      data.push([t, close, close + 0.5, close - 0.5, close]);
    }
    return result({ data, continuation: null });
  }
  return { status: 404, body: { error: `the fake upstream has nothing at ${url.pathname}` } };
}
