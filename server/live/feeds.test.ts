import { describe, expect, it } from 'vitest';
import { PROVIDER_CATALOG } from '../../shared/providerCatalog.ts';
import { parseGateWs } from './gateFeed.ts';
import { BINANCE_INTERVALS, liveFeed, krakenWsSymbol, parseBinanceWs, parseBybitWs, parseKrakenWs, parseOkxWs } from './feeds.ts';

describe('liveFeed', () => {
  it('has a feed for exactly the providers the catalog marks live, for every timeframe they list', () => {
    for (const info of PROVIDER_CATALOG) {
      const result = liveFeed(info.id, info.defaultSymbol, info.defaultTimeframe);
      expect('feed' in result, info.id).toBe(info.supportsLive);
      if (info.supportsLive) {
        for (const tf of info.timeframes) expect('feed' in liveFeed(info.id, info.defaultSymbol, tf), `${info.id} ${tf}`).toBe(true);
      }
    }
  });
  it('binance intervals cover every binance timeframe', () => {
    const info = PROVIDER_CATALOG.find((p) => p.id === 'binance')!;
    for (const tf of info.timeframes) expect(BINANCE_INTERVALS[tf]).toBeTruthy();
  });
  it('builds the binance urls with a fallback host', () => {
    const r = liveFeed('binance', 'BTCUSDT', '1m');
    expect('feed' in r && r.feed.url).toBe('wss://stream.binance.com:9443/ws/btcusdt@kline_1m');
    expect('feed' in r && r.feed.fallbackUrl).toBe('wss://data-stream.binance.vision/ws/btcusdt@kline_1m');
  });
  it('subscribes and pings as each exchange wants', () => {
    const kraken = liveFeed('kraken', 'XBTUSD', '1h');
    expect('feed' in kraken && JSON.parse(kraken.feed.subscribe as string)).toEqual({ method: 'subscribe', params: { channel: 'ohlc', symbol: ['BTC/USD'], interval: 60 } });
    expect('feed' in kraken && kraken.feed.pingMs).toBeUndefined();
    const bybit = liveFeed('bybit', 'BTCUSDT', '1d');
    expect('feed' in bybit && JSON.parse(bybit.feed.subscribe as string)).toEqual({ op: 'subscribe', args: ['kline.D.BTCUSDT'] });
    expect('feed' in bybit && bybit.feed.pingMs).toBe(20000);
    const okx = liveFeed('okx', 'BTC-USDT', '4h');
    expect('feed' in okx && JSON.parse(okx.feed.subscribe as string)).toEqual({ op: 'subscribe', args: [{ channel: 'candle4H', instId: 'BTC-USDT' }] });
    expect('feed' in okx && okx.feed.ping).toBe('ping');
  });
  it('words the errors the browser shows', () => {
    expect(liveFeed('binance', 'BTCUSDT', '1w')).toHaveProperty('feed');
    expect(liveFeed('binance', 'BTCUSDT', '7y')).toEqual({ error: 'Live data does not support 7y' });
    expect(liveFeed('kraken', 'XBTUSD', '1M')).toEqual({ error: 'Live data does not support 1M' });
    expect(liveFeed('nope', 'X', '1m')).toEqual({ error: 'Unknown provider "nope"' });
    expect(liveFeed('demo', 'X', '1m')).toHaveProperty('error');
  });
});

describe('Binance live', () => {
  it('parses a kline frame and ignores other frames', () => {
    const raw = JSON.stringify({ k: { t: 60000, o: '1', h: '2', l: '1', c: '2', v: '3', x: true } });
    expect(parseBinanceWs(raw)).toEqual([{ candle: { time: 60, open: 1, high: 2, low: 1, close: 2, volume: 3 }, closed: true }]);
    expect(parseBinanceWs('{"result":null,"id":1}')).toEqual([]);
  });
});

describe('Kraken live', () => {
  it('maps REST pair names to websocket symbols', () => {
    expect(krakenWsSymbol('XBTUSD')).toBe('BTC/USD');
    expect(krakenWsSymbol('ETHUSDT')).toBe('ETH/USDT');
    // v2 knows Dogecoin only as DOGE: `XDG/USD` is answered "Currency pair not supported" (checked live 2026-12-29).
    expect(krakenWsSymbol('XDGUSD')).toBe('DOGE/USD');
    expect(krakenWsSymbol('XDGXBT')).toBe('DOGE/BTC');
  });
  it('parses a ws ohlc frame', () => {
    const raw = JSON.stringify({ channel: 'ohlc', type: 'update', data: [{ symbol: 'BTC/USD', open: 10, high: 12, low: 9, close: 11, volume: 3, interval_begin: '2023-11-14T22:00:00.000000Z', interval: 60 }] });
    expect(parseKrakenWs(raw)).toEqual([{ candle: { time: 1699999200, open: 10, high: 12, low: 9, close: 11, volume: 3 }, closed: false }]);
    expect(parseKrakenWs('{"channel":"heartbeat"}')).toEqual([]);
  });
});

describe('Bybit live', () => {
  it('parses a ws kline frame', () => {
    const raw = JSON.stringify({ topic: 'kline.60.BTCUSDT', data: [{ start: 3_600_000, open: '1', high: '3', low: '0.5', close: '2', volume: '9', confirm: true }] });
    expect(parseBybitWs(raw)).toEqual([{ candle: { time: 3600, open: 1, high: 3, low: 0.5, close: 2, volume: 9 }, closed: true }]);
    expect(parseBybitWs('{"op":"pong"}')).toEqual([]);
  });
});

describe('OKX live', () => {
  const row = (ms: number, confirm = '1') => [String(ms), '1', '3', '0.5', '2', '9', '0', '0', confirm];
  it('parses ws frames, confirm flag and pong', () => {
    const raw = JSON.stringify({ arg: { channel: 'candle1H', instId: 'BTC-USDT' }, data: [row(3_600_000, '0')] });
    expect(parseOkxWs(raw)).toEqual([{ candle: { time: 3600, open: 1, high: 3, low: 0.5, close: 2, volume: 9 }, closed: false }]);
    expect(parseOkxWs(JSON.stringify({ arg: { channel: 'candle1H' }, data: [row(0, '1')] }))[0].closed).toBe(true);
    expect(parseOkxWs('pong')).toEqual([]);
  });
});

describe('perpetuals live', () => {
  const build = (provider: string, symbol: string, tf: string) => {
    const r = liveFeed(provider, symbol, tf);
    if (!('feed' in r)) throw new Error(r.error);
    return r.feed;
  };

  it('binance perps streams from the /market path, with no mirror', () => {
    const feed = build('binance-perps', 'BTCUSDT', '1m');
    expect(feed.url).toBe('wss://fstream.binance.com/market/ws/btcusdt@kline_1m');
    expect(feed.fallbackUrl).toBeUndefined();
    expect(feed.parse).toBe(parseBinanceWs);
  });
  it('bybit perps uses the linear socket with the spot subscribe and ping', () => {
    const feed = build('bybit-perps', 'BTCUSDT', '1h');
    expect(feed.url).toBe('wss://stream.bybit.com/v5/public/linear');
    expect(JSON.parse(feed.subscribe as string)).toEqual({ op: 'subscribe', args: ['kline.60.BTCUSDT'] });
    expect([feed.ping, feed.pingMs]).toEqual(['{"op":"ping"}', 20000]);
    expect(build('bybit', 'BTCUSDT', '1h').url).toBe('wss://stream.bybit.com/v5/public/spot');
  });
  it('okx perps takes the volume in coins, spot keeps vol, both on port 443', () => {
    const perp = build('okx-perps', 'BTC-USDT-SWAP', '1h');
    const spot = build('okx', 'BTC-USDT', '1h');
    expect([perp.url, spot.url]).toEqual(['wss://ws.okx.com/ws/v5/business', 'wss://ws.okx.com/ws/v5/business']);
    expect(JSON.parse(perp.subscribe as string)).toEqual({ op: 'subscribe', args: [{ channel: 'candle1H', instId: 'BTC-USDT-SWAP' }] });
    expect([perp.ping, perp.pingMs]).toEqual(['ping', 20000]);
    const frame = JSON.stringify({ arg: { channel: 'candle1H' }, data: [['3600000', '1', '3', '0.5', '2', '900', '9', '18', '0']] });
    expect(perp.parse(frame)[0].candle.volume).toBe(9);
    expect(spot.parse(frame)[0].candle.volume).toBe(900);
    expect(liveFeed('okx-perps', 'BTC-USDT', '1h')).toEqual({ error: 'BTC-USDT is not an OKX Perps symbol' });
  });
});

describe('coinbase feed', () => {
  it('pins the url and the matches subscription, with no ping', () => {
    const r = liveFeed('coinbase', 'BTC-USD', '1h');
    if (!('feed' in r)) throw new Error(r.error);
    expect(r.feed.url).toBe('wss://ws-feed.exchange.coinbase.com');
    expect(JSON.parse(r.feed.subscribe as string)).toEqual({ type: 'subscribe', product_ids: ['BTC-USD'], channels: ['matches'] });
    expect(r.feed.pingMs).toBeUndefined();
    expect(r.feed.onOpen).toBeTypeOf('function');
  });
  it('refuses a timeframe Coinbase has no candles for', () => {
    expect(liveFeed('coinbase', 'BTC-USD', '4h')).toEqual({ error: 'Live data does not support 4h' });
  });
});

describe('Hyperliquid live', () => {
  const meta = { universe: [{ name: 'BTC' }, { name: 'kPEPE' }] };
  const spotMeta = {
    tokens: [
      { name: 'USDC', index: 0 },
      { name: 'HYPE', index: 150 },
    ],
    universe: [{ name: '@107', tokens: [150, 0], index: 107 }],
  };
  const fakeFetch = (async (_url: string, init: RequestInit) => {
    const type = (JSON.parse(String(init.body)) as { type: string }).type;
    return new Response(JSON.stringify(type === 'meta' ? meta : spotMeta), { status: 200 });
  }) as unknown as typeof fetch;

  const build = (provider: string, symbol: string, tf = '1h') => {
    const r = liveFeed(provider, symbol, tf, { fetch: fakeFetch });
    if (!('feed' in r)) throw new Error(r.error);
    return r.feed;
  };
  const frame = (t: number, over: Record<string, unknown> = {}) =>
    JSON.stringify({ channel: 'candle', data: { t, T: t + 3_599_999, s: 'BTC', i: '1h', o: '1', c: '2', h: '3', l: '0.5', v: '4', n: 7, ...over } });

  it('resolves the exact subscribe message for a perp and for a spot pair', async () => {
    const perp = build('hyperliquid-perps', 'BTC');
    expect(perp.url).toBe('wss://api.hyperliquid.xyz/ws');
    expect(typeof perp.subscribe).toBe('function');
    expect(await (perp.subscribe as () => Promise<string>)()).toBe('{"method":"subscribe","subscription":{"type":"candle","coin":"BTC","interval":"1h"}}');
    const spot = build('hyperliquid-spot', 'HYPE/USDC');
    expect(await (spot.subscribe as () => Promise<string>)()).toBe('{"method":"subscribe","subscription":{"type":"candle","coin":"@107","interval":"1h"}}');
  });
  it('pings with a method ping every 20000 ms', () => {
    const feed = build('hyperliquid-perps', 'BTC');
    expect(feed.ping).toBe('{"method":"ping"}');
    expect(feed.pingMs).toBe(20000);
  });
  it('parses candle frames and ignores other coins, intervals and channels', async () => {
    const feed = build('hyperliquid-perps', 'BTC');
    await (feed.subscribe as () => Promise<string>)();
    expect(feed.parse(frame(3_600_000))).toEqual([{ candle: { time: 3600, open: 1, high: 3, low: 0.5, close: 2, volume: 4 }, closed: false }]);
    expect(feed.parse(frame(3_600_000, { s: 'ETH' }))).toEqual([]);
    expect(feed.parse(frame(3_600_000, { i: '1m' }))).toEqual([]);
    expect(feed.parse('{"channel":"subscriptionResponse","data":{"method":"subscribe"}}')).toEqual([]);
    expect(feed.parse('{"channel":"pong"}')).toEqual([]);
  });
  it('matches the resolved coin, not the typed symbol (kpepe -> kPEPE)', async () => {
    const feed = build('hyperliquid-perps', 'KPEPE');
    await (feed.subscribe as () => Promise<string>)();
    expect(feed.parse(frame(0, { s: 'kPEPE' }))).toHaveLength(1);
  });
  it('closes a candle when a newer one arrives, and resets on reopen', async () => {
    const feed = build('hyperliquid-perps', 'BTC');
    await (feed.subscribe as () => Promise<string>)();
    expect(feed.parse(frame(3_600_000, { c: '2' }))).toHaveLength(1);
    expect(feed.parse(frame(3_600_000, { c: '5' }))).toEqual([{ candle: { time: 3600, open: 1, high: 3, low: 0.5, close: 5, volume: 4 }, closed: false }]);
    const next = feed.parse(frame(7_200_000));
    expect(next.map((k) => [k.candle.time, k.candle.close, k.closed])).toEqual([
      [3600, 5, true],
      [7200, 2, false],
    ]);
    feed.onOpen!({} as never);
    expect(feed.parse(frame(10_800_000)).map((k) => k.closed)).toEqual([false]);
  });
  it('refuses a timeframe it has no interval for', () => {
    expect(liveFeed('hyperliquid-spot', 'HYPE/USDC', '7y')).toEqual({ error: 'Live data does not support 7y' });
  });
});

const liveOf = (provider: string, symbol: string, tf: string) => {
  const r = liveFeed(provider, symbol, tf);
  if ('error' in r) throw new Error(r.error);
  return r.feed;
};

describe('MEXC live', () => {
  // Recorded from wss://wbs-api.mexc.com/ws (spot@public.kline.v3.api.pb@BTCUSDT@Min1) on 2026-12-27.
  const head = '0a2873706f74407075626c69632e6b6c696e652e76332e6170692e70624042544355534454404d696e311a07425443555344542220326662393432313534656634346134616232656639386338616662366134613728';
  const first = `${head}f0fed5caab34a213500a044d696e3110b0fcc5d9061a0834393731342e3437220734393734392e352a0834393736302e3535320834393731342e34363a0a322e333537353536333142093131373235302e303848ecfcc5d906`;
  const nextMinute = `${head}daa7d8caab34a2134f0a044d696e3110ecfcc5d9061a0834393735302e3437220734393735392e342a0834393735392e3431320834393734362e36353a0a302e3336383132343639420831383331352e363348a8fdc5d906`;
  const bytes = (hex: string) => new Uint8Array(Buffer.from(hex, 'hex'));
  const candle = { time: 1798405680, open: 49714.47, high: 49760.55, low: 49714.46, close: 49749.5, volume: 2.35755631 };

  it('subscribes to the protobuf kline channel and pings well under the idle cut', () => {
    const feed = liveOf('mexc', 'BTCUSDT', '1h');
    expect(feed.url).toBe('wss://wbs-api.mexc.com/ws');
    expect(JSON.parse(feed.subscribe as string)).toEqual({ method: 'SUBSCRIPTION', params: ['spot@public.kline.v3.api.pb@BTCUSDT@Min60'] });
    expect(JSON.parse(feed.ping!)).toEqual({ method: 'PING' });
    expect(feed.pingMs).toBe(20000);
    expect(liveFeed('mexc', 'BTCUSDT', '2h')).toEqual({ error: 'Live data does not support 2h' });
  });

  it('decodes a recorded push and closes the candle when the window moves on', () => {
    const feed = liveOf('mexc', 'BTCUSDT', '1m');
    expect(feed.parseBinary!(bytes(first))).toEqual([{ candle, closed: false }]);
    expect(feed.parseBinary!(bytes(nextMinute))).toEqual([
      { candle, closed: true },
      { candle: { time: 1798405740, open: 49750.47, high: 49759.41, low: 49746.65, close: 49759.4, volume: 0.36812469 }, closed: false },
    ]);
    expect(feed.parseBinary!(bytes(first))).toEqual([]); // stale
  });

  it('forgets the previous candle on a new connection', () => {
    const feed = liveOf('mexc', 'BTCUSDT', '1m');
    feed.parseBinary!(bytes(nextMinute));
    feed.onOpen!(undefined as never);
    expect(feed.parseBinary!(bytes(first))).toEqual([{ candle, closed: false }]);
  });

  it('ignores another symbol, another interval, acks, pongs and broken bytes', () => {
    expect(liveOf('mexc', 'ETHUSDT', '1m').parseBinary!(bytes(first))).toEqual([]);
    expect(liveOf('mexc', 'BTCUSDT', '5m').parseBinary!(bytes(first))).toEqual([]);
    const feed = liveOf('mexc', 'BTCUSDT', '1m');
    for (let n = 0; n < first.length / 2; n++) expect(feed.parseBinary!(bytes(first).subarray(0, n)), `${n} bytes`).toEqual([]);
    expect(feed.parseBinary!(new Uint8Array([0xff, 0xff, 0xff]))).toEqual([]);
    expect(feed.parse('{"id":0,"code":0,"msg":"spot@public.kline.v3.api.pb@BTCUSDT@Min1"}')).toEqual([]);
    expect(feed.parse('{"id":0,"code":0,"msg":"PONG"}')).toEqual([]);
  });
});

describe('Gate live', () => {
  // Recorded from wss://api.gateio.ws/ws/v4/ (spot.candlesticks, ["1m","BTC_USDT"]) on 2026-12-27.
  const forming =
    '{"time":1798405716,"time_ms":1798405716646,"channel":"spot.candlesticks","event":"update","result":{"t":"1798405680","v":"660646.2479254","c":"49751.3","h":"49759.2","l":"49713.4","o":"49713.4","n":"1m_BTC_USDT","a":"13.280696","w":false}}';
  const closed =
    '{"time":1798405740,"time_ms":1798405740439,"channel":"spot.candlesticks","event":"update","result":{"t":"1798405680","v":"939236.0576384","c":"49754.6","h":"49762","l":"49713.4","o":"49713.4","n":"1m_BTC_USDT","a":"18.879572","w":true}}';

  it('subscribes with [interval, pair] and pings spot.ping', () => {
    const feed = liveOf('gate', 'BTC_USDT', '1w');
    expect(feed.url).toBe('wss://api.gateio.ws/ws/v4/');
    expect(JSON.parse(feed.subscribe as string)).toEqual({ channel: 'spot.candlesticks', event: 'subscribe', payload: ['7d', 'BTC_USDT'] });
    expect(JSON.parse(feed.ping!)).toEqual({ channel: 'spot.ping' });
    expect(feed.pingMs).toBe(20000);
    expect(feed.parseBinary).toBeUndefined();
    expect(liveFeed('gate', 'BTC_USDT', '1M')).toEqual({ error: 'Live data does not support 1M' });
  });

  it('parses recorded pushes, forming and closed, with the base volume', () => {
    const feed = liveOf('gate', 'BTC_USDT', '1m');
    expect(feed.parse(forming)).toEqual([{ candle: { time: 1798405680, open: 49713.4, high: 49759.2, low: 49713.4, close: 49751.3, volume: 13.280696 }, closed: false }]);
    expect(feed.parse(closed)[0]).toMatchObject({ closed: true, candle: { close: 49754.6, volume: 18.879572 } });
  });

  it('ignores acks, pongs, other channels and other subscriptions', () => {
    expect(parseGateWs('{"channel":"spot.candlesticks","event":"subscribe","payload":["1m","BTC_USDT"],"result":{"status":"success"}}', '1m_BTC_USDT')).toEqual([]);
    expect(parseGateWs('{"channel":"spot.pong","event":"","result":null}', '1m_BTC_USDT')).toEqual([]);
    expect(parseGateWs(forming.replace('spot.candlesticks', 'spot.tickers'), '1m_BTC_USDT')).toEqual([]);
    expect(parseGateWs(forming, '5m_BTC_USDT')).toEqual([]);
  });
});
