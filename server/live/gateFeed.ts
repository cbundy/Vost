/** Gate's `spot.candlesticks` websocket channel (JSON; `w` marks a closed window). */
import { GATE_INTERVALS } from '../providers/gate.ts';
import type { LiveFeed, ParsedKline } from './feeds.ts';

const WS_URL = 'wss://api.gateio.ws/ws/v4/';
const CHANNEL = 'spot.candlesticks';

type Frame = {
  channel?: string;
  event?: string;
  result?: { t: string; o: string; h: string; l: string; c: string; a: string; v: string; n: string; w?: boolean };
};

/**
 * `result.n` is `<interval>_<pair>`. `a` is the base volume and `v` the quote
 * volume (despite their names), matching columns 6 and 1 of a REST row.
 */
export function parseGateWs(raw: string, name: string): ParsedKline[] {
  const msg = JSON.parse(raw) as Frame;
  const d = msg.result;
  if (msg.channel !== CHANNEL || msg.event !== 'update' || !d || d.n !== name) return [];
  return [
    {
      candle: { time: Number(d.t), open: Number(d.o), high: Number(d.h), low: Number(d.l), close: Number(d.c), volume: Number(d.a) },
      closed: d.w === true,
    },
  ];
}

/** `null` when the timeframe has no Gate interval. */
export function gateFeed(symbol: string, timeframe: string): LiveFeed | null {
  const interval = GATE_INTERVALS[timeframe];
  if (!interval) return null;
  return {
    url: WS_URL,
    subscribe: JSON.stringify({ channel: CHANNEL, event: 'subscribe', payload: [interval, symbol] }),
    pingMs: 20000,
    ping: JSON.stringify({ channel: 'spot.ping' }),
    parse: (raw) => parseGateWs(raw, `${interval}_${symbol}`),
  };
}
