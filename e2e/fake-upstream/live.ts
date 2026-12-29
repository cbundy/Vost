/**
 * Live frames in the live providers' real formats (klines, and trades for Coinbase; MEXC's are
 * protobuf bytes), with the subscribe and ping messages each one speaks. One call to `frame()` per push.
 */
import { barAt, TIMEFRAME_SECONDS } from './data.ts';
import { coinbaseLevel2Subscription } from './orderFlow.ts';
import { bybitStep, gateStep, okxRow, okxStep } from './rest.ts';

/** What one socket asked for. */
export interface Subscription {
  symbol: string;
  step: number;
  /** Builds what one push sends at `nowSec`: a text frame, bytes for a binary one, or several text frames (or none). */
  frame(nowSec: number): string | Uint8Array | string[];
}

const forming = (symbol: string, step: number, nowSec: number) => barAt(symbol, Math.floor(nowSec / step) * step, step, nowSec);

/** Binance: the stream is chosen by the URL path `/ws/<symbol>@kline_<interval>` (futures: `/market/ws/...`). */
export function binanceSubscription(path: string): Subscription | null {
  const m = /^(?:\/market)?\/ws\/([^@/]+)@kline_([^/?]+)/.exec(path);
  const step = m ? TIMEFRAME_SECONDS[m[2]] : undefined;
  if (!m || !step) return null;
  const symbol = m[1].toUpperCase();
  return {
    symbol,
    step,
    frame(nowSec) {
      const b = forming(symbol, step, nowSec);
      const k = { t: b.time * 1000, T: b.time * 1000 + step * 1000 - 1, s: symbol, i: m[2], o: String(b.open), c: String(b.close), h: String(b.high), l: String(b.low), v: String(b.volume), x: false };
      return JSON.stringify({ e: 'kline', E: nowSec * 1000, s: symbol, k });
    },
  };
}

/** Kraken v2: `{method:'subscribe', params:{channel:'ohlc', symbol:[..], interval:<minutes>}}`. */
export function krakenSubscription(msg: unknown): Subscription | null {
  const m = msg as { method?: string; params?: { channel?: string; symbol?: string[]; interval?: number } };
  if (m?.method !== 'subscribe' || m.params?.channel !== 'ohlc' || !m.params.symbol?.[0] || !m.params.interval) return null;
  const symbol = m.params.symbol[0];
  const step = m.params.interval * 60;
  return {
    symbol,
    step,
    frame(nowSec) {
      const b = forming(symbol, step, nowSec);
      const data = [{ symbol, open: b.open, high: b.high, low: b.low, close: b.close, vwap: b.close, trades: 12, volume: b.volume, interval_begin: new Date(b.time * 1000).toISOString().replace('Z', '000Z'), interval: m.params!.interval, timestamp: new Date(nowSec * 1000).toISOString() }];
      return JSON.stringify({ channel: 'ohlc', type: 'update', timestamp: new Date(nowSec * 1000).toISOString(), data });
    },
  };
}

/** Bybit v5: `{op:'subscribe', args:['kline.<interval>.<symbol>']}`. */
export function bybitSubscription(msg: unknown): Subscription | null {
  const m = msg as { op?: string; args?: string[] };
  const topic = m?.op === 'subscribe' ? m.args?.[0] : undefined;
  const parts = topic?.split('.');
  if (!topic || parts?.[0] !== 'kline' || parts.length !== 3) return null;
  const step = bybitStep(parts[1]);
  if (!step) return null;
  const symbol = parts[2];
  return {
    symbol,
    step,
    frame(nowSec) {
      const b = forming(symbol, step, nowSec);
      const data = [{ start: b.time * 1000, end: b.time * 1000 + step * 1000 - 1, interval: parts[1], open: String(b.open), close: String(b.close), high: String(b.high), low: String(b.low), volume: String(b.volume), turnover: String(b.volume * b.close), confirm: false, timestamp: nowSec * 1000 }];
      return JSON.stringify({ topic, type: 'snapshot', ts: nowSec * 1000, data });
    },
  };
}

/** OKX business: `{op:'subscribe', args:[{channel:'candle<bar>', instId}]}`. */
export function okxSubscription(msg: unknown): Subscription | null {
  const m = msg as { op?: string; args?: Array<{ channel?: string; instId?: string }> };
  const arg = m?.op === 'subscribe' ? m.args?.[0] : undefined;
  const bar = arg?.channel?.startsWith('candle') ? arg.channel.slice('candle'.length) : undefined;
  const step = bar ? okxStep(bar) : undefined;
  if (!arg?.instId || !step) return null;
  const symbol = arg.instId;
  return {
    symbol,
    step,
    frame(nowSec) {
      return JSON.stringify({ arg, data: [okxRow(forming(symbol, step, nowSec), '0', symbol.endsWith('-SWAP'))] });
    },
  };
}

/**
 * Coinbase Exchange: `{type:'subscribe', product_ids:[..], channels:['matches']}`. The first frame is
 * the `last_match`, then one `match` per push, priced at the fake forming bar's close, with rising ids
 * and the maker's side in turn. `channels:['level2_batch']` is the order book (./orderFlow.ts).
 */
export function coinbaseSubscription(msg: unknown): Subscription | null {
  const m = msg as { type?: string; product_ids?: string[]; channels?: unknown[] };
  if (m?.type !== 'subscribe' || !m.product_ids?.[0]) return null;
  const symbol = m.product_ids[0];
  if (m.channels?.includes('level2_batch')) return coinbaseLevel2Subscription(symbol);
  if (!m.channels?.includes('matches')) return null;
  const step = 60;
  let tradeId = 1000;
  return {
    symbol,
    step,
    frame(nowSec) {
      const b = forming(symbol, step, nowSec);
      const first = tradeId === 1000;
      return JSON.stringify({
        type: first ? 'last_match' : 'match',
        trade_id: ++tradeId,
        sequence: tradeId * 10,
        maker_order_id: 'm',
        taker_order_id: 't',
        time: new Date(nowSec * 1000).toISOString().replace('Z', '000Z'),
        product_id: symbol,
        size: '0.01',
        price: String(b.close),
        side: tradeId % 2 === 0 ? 'sell' : 'buy',
      });
    },
  };
}

/** Protobuf wire format: a varint, and a field as a varint or as length-delimited bytes. */
export function varint(value: number): number[] {
  const out: number[] = [];
  let v = value;
  while (v >= 128) {
    out.push((v % 128) | 128);
    v = Math.floor(v / 128);
  }
  out.push(v);
  return out;
}
export const intField = (field: number, value: number): number[] => [...varint(field * 8), ...varint(value)];
export const bytesField = (field: number, value: string | number[]): number[] => {
  const bytes = typeof value === 'string' ? [...Buffer.from(value)] : value;
  return [...varint(field * 8 + 2), ...varint(bytes.length), ...bytes];
};

const MEXC_WS_STEPS: Record<string, number> = { Min1: 60, Min5: 300, Min15: 900, Min30: 1800, Min60: 3600, Hour4: 14400, Day1: 86400, Week1: 604800, Month1: 2592000 };

/** MEXC v3: `{method:'SUBSCRIPTION', params:['spot@public.kline.v3.api.pb@<symbol>@<interval>']}`; pushes are protobuf. */
export function mexcSubscription(msg: unknown): Subscription | null {
  const m = msg as { method?: string; params?: string[] };
  const channel = m?.method === 'SUBSCRIPTION' ? m.params?.[0] : undefined;
  const [prefix, symbol, interval, ...more] = channel?.split('@').slice(1) ?? [];
  const step = MEXC_WS_STEPS[interval];
  if (!channel || prefix !== 'public.kline.v3.api.pb' || !symbol || !step || more.length) return null;
  return {
    symbol,
    step,
    frame(nowSec) {
      const b = forming(symbol, step, nowSec);
      const kline = [
        ...bytesField(1, interval),
        ...intField(2, b.time),
        ...bytesField(3, String(b.open)),
        ...bytesField(4, String(b.close)),
        ...bytesField(5, String(b.high)),
        ...bytesField(6, String(b.low)),
        ...bytesField(7, String(b.volume)),
        ...bytesField(8, String(b.volume * b.close)),
        ...intField(9, b.time + step),
      ];
      // PushDataV3ApiWrapper: channel 1, symbol 3, symbolId 4, sendTime 6, publicSpotKline 308.
      return Uint8Array.from([...bytesField(1, channel), ...bytesField(3, symbol), ...bytesField(4, 'fake'), ...intField(6, nowSec * 1000), ...bytesField(308, kline)]);
    },
  };
}

/** Gate v4: `{channel:'spot.candlesticks', event:'subscribe', payload:[interval, pair]}`. */
export function gateSubscription(msg: unknown): Subscription | null {
  const m = msg as { channel?: string; event?: string; payload?: string[] };
  if (m?.channel !== 'spot.candlesticks' || m.event !== 'subscribe') return null;
  const [interval, symbol] = m.payload ?? [];
  const step = gateStep(interval);
  if (!symbol || !step) return null;
  return {
    symbol,
    step,
    frame(nowSec) {
      const b = forming(symbol, step, nowSec);
      const result = { t: String(b.time), v: String(b.volume * b.close), c: String(b.close), h: String(b.high), l: String(b.low), o: String(b.open), n: `${interval}_${symbol}`, a: String(b.volume), w: false };
      return JSON.stringify({ time: nowSec, channel: 'spot.candlesticks', event: 'update', result });
    },
  };
}

/** The reply to a subscribe, per provider (the real services acknowledge it). */
export function subscribeAck(host: string, msg: unknown): string | null {
  if (host === 'ws.kraken.com') return JSON.stringify({ method: 'subscribe', result: (msg as { params?: unknown }).params, success: true });
  if (host === 'stream.bybit.com') return JSON.stringify({ success: true, ret_msg: '', op: 'subscribe' });
  if (host === 'ws-feed.exchange.coinbase.com') {
    const { channels, product_ids } = msg as { channels?: string[]; product_ids?: string[] };
    return JSON.stringify({ type: 'subscriptions', channels: [{ name: channels?.[0], product_ids }] });
  }
  if (host === 'wbs-api.mexc.com') return JSON.stringify({ id: 0, code: 0, msg: (msg as { params?: string[] }).params?.join(',') });
  if (host === 'api.gateio.ws') return JSON.stringify({ channel: (msg as { channel?: string }).channel, event: 'subscribe', result: { status: 'success' } });
  if (host === 'ws.okx.com') return JSON.stringify({ event: 'subscribe', arg: (msg as { args?: unknown[] }).args?.[0] });
  return null;
}
