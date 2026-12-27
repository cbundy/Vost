/**
 * MEXC's kline websocket. Acks and pongs are JSON text; candles are pushed only
 * as protobuf (binary) frames, `PushDataV3ApiWrapper` holding a
 * `PublicSpotKlineV3Api` (schemas: github.com/mexcdevelop/websocket-proto). The
 * stream has no close flag: a candle counts as closed once a frame with a newer
 * `windowStart` arrives.
 */
import type { LiveFeed, ParsedKline } from './feeds.ts';
import { readFields, type ProtoFields } from './protobuf.ts';

const WS_URL = 'wss://wbs-api.mexc.com/ws';

/** Timeframe -> MEXC websocket interval (spelled unlike the REST one). */
export const MEXC_WS_INTERVALS: Record<string, string> = {
  '1m': 'Min1',
  '5m': 'Min5',
  '15m': 'Min15',
  '30m': 'Min30',
  '1h': 'Min60',
  '4h': 'Hour4',
  '1d': 'Day1',
  '1w': 'Week1',
  '1M': 'Month1',
};

/** Field numbers of the wrapper message. */
const WRAPPER = { symbol: 3, publicSpotKline: 308 };
/** Field numbers of the kline message. */
const KLINE = { interval: 1, windowStart: 2, open: 3, close: 4, high: 5, low: 6, volume: 7 };

const decoder = new TextDecoder();
const text = (fields: ProtoFields, field: number): string | undefined => {
  const v = fields.get(field);
  return v instanceof Uint8Array ? decoder.decode(v) : undefined;
};

/** `null` when the timeframe has no MEXC interval. */
export function mexcFeed(symbol: string, timeframe: string): LiveFeed | null {
  const interval = MEXC_WS_INTERVALS[timeframe];
  if (!interval) return null;
  /** The newest candle seen on this connection. */
  let last: ParsedKline['candle'] | undefined;

  const push = (bytes: Uint8Array): ParsedKline[] => {
    const wrapper = readFields(bytes);
    const body = wrapper.get(WRAPPER.publicSpotKline);
    if (!(body instanceof Uint8Array) || text(wrapper, WRAPPER.symbol) !== symbol) return [];
    const k = readFields(body);
    if (text(k, KLINE.interval) !== interval) return [];
    const num = (field: number): number => Number(text(k, field) ?? NaN);
    const candle = {
      time: Number(k.get(KLINE.windowStart)),
      open: num(KLINE.open),
      high: num(KLINE.high),
      low: num(KLINE.low),
      close: num(KLINE.close),
      volume: num(KLINE.volume),
    };
    if (!Object.values(candle).every(Number.isFinite)) return [];
    const previous = last;
    if (previous && candle.time < previous.time) return []; // a stale frame
    last = candle;
    const out: ParsedKline[] = [];
    if (previous && candle.time > previous.time) out.push({ candle: previous, closed: true });
    out.push({ candle, closed: false });
    return out;
  };

  return {
    url: WS_URL,
    subscribe: JSON.stringify({ method: 'SUBSCRIPTION', params: [`spot@public.kline.v3.api.pb@${symbol}@${interval}`] }),
    // MEXC drops a connection after a minute without data.
    pingMs: 20000,
    ping: JSON.stringify({ method: 'PING' }),
    onOpen: () => {
      last = undefined;
    },
    // Text frames are only subscribe acks and pongs.
    parse: () => [],
    parseBinary: (data) => {
      try {
        return push(data);
      } catch {
        return []; // a malformed frame
      }
    },
  };
}
