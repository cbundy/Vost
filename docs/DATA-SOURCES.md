# Data sources survey

Reference for the market-data providers Vost supports or could add. Issue #11 (Coinbase, Kraken, Bybit, OKX providers) should use this as its reference.

How to read it:

- Keyless endpoints were each called once on 2026-10-23 from the dev container. The result is in the "Checked" line of each section.
- Limits are quoted from each provider's own docs (linked per section). Where a limit is from memory of the docs and the page was not read for this survey, it is marked "verify". Free-tier limits change often; check the linked page before building.
- "Server hosts" are the hosts a server adapter in `server/providers/` calls. Since the server makes every REST call, browser CORS no longer decides whether a provider works; the "Browser CORS (checked)" column is kept as a survey fact.
- "Today" means a provider is in `shared/providerCatalog.ts` with an adapter in `server/providers/`.

## Time ranges

`GET /api/history` takes an optional `from` (unix seconds). With it, `bars` is optional and ignored, and every remote provider returns exactly the candles with `from <= time <= to`, ascending, no duplicates; `to` defaults to now and a later `to` is clamped to now. With `to` and `bars` but no `from`, the result is `bars` candles ending at `to`. A span of more than 20000 bars (`floor((to - from) / interval seconds) + 1`, a month counted as 30 days) is a 400 advising a shorter span or a larger timeframe. A span with no candles is a 404 naming the provider, symbol and span; a span only partly covered by history returns what exists. A series the server records is served from the server's own candle store under the same contract, fetching from the exchange only what the store lacks.

## Built timeframes

A timeframe a provider lacks is built by the server from its nearest lower native timeframe whose bars nest exactly in it, and the picker offers it marked (`4h *`). `timeframes` in the catalog stays the native list; `builtTimeframes` is derived from it (`shared/timeframes.ts`): Coinbase 30m (from 15m), 4h (from 1h), 1w and 1M (from 1d), Kraken 1M (from 1d), Gate 1M (from 1d), Yahoo 4h (from 1h), China and Hong Kong 4h (from 1h). A built bar is the open of the first base bar, the close of the last, the highest high, the lowest low and the summed volume, stamped at its bucket start. The `/api/history` contract above is unchanged: a request for a built timeframe reads the base timeframe (through the candle store when it is recorded) in chunks of at most 20000 base bars, newest first, and answers ascending, without duplicates, with the provider's 404 wording naming the built timeframe.

Calendar rules:
- Crypto providers use UTC: intraday and daily buckets are multiples of their length, weeks start on Monday 00:00 UTC, months on the 1st 00:00 UTC. (Kraken's own weekly bars start on Thursday; Kraken 1w is native and is not rebuilt.)
- Yahoo uses the exchange calendar from the chart `meta` (`exchangeTimezoneName` and the regular session start): a trading day is the exchange-local date and 4h buckets count from that day's session open, so a US stock gets 9:30-13:30 and 13:30-16:00 ET, DST included.
- No partial bar passes as complete: the base fetch reaches one bucket before the oldest wanted bar and the oldest bucket present is dropped. Only the newest bar, still forming, may be partial, as with native bars.
- Live candles of a built timeframe are built by the server from the live stream of its base timeframe, which is shared with any chart on that base. Each update sends the whole higher bar. On every connect and reconnect the bar in progress is seeded from the base history (so it never looks smaller than the real one; a failed seed is retried every 15 s and nothing is shown for that bar meanwhile). The bar is closed once, when the first base update of the next bucket arrives (no close flag is needed).

### Custom intervals

`/api/history` and `/api/live` also take any interval written as a number and a unit: `<N>m`, `<N>h`, `<N>d`, `<N>w` or `<N>M` (months), N a positive integer without leading zeros, at most 1440 minutes, 168 hours, 365 days, 52 weeks or 12 months (checked on the spelling as written). Only the canonical spelling is accepted: whole hours and whole days are folded (`120m` is `2h`, `1440m` is `1d`, `48h` is `2d`, `168h` is `7d`; `7d` and `12M` stay). A value that does not parse, or is not canonical, is a 400 before any upstream call; so is a canonical interval the provider can neither serve nor build (`<Provider> does not support timeframe <tf>`). `/api/providers` does not list them.

- Base: the largest native timeframe below the interval that nests. For minutes, hours and days, a native timeframe of at most a day whose length divides the interval; for weeks, any native timeframe of at most a day (never native 1w, which starts on other days on some exchanges); for months, one of at most a day or native 1M.
- Buckets (UTC): a minute/hour interval that divides a day is a multiple of its length; one shorter than a day that does not (7h) restarts at each UTC midnight, so the day's last bucket is shorter; an hour interval longer than a day (36h) counts from 1970-01-01 00:00 UTC. `Nd` counts N-day buckets from 1970-01-01, `Nw` N-week buckets from Monday 1970-01-05, `NM` N-month buckets from January 1970 (3M is calendar quarters, 12M calendar years).
- Buckets (session calendar): `Nd`, `Nw` and `NM` count the same way over exchange-local days and are stamped at the session open of their first day; minute/hour intervals of at most a day count from each day's session open; an hour interval longer than a day uses the UTC rule.
- Live: a canonical interval with a base streams through the built live folder on the base timeframe's shared socket, as a built timeframe does.
- In the app: the interval picker's **Custom** form takes a number and a unit letter and previews the canonical name and its base. It refuses a value outside the limits above and one the provider can neither serve nor build. A used interval that the provider does not list is saved (at most 20, in `prefs.v1` as `customTimeframes`), marked `*` when it is built; on a provider that cannot serve it, it is disabled in the grid and left out of the legend's list; the demo provider generates any interval directly. Removing one moves every chart showing it to the provider's default timeframe.

### The "Build higher timeframes from lower ones" setting

Both `GET /api/history` and `GET /api/live` take an optional `source`: absent or `native` serves the exchange's own bars as above; `built` builds every timeframe above the provider's lowest one from the next lower native timeframe that nests (Binance chains 4h from 1h, 1d from 4h, 1w and 1M from 1d). The lowest native timeframe, and any timeframe that is built anyway, behave as without it. Any other value is a 400 naming the allowed values (on `/api/live` a JSON 400 before any event-stream header). A built live bar shares the base timeframe's upstream socket with any chart open on that base. The client keeps the choice in its saved preferences (`buildTimeframes`, off by default), shows it as a toggle next to the timeframe picker (in the More menu on narrower screens), and marks every built option with `*` while it is on. CSV datasets and the demo provider ignore it; watchlist quotes stay native.

### One live stream per tab

`GET /api/live?sub=<key>&sub=<key>...` serves several subscriptions on one event stream, so a grid of live charts uses one browser connection. A key is `<provider>:<timeframe>:<source>:<symbol>` (`source` is `native` or `built`; the symbol is everything after the third `:`), URL-encoded per parameter. Duplicate keys collapse to one; more than 16 distinct keys is a JSON 400. Every `status`, `kline` and `log` event carries `sub: <key>`. A key the server cannot serve gets one tagged `status` with `fatal: true` and the other keys keep streaming; the response ends only when every key failed. The client changes the set make-before-break (the new stream opens before the old one closes) so the charts that stay are not interrupted. The older query (`provider`, `symbol`, `timeframe`, `source`) is still served, with untagged events.

### Order flow: trades and the order book

`GET /api/orderflow?sub=<key>&sub=<key>...` is a second event stream, for Binance, Binance Perps, Coinbase, Bybit, Bybit Perps, OKX, OKX Perps, Kraken, Gate, MEXC, Hyperliquid Perps and Hyperliquid Spot. A key is `<provider>:<symbol>` (the symbol is everything after the first `:`), URL-encoded per parameter. Duplicate keys collapse to one; no key, or more than 8 distinct keys, is a JSON 400, and any method but GET a JSON 405. Every event carries `sub: <key>`:

| Event | Data |
|---|---|
| `status` | `status` (`connecting`, `live`, `reconnecting`, `error`), sometimes `detail` (a log line or the reason) and `fatal` |
| `trades` | `trades`: a list of `{time, price, size, side}`, `time` in milliseconds, `side` the aggressor (`buy` or `sell`) |
| `liquidations` | Binance Perps, Bybit Perps and OKX Perps only: `liquidations`, a list of `{time, price, size, side}`, `size` in the base coin, `side` that of the forced order (`sell` closed a long) |
| `book` | `bids` and `asks` as `[price, size]`, best first, at most 1000 levels a side, and `seq` |
| `bookDelta` | the changed levels as `bids` and `asks` (size 0 removes one) and the `seq` of the `book` they apply to |

`trades`, `liquidations` and `bookDelta` are each sent at most every 100 ms. No past liquidations are sent. A full `book` with a new `seq` is sent on joining and after every resync or reconnect. A key of another provider gets one fatal `status` with the detail "No order flow for this market", a malformed key one with "Malformed order flow subscription"; the other keys keep streaming and the response ends only when every key failed. A `: ping` comment goes out every 15 s.

The server keeps one pair of exchange sockets (trades, book) per market, and a third for liquidations where there are any, shared by every subscriber, keeps the book itself (every level it learns), and closes them when the last subscriber leaves. The status is `live` only when all of them are. Its log lines start with `[orderflow]`.

- Binance: trades from `<symbol>@aggTrade` (`m: true`, the buyer is the maker, is a sell), the book from `<symbol>@depth@100ms`, and on futures liquidations from [`<symbol>@forceOrder`](https://developers.binance.com/docs/derivatives/usds-margined-futures/websocket-market-streams/Liquidation-Order-Streams) on the `/market` route: at most one a second per symbol, the largest (`S` is the order's side, `q` its quantity, `ap` its average fill price). Spot uses `wss://stream.binance.com:9443/ws/...` (mirror `data-stream.binance.vision`) and `GET /api/v3/depth?symbol=&limit=1000`; futures use `wss://fstream.binance.com/market/ws/...` for trades, `wss://fstream.binance.com/public/ws/...` for the book and `GET https://fapi.binance.com/fapi/v1/depth`.
- Binance book sync, on every connection, as [Binance documents it](https://developers.binance.com/docs/binance-spot-api-docs/web-socket-streams#how-to-manage-a-local-order-book-correctly): buffer the diffs and fetch the snapshot. Spot drops diffs with `u <= lastUpdateId`, the first applied one must have `U <= lastUpdateId + 1`, and each next one `U` = previous `u` + 1. Futures drop diffs with `u < lastUpdateId`, the first applied one must have `U <= lastUpdateId`, and each next one `pu` = previous `u`. A gap drops the book and syncs again without closing the socket. A failed or too old snapshot is retried with backoff, and a market asks for at most one snapshot per 5 s.
- Coinbase: trades from the `matches` channel (`side` is the maker's, so the aggressor is the other one; `last_match` is ignored), the book from `level2_batch` (the public form of `level2`): a `snapshot`, then `l2update`s that set the size of single levels. The channel has no sequence numbers; a reconnect brings a fresh snapshot.
- Bybit: `wss://stream.bybit.com/v5/public/spot` (perps: `/linear`), ping `{"op":"ping"}` every 20 s. Trades from [`publicTrade.<symbol>`](https://bybit-exchange.github.io/docs/v5/websocket/public/trade) (`S` is the taker's side), the book from [`orderbook.200.<symbol>`](https://bybit-exchange.github.io/docs/v5/websocket/public/orderbook): a `snapshot` replaces the book (also `u` = 1, after a restart of Bybit's service), and each `delta` must have the previous `u` + 1 (consecutive in recordings of both spot and linear). Linear liquidations come from [`allLiquidation.<symbol>`](https://bybit-exchange.github.io/docs/v5/websocket/public/all-liquidation) (`S` is the side of the closed position, so `Buy` is a forced sell; `p` is the bankruptcy price).
- OKX: `wss://ws.okx.com/ws/v5/public`, ping `ping` every 20 s. Trades from [`trades`](https://www.okx.com/docs-v5/en/#order-book-trading-market-data-ws-trades-channel) (`side` is the taker's), the book from `books` (400 levels): a `snapshot`, then `update`s whose `prevSeqId` equals the previous `seqId` (an equal `seqId` with no levels is a heartbeat). OKX [deprecated the checksum](https://www.okx.com/docs-v5/log_en/) on 2026-06-23 and sends 0; a non-zero one is still checked (signed CRC32 of the top 25 levels, bid and ask in turn, as `price:size`). OKX Perps sizes are contracts, turned into coins with `ctVal * ctMult` from `GET /api/v5/public/instruments?instType=SWAP&instId=`. Perps liquidations come from [`liquidation-orders`](https://www.okx.com/docs-v5/en/#public-data-websocket-liquidation-orders-channel) with `instType: SWAP`, which carries every swap, so only the market's own `instId` is kept (`side` is the order's, `bkPx` the bankruptcy price, `sz` contracts).
- Kraken: `wss://ws.kraken.com/v2`. Trades from [`trade`](https://docs.kraken.com/api/docs/websocket-v2/trade) with `snapshot: false` (`side` is the taker's), the book from [`book` at depth 1000](https://docs.kraken.com/api/docs/guides/spot-ws-book-v2): a `snapshot`, then `update`s. Levels pushed past the depth are cut by Vost, and after each message the CRC32 of the top 10 asks then bids must equal `checksum`; each number is written with the pair's `pair_decimals` / `lot_decimals` from `GET https://api.kraken.com/0/public/AssetPairs?pair=`, point and leading zeros dropped.
- Gate: `wss://api.gateio.ws/ws/v4/`, ping `spot.ping` every 20 s. Trades from [`spot.trades`](https://www.gate.com/docs/developers/apiv4/ws/en/#public-trades-channel) (`side` is the taker's, time `create_time_ms`), the book from `spot.order_book_update` (`100ms`) synced to `GET https://api.gateio.ws/api/v4/spot/order_book?currency_pair=&limit=1000&with_id=true` by the Binance spot rule (`id` is the snapshot id, `U`/`u` the update range). On 2026-12-29 that REST answer was cached for up to about 70 s (`limit=100` was not), so syncing retries until the snapshot is new enough, typically 30-60 s.
- MEXC: `wss://wbs-api.mexc.com/ws`, ping `PING` every 20 s, protobuf frames ([schemas](https://github.com/mexcdevelop/websocket-proto)). Trades from `spot@public.aggre.deals.v3.api.pb@100ms@<symbol>` (`tradeType` 1 buy, 2 sell, by the taker), the book from `spot@public.aggre.depth.v3.api.pb@100ms@<symbol>` synced to `GET https://api.mexc.com/api/v3/depth?symbol=&limit=1000` (`lastUpdateId`, `fromVersion`/`toVersion`) by the Binance spot rule. The first snapshot is asked for a second after the first diff, because the REST API can trail the stream.
- Hyperliquid: `wss://api.hyperliquid.xyz/ws`, ping `{"method":"ping"}` every 20 s. Trades from `trades` for the resolved coin ([`B` buy, `A` sell](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/notation); the history batch sent on subscribe is left out), the book from `l2Book`: every frame is the whole top 20 a side, so the changes are worked out from the previous frame. The docs say it is pushed per block at least 0.5 s apart; on 2026-12-29 it came every 2 to 18 s.
- Bybit, OKX and Kraken resync by unsubscribing and subscribing the book again on the same socket, Gate and MEXC by fetching a new snapshot; either way at most once per 5 s per market.

### Trade history

`GET /api/trades?provider=<id>&symbol=<sym>&before=<ms>` answers one page of the trades before that moment, and `GET /api/trades?provider=<id>&symbol=<sym>&cursor=<next>` each older page. It serves every provider with order flow: Binance, Binance Perps, Coinbase, Bybit, Bybit Perps, OKX, OKX Perps, Kraken, Gate, MEXC, Hyperliquid Perps and Hyperliquid Spot. Exactly one of `before` (a non-negative integer in milliseconds; a later value counts as now) and `cursor` is given. The symbol is trimmed and upper-cased. Only GET and HEAD are allowed (anything else is a JSON 405).

The answer is JSON without indentation, in columns: `{ t: number[], p: number[], q: number[], s: string, next: string | null, depthMs: number }`. Trade `i` is time `t[i]` (ms), price `p[i]`, size `q[i]` and aggressor `s[i]` (`b` buy, `s` sell). Trades ascend by time, then by the exchange's trade id (MEXC and Bybit Perps have none that grows with time, so the order of their reply stands in), and all are strictly before `before`. Sizes are in the base coin (OKX Perps contracts are converted as the live feed converts them). `shared/tradeHistory.ts` has the type and `decodeTradeHistory`.

- **Cursor**: `next` is an opaque string that the server makes and reads. It pages by exchange trade id (MEXC, whose rows have no id and whole-second times, by second and place in it), so trades sharing a millisecond or second at a page edge are neither lost nor repeated. It is null when the exchange has nothing older, the page reached `depthMs`, or the exchange gives its latest trades only. The one loss: a second in which MEXC has 1000 trades or more gives its latest 1000.
- **Depth**: `depthMs` is how far back from now the server serves an exchange's trades. A `before` or cursor older than that answers an empty page with `next: null`.

  | Exchange | Depth (found 2026-12-29) |
  |---|---|
  | Binance, Binance Perps, Coinbase, OKX, OKX Perps, Kraken, Gate, MEXC | 24 hours |
  | Bybit (spot) | the latest 60 trades only |
  | Bybit Perps | the latest 1000 trades only |
  | Hyperliquid Perps, Hyperliquid Spot | the latest 10 trades only |

  For Bybit and Hyperliquid that is all their public interfaces give. Each answer is one page with `next: null`, and its `depthMs` is now minus the oldest trade the exchange returned (0 when it returned none). A `before` older than that answers an empty page.
- **Bounds**: at most 5000 trades and 6 exchange calls per page, within 10 s in all. A page can hold fewer trades than 5000, or none, and still have a `next`: the call limit was reached (Coinbase has no way to jump to a moment, so a `before` hours back is walked to from the newest trade), and the next page goes on from there. OKX gives 100 trades a call, so its pages hold a few hundred.
- **Cache**: in memory, by provider, symbol and `before` or cursor. A page whose window ends more than 60 s ago is kept until 200 newer pages push it out; a newer one, and every page of latest trades only, for 3 s. Identical requests in flight share one load, and failures are not kept.
- **Errors**: 400 for a bad query or an unknown provider; 404 for a provider without order flow, or a symbol the exchange does not have; 502 naming the exchange for an upstream failure or "trade history timed out". After HTTP 429 or 418 from an exchange, or a rate limit reported in the body of a 200 reply (Kraken, Bybit, OKX), its history answers 502 "is rate limiting trade history" for 30 s without calling it; the start of each pause is logged with `[trades]`.

Things to know with the setting on:
- Built daily bars for stocks (Yahoo) can differ slightly from the exchange's official daily bars.
- OKX's own daily bars use UTC+8 days; built ones use UTC days.
- History is shorter on providers with short lower-timeframe history: Yahoo 1m covers about 7 days, and Kraken keeps 720 bars per timeframe, so the higher timeframes reach back less far.

A probe on live data is in `docs/spikes/built-timeframes/`: Binance 4h, 1w and 1M built from lower bars equal the native ones exactly.

## Update rates

Checked 2026-11-05 against each provider's public docs. This is how often the exchange pushes an update on the live stream Vost uses. Vost adds no throttling, batching or delay between an exchange frame and the browser event: each frame is forwarded as an SSE `kline` event at once. The server sends a `: ping` keepalive to each browser stream every 15 s.

| Provider | Push rate of the stream Vost uses | Source |
|---|---|---|
| Binance | `<symbol>@kline_<interval>`: every 2000 ms (1000 ms for `1s`), per the docs | [Kline streams](https://developers.binance.com/docs/binance-spot-api-docs/web-socket-streams) |
| Binance Perps | `<symbol>@kline_<interval>`: a frame about every 250-500 ms on BTCUSDT 1m, as observed on 2026-12-27 (the docs page could not be read) | [Kline streams](https://developers.binance.com/docs/derivatives/usds-margined-futures/websocket-market-streams/Kline-Candlestick-Streams) |
| Bybit, Bybit Perps | `kline.<interval>.<symbol>`: push frequency 1-60 s, per the docs (the page does not give a rate per category) | [Kline](https://bybit-exchange.github.io/docs/v5/websocket/public/kline) |
| OKX, OKX Perps | `candle<bar>`: not confirmed; the page could not be read in full on the check date | [Candlesticks channel](https://www.okx.com/docs-v5/en/#order-book-trading-market-data-ws-candlesticks-channel) |
| Kraken | v2 `ohlc`: an update on each trade event, no fixed interval, per the docs | [ohlc](https://docs.kraken.com/api/docs/websocket-v2/ohlc) |
| Coinbase | `matches`: a message per trade (the docs describe it as "a trade occurred between two orders" and say messages can be dropped); Vost builds the candle itself | [Channels](https://docs.cdp.coinbase.com/exchange/websocket-feed/channels) |
| MEXC | `spot@public.kline.v3.api.pb`: rate not found in the docs; observed on 2026-12-27: about one push a second on BTCUSDT 1m (80 candle updates in 80 s), protobuf frames | [Spot v3 docs](https://mexcdevelop.github.io/apidocs/spot_v3_en/) |
| Gate | `spot.candlesticks`: rate not found in the docs; observed on 2026-12-27: about one push every 2 s on BTC_USDT 1m (39 candle updates in 80 s) | [Spot websocket](https://www.gate.com/docs/developers/apiv4/ws/en/) |
| Hyperliquid | `candle`: not documented | [Subscriptions](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/websocket/subscriptions) |

Yahoo Finance, China and Hong Kong and the Demo provider have no live stream.

## Summary

| Source | Assets | Key | Live / websocket | Max candles per request | Browser CORS (checked) | Supported today |
|---|---|---|---|---|---|---|
| Binance | Crypto spot | No | Yes (ws) | 1000 | Yes (`*`) | Yes |
| Binance Perps | USDT perpetual futures | No | Yes (ws) | 1000 used (1500 allowed) | Not checked (Vost server calls it) | Yes |
| Yahoo Finance | Stocks, ETFs, indices, FX, crypto | No | No (delayed) | Range based | No | Yes |
| China and Hong Kong (Eastmoney, Tencent) | Shanghai, Shenzhen and Hong Kong stocks and indices | No | No (delayed) | Range based (Tencent: 640 daily, 800 minute) | Not checked (Vost server calls it) | Yes |
| Stooq | Stocks, indices, FX, crypto | No | No | Whole history (CSV) | Bot check blocks | No (dropped 2026-10-29) |
| Coinbase Exchange | Crypto spot | No | Yes (ws trades, candles built by Vost) | 300 | Yes (`*`) | Yes |
| Kraken | Crypto spot | No | Yes (ws) | 720 | No | Yes |
| Bybit | Crypto spot, derivatives | No | Yes (ws) | 1000 | Echoes origin | Yes (spot and USDT perps) |
| OKX | Crypto spot, derivatives | No | Yes (ws) | 100 (history) | Echoes origin | Yes (spot and USDT perps) |
| MEXC | Crypto spot | No | Yes (ws, protobuf) | 500 | Not checked (Vost server calls it) | Yes (spot) |
| Gate | Crypto spot | No | Yes (ws) | 1000 (latest 10000 served) | Not checked (Vost server calls it) | Yes (spot) |
| Hyperliquid | Crypto perps and spot | No | Yes (ws) | 5000 (latest 5000 kept) | Not checked (Vost server calls it) | Yes (perps and spot) |
| Alpha Vantage | Stocks, FX, crypto | Free key | No | Full / compact series | Not checked (needs key) | No |
| Twelve Data | Stocks, FX, crypto, ETFs | Free key | Websocket (paid tiers, verify) | 5000 | Not checked (needs key) | No |
| Finnhub | Stocks, FX, crypto | Free key | Yes (ws trades) | Varies | Not checked (needs key) | No |
| Tiingo | Stocks, ETFs, FX, crypto | Free key | Yes (ws, IEX) | Date range | Not checked (needs key) | No |

The crypto rankings behind the market lists come from CoinGecko and CoinMarketCap (see their section); they provide no candles.

Recommended next: Twelve Data and Alpha Vantage as the free-key equity and FX sources. Finnhub and Tiingo are lower priority (see their sections).

## Binance (supported)

- Assets: crypto spot pairs (`BTCUSDT`).
- Symbol listing: `GET /api/v3/exchangeInfo`.
- Candles: `GET /api/v3/klines?symbol=&interval=&limit=&endTime=`.
- Timeframes: 1s, 1m, 3m, 5m, 15m, 30m, 1h, 2h, 4h, 6h, 8h, 12h, 1d, 3d, 1w, 1M.
- History: 1000 per request, paginate backwards with `endTime`; overall back to the pair's listing date. A span (`from`/`to`) starts at `endTime = to*1000 + 999` and pages back until the oldest kline is at or before `from`.
- Rate limits: weight based, 6000 weight per minute per IP (reported by `exchangeInfo`); a klines call costs 2 weight. [Docs](https://developers.binance.com/docs/binance-spot-api-docs/rest-api/general-api-information).
- Server hosts: `api.binance.com`, falling back to `data-api.binance.vision`. The `.com` host is region blocked in some countries; `data-api.binance.vision` is the market-data-only mirror. The browser does not call these (CORS `*` was observed).
- Live: websocket `wss://stream.binance.com:9443/ws/<symbol>@kline_<interval>` (used by Vost). [Docs](https://developers.binance.com/docs/binance-spot-api-docs/web-socket-streams).
- Order flow: `@aggTrade`, `@depth@100ms` and `GET /api/v3/depth` (see [order flow](#order-flow-trades-and-the-order-book)). Checked 2026-12-28.
- Trade history: `GET /api/v3/aggTrades?symbol=&fromId=&startTime=&endTime=&limit=` (at most 1000 rows, ascending; `m: true` is a sell), falling back to `data-api.binance.vision`; weight 4 per call (see [trade history](#trade-history)). Vost keeps a `startTime`-`endTime` window under an hour and pages back with `fromId`. [Docs](https://developers.binance.com/docs/binance-spot-api-docs/rest-api/market-data-endpoints). Checked 2026-12-29.
- Key: none for market data.
- ToS: market data is for personal use; redistribution needs Binance's permission. [Terms](https://www.binance.com/en/terms).
- Checked 2026-10-23: `api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1h&limit=1000` returned 200 with 1000 candles; `data-api.binance.vision` same path returned 200 with 1000 candles; `data-api.binance.vision/api/v3/exchangeInfo?symbol=BTCUSDT` returned 200.

## Binance Perps (supported)

"Binance Perps" (`binance-perps`) shares its adapter file with Binance spot.

- Assets: USDT-margined perpetual futures (`BTCUSDT`), including the TradFi perpetuals on gold, stocks and the like (`XAUUSDT`, `TSLAUSDT`).
- Symbol listing: `GET /fapi/v1/exchangeInfo`, keeping `status` TRADING, `quoteAsset` USDT and `contractType` `PERPETUAL` or `TRADIFI_PERPETUAL`. Dated quarterly futures and USDC or coin quoted contracts are left out.
- Candles: `GET /fapi/v1/klines?symbol=&interval=&limit=&endTime=`, the same row format as spot.
- Mark price and funding: `GET /fapi/v1/premiumIndex?symbol=` (`markPrice`, `lastFundingRate`, `nextFundingTime`); it does not carry the funding interval. An unknown symbol answers HTTP 400 with code -1121. Checked 2026-12-27. [Docs](https://developers.binance.com/docs/derivatives/usds-margined-futures/market-data/rest-api/Mark-Price).
- Timeframes: Vost offers 1m, 5m, 15m, 30m, 1h, 4h, 1d, 1w, 1M.
- History: Vost asks for 1000 per request (weight 5; 1500 is allowed but weighs 10) and paginates backwards with `endTime`, back to the contract's listing (BTCUSDT daily bars start on 2019-09-08). Spans work as on spot.
- Rate limits: 2400 request weight per minute per IP (reported by `exchangeInfo`). [Docs](https://developers.binance.com/docs/derivatives/usds-margined-futures/market-data/rest-api/Kline-Candlestick-Data).
- Server hosts: `fapi.binance.com` only; there is no market-data mirror for futures. Binance region blocks it in some countries.
- Live: websocket `wss://fstream.binance.com/market/ws/<symbol>@kline_<interval>`. The `/market` part is required: the bare `/ws/` path connects and sends nothing. [Docs](https://developers.binance.com/docs/derivatives/usds-margined-futures/websocket-market-streams/Kline-Candlestick-Streams).
- Order flow: `/market/ws/<symbol>@aggTrade`, `/market/ws/<symbol>@forceOrder` (liquidations), `/public/ws/<symbol>@depth@100ms` and `GET /fapi/v1/depth` (see [order flow](#order-flow-trades-and-the-order-book)). Checked 2026-12-28.
- Trade history: `GET /fapi/v1/aggTrades`, with the parameters and rows of spot; `startTime` and `endTime` together must span less than an hour, and only the last 2 days are served (an older `fromId` is HTTP 400, code -4166). Weight 20 per call (see [trade history](#trade-history)). [Docs](https://developers.binance.com/docs/derivatives/usds-margined-futures/market-data/rest-api/Compressed-Aggregate-Trades-List). Checked 2026-12-29.
- Key: none for market data.
- ToS: as Binance spot. [Terms](https://www.binance.com/en/terms).
- Checked 2026-12-27: `klines?symbol=BTCUSDT&interval=1h&limit=1000` returned 200 with 1000 candles; `exchangeInfo` returned 983 symbols (517 `PERPETUAL` and 259 `TRADIFI_PERPETUAL` are USDT and TRADING); the websocket above streamed kline frames.

## Yahoo Finance (supported)

- Assets: stocks, ETFs, indices, FX, crypto, worldwide exchanges.
- Symbol listing: no list; search with `GET /v1/finance/search?q=`.
- Candles: `GET /v8/finance/chart/<symbol>?interval=&range=`.
- Timeframes: 1m, 2m, 5m, 15m, 30m, 60m/1h, 1d, 5d, 1wk, 1mo, 3mo. No 4h natively: Vost builds it from 1h (see Built timeframes).
- History: intraday is capped (1m about 7 days, sub-hour about 60 days, 1h about 2 years); daily and up goes back to listing. Undocumented limits as observed by the community; Yahoo publishes no official API docs. A span uses `period1=from&period2=to+1` instead of `range=`; `range=max` makes Yahoo coarsen bars to 1mo/3mo, so full history is asked with `period1=0` and a reply of another granularity than asked is an error; an intraday `from` older than the depth above is a 400 naming the earliest time served.
- Rate limits: unpublished; HTTP 429 when exceeded, and datacenter IPs are throttled harder.
- Server hosts: `query1.finance.yahoo.com` (no CORS headers, so only a server can call it).
- Live: none. Quotes are delayed on some exchanges, see [Market delays](#market-delays).
- Market facts: `GET /v8/finance/chart/<symbol>?interval=1d&range=1d` for the chart `meta` (currency, exchange, time zone, today's session), cached 15 minutes; a history fetch fills the same cache.
- Key: none.
- ToS: the API is unofficial and for personal use only; no redistribution. [Yahoo terms](https://legal.yahoo.com/us/en/yahoo/terms/otos/index.html).
- Checked 2026-10-23: `query1.finance.yahoo.com/v8/finance/chart/AAPL?interval=1d&range=1mo` returned 200 with chart JSON; `/v1/finance/search?q=apple` returned 200 with quotes.

## China and Hong Kong: Eastmoney and Tencent (supported)

Provider `cn-hk`: Shanghai (SSE), Shenzhen (SZSE) and Hong Kong (HKEX) stocks and indices. Adapter in `server/providers/cnhk/`.

### Symbols

`<EXCH>:<CODE>[:<ADJ>]`, parsed by `shared/cnhk.ts` for server and client, in any letter case. EXCH is `SSE`, `SZSE` or `HKEX`. CODE is 6 digits on SSE and SZSE; 5 digits or `HSI`, `HSCEI`, `HSTECH` on HKEX. ADJ is `back` or `none`; without it prices are forward adjusted. A bare code infers the exchange (`6` is SSE, `0` and `3` are SZSE, 5 digits are HKEX). Anything else is a 400.

| Adjustment | Eastmoney `fqt` | Tencent `fqkline` | Legend |
|---|---|---|---|
| forward | 1 | `qfq` | fwd adj |
| back | 2 | `hfq` | back adj |
| none | 0 | (empty) | unadj |

The adjustment is in the symbol because every reader (chart, alerts, Pine, server jobs, MCP) passes the symbol along. Forward adjustment is additive for cash dividends, so old prices can be negative.

### Endpoints

| Use | Request |
|---|---|
| Eastmoney candles | `GET https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=&klt=&fqt=&end=&lmt=&fields1=&fields2=f51..f57`. `secid` is `1.` for SSE, `0.` for SZSE, `116.` for HK stocks, `100.HSI`, `100.HSCEI`, `124.HSTECH`. `klt`: 1, 5, 15, 30, 60, 101, 102, 103 |
| Tencent daily, weekly, monthly | `GET https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=<sh\|sz\|hk><code>,<day\|week\|month>,,<end date>,<count>,<qfq\|hfq\|>` (at most 640 rows; older ones by moving the end date) |
| Tencent minutes | `GET https://ifzq.gtimg.cn/appstock/app/kline/mkline?param=<code>,<m1\|m5\|m15\|m30\|m60>,<end stamp>,<count>` (at most 800 rows below the end stamp) |
| Eastmoney search | `GET https://searchapi.eastmoney.com/api/suggest/get?input=&type=14&token=&count=` |
| Tencent search | `GET https://smartbox.gtimg.cn/s3/?v=2&q=&t=all` |

- Timeframes: 1m, 5m, 15m, 30m, 1h, 1d, 1w, 1M.
- Minute rows are stamped with the bar's **end**; Vost moves each to its start (the end minus the interval, never before the previous row's end, which gives Hong Kong's 11:30-12:00 half hour, and never before the 9:30 open). Weekly and monthly rows are dated by their last trading day; Vost stamps them at the bucket start, where a bar built from days is stamped.
- Volume is passed through: lots of 100 shares on SSE and SZSE, shares on HKEX.
- Built 2h and 4h count from the 9:30 open and ignore the lunch break (11:30-13:00 mainland, 12:00-13:00 Hong Kong).

### Failover

Eastmoney is asked first. If it fails, Tencent is asked and Eastmoney rests for `EASTMONEY_COOLDOWN_MS` (5 minutes), during which only Tencent is asked. If Eastmoney answers with no rows, Tencent is asked and nothing rests, so a mistyped symbol benches no one. Eastmoney gets `EASTMONEY_TIMEOUT_MS` (6 seconds) instead of the usual 25. History and search rest separately. Each switch logs one line naming the host and the reason. Both failing is one 502 naming both hosts; neither having rows is a 404 (search: an empty list).

Tencent cannot stand in for everything:

- It has no Hong Kong minute bars (`param error`).
- Its minute bars are unadjusted. They stand in for forward adjusted ones, which are the same after the last dividend or split, and never for back adjusted ones.

For Hong Kong intraday and back adjusted intraday, Eastmoney is therefore asked even while resting, and its failure is a 502 saying what Tencent lacks.

### Terms and checks

- Key: none.
- ToS: unofficial public endpoints, no documentation, no SLA, personal use only; they may change or block without notice.
- Checked 2026-12-27 from the dev container: the Tencent candle and search endpoints and the Eastmoney search endpoint answered; `push2his.eastmoney.com` closed every connection, so its candle format (including end-stamped minute rows) follows its published community usage and was **not** verified against a recorded reply.

## Market delays

The delay shown on a chart's badge. Yahoo does not report it in its answers, so Vost keeps it in `shared/markets.ts`. Checked 2026-12-27 against [Yahoo's exchange delay page](https://help.yahoo.com/kb/SLN2310.html) (called the delay page below).

| Market | Yahoo symbols | Delay (minutes) | Source |
|---|---|---|---|
| Nasdaq, NYSE | plain symbols (`AAPL`) | 0 | delay page, US stocks |
| CME Group futures | `=F` | 10 | [CME Group](https://www.cmegroup.com/market-data.html) delayed data; the delay page agrees for CME and CBOT and lists 30 for COMEX `.CMX` and NYMEX `.NYM` |
| Foreign exchange | `=X` | 0 | delay page, Currency Rates |
| Deutsche Boerse XETRA | `.DE` | 15 | delay page |
| London Stock Exchange | `.L` | 20 | delay page |
| Euronext Paris and Amsterdam | `.PA`, `.AS` | 15 | delay page |
| SIX Swiss Exchange | `.SW` | 30 | delay page |
| Oslo | `.OL` | 15 | delay page |
| Euronext Dublin | `.IR` | 15 | delay page |
| Athens | `.AT` | 15 | delay page |
| Bucharest | `.RO` | 15 | delay page |
| Korea Exchange | `.KS` | 20 | delay page |
| Tokyo | `.T` | 20 | delay page |
| Hong Kong | `.HK`, and the `cn-hk` source | 15 | delay page; for `cn-hk`, assumed from Hong Kong's delayed free quotes |
| Cboe indices, and the S&P 500 | `^` | 15 | delay page, Cboe Indices (it lists S&P indices as real-time, so `^GSPC` errs on the cautious side) |
| Shanghai and Shenzhen | none (`cn-hk` source) | 15 | assumed: Eastmoney and Tencent publish no delay |
| Crypto | `BTC-USD` and every streaming exchange | 0 | delay page, Cryptocurrencies; exchange streams |

## Stooq (dropped)

Dropped on 2026-10-29: its CSV download is behind a browser challenge that a server cannot answer, so it no longer returned data. Yahoo Finance and CSV import cover the same assets. Saved watchlist entries for it are removed when the app starts, and a chart left on it opens on the default market. CSV import still reads Stooq's own CSV export format. The notes below are kept as the record.

- Assets: stocks (`aapl.us`), indices, FX, some crypto.
- Symbol listing: none by API; symbols are looked up on the website.
- Candles: `GET /q/d/l/?s=<symbol>&i=<d|w|m>` returns CSV.
- Timeframes: daily, weekly, monthly only.
- History: whole available history in one response. A span is cropped from that one response.
- Rate limits: unpublished; a daily hit limit exists and is enforced by a bot check.
- Server hosts: `stooq.com` (no CORS headers, so only a server can call it).
- Live: none.
- Key: none, though recent Stooq changes may require a browser-solved challenge.
- ToS: no API terms published; treat as personal use. [Site](https://stooq.com).
- Checked 2026-10-23: `stooq.com/q/d/l/?s=aapl.us&i=d` returned HTTP 200 but the body was an HTML page saying "This site requires JavaScript to verify your browser", not CSV. Stooq is blocked from this container; the README already names Yahoo and CSV import as fallbacks.

## Coinbase Exchange (supported, live candles built from trades)

- Assets: crypto spot (`BTC-USD`, USD, EUR, GBP and stablecoin quotes).
- Symbol listing: `GET https://api.exchange.coinbase.com/products`.
- Candles: `GET /products/<id>/candles?granularity=<seconds>&start=&end=`.
- Timeframes: 1m, 5m, 15m, 1h, 6h, 1d only (granularity 60, 300, 900, 3600, 21600, 86400). No 4h, 30m, 1w or 1M. Vost serves 1m, 5m, 15m, 1h and 1d natively (it has no 6h timeframe) and builds 30m (from 15m), 4h (from 1h), 1w and 1M (from 1d).
- History: at most 300 candles per request; paginate by `start`/`end`. Candles are only returned for periods with trades. A span steps fixed 300-candle windows from `to` back to `from` by time, so a window without trades does not end it early.
- Rate limits: public endpoints 10 requests per second per IP (burst 15). [Docs](https://docs.cdp.coinbase.com/exchange/docs/rest-rate-limits).
- Server hosts: `api.exchange.coinbase.com` (CORS `*` was observed, but the server makes the call).
- Live: websocket `wss://ws-feed.exchange.coinbase.com`. [Docs](https://docs.cdp.coinbase.com/exchange/docs/websocket-overview). The feed has no candle channel, so the server subscribes to the `matches` channel (`{"type":"subscribe","product_ids":["BTC-USD"],"channels":["matches"]}`; a `last_match` first, then one `match` per trade, no ping needed) and builds each candle itself: open is the first trade, high and low the extremes, close the latest, volume the sum of sizes, in buckets aligned to the granularity (1d at UTC midnight). On every connect and reconnect the bar in progress is seeded from Coinbase's REST candle for that bucket (trades seen before the socket opened only widen high and low, so nothing is counted twice), so it never looks smaller than the real one; if the seed fails it is retried every 15 s and nothing is shown for that bar meanwhile. The built timeframes (30m, 4h, 1w, 1M) stream live from this feed's 15m, 1h and 1d bars.
- Order flow: the `matches` and `level2_batch` channels (see [order flow](#order-flow-trades-and-the-order-book)). Checked 2026-12-28: `level2_batch` needed no key and sent a full book (about 1 MB for BTC-USD).
- Trade history: `GET /products/<id>/trades?limit=1000&after=<trade_id>`: rows `{trade_id, side, size, price, time}`, newest first; `after` pages to older trades, and `side` is the maker's (see [trade history](#trade-history)). [Docs](https://docs.cdp.coinbase.com/api-reference/exchange-api/rest-api/products/get-product-trades). Checked 2026-12-29.
- Key: none for market data.
- ToS: market data is for use by the user; redistribution is restricted. [Terms](https://www.coinbase.com/legal/market_data).
- Docs: [API reference](https://docs.cdp.coinbase.com/exchange/docs/welcome).
- Checked 2026-10-23: `api.exchange.coinbase.com/products/BTC-USD/candles?granularity=3600` returned 200 with 350 rows (newest first, rows `[time, low, high, open, close, volume]`); `/products` returned 200 with 843 products. Note the 350 rows exceed the documented 300 cap; code for 300.

## Kraken (supported)

- Assets: crypto spot (and some fiat pairs); odd names such as `XBT` for BTC and `XXBTZUSD` as result keys.
- Symbol listing: `GET https://api.kraken.com/0/public/AssetPairs`.
- Candles: `GET /0/public/OHLC?pair=&interval=<minutes>&since=`.
- Timeframes: 1, 5, 15, 30, 60, 240, 1440, 10080, 21600 minutes.
- History: the last 720 candles only, regardless of `since`. Longer history needs the trades endpoint or the downloadable CSV files. Vost therefore caps Kraken history at 720 bars. A span is cropped from those 720; a span that ends before them is a 404 naming the earliest time served.
- Rate limits: public calls share a counter per IP; roughly 1 call per second sustained. [Docs](https://docs.kraken.com/api/docs/guides/spot-rest-ratelimits).
- Server hosts: `api.kraken.com` (no CORS headers seen).
- Live: websocket v2 `wss://ws.kraken.com/v2`. [Docs](https://docs.kraken.com/api/docs/websocket-v2/ohlc). The built 1M streams live from the 1d feed.
- Trade history: `GET /0/public/Trades?pair=&count=1000&since=<ns>`: rows `[price, volume, time (s), "b"|"s", type, misc, trade_id]` with the taker's side. Without `since` the latest trades; with it (exclusive) the ones after that moment, ascending, going back years. A rate limit or unknown pair is HTTP 200 with an `error` list. [Docs](https://docs.kraken.com/api/docs/rest-api/get-recent-trades). See [trade history](#trade-history). Checked 2026-12-29.
- Key: none for public data.
- ToS: [Kraken terms](https://www.kraken.com/legal); redistribution not permitted without agreement.
- Docs: [REST API](https://docs.kraken.com/api/).
- Checked 2026-10-23: `api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=60` returned 200 with 721 candles (720 plus the open one); `/0/public/AssetPairs` returned 200 with 1463 pairs.

## Bybit (supported, spot and USDT perps)

- Assets: crypto spot, linear and inverse derivatives (`category` selects). This section is the spot provider; see Bybit Perps below for `category=linear`.
- Symbol listing: `GET https://api.bybit.com/v5/market/instruments-info?category=spot`.
- Candles: `GET /v5/market/kline?category=&symbol=&interval=&limit=&start=&end=`.
- Timeframes: 1, 3, 5, 15, 30, 60, 120, 240, 360, 720 minutes, D, W, M.
- History: 1000 per request, paginate with `end`; overall back to listing. A span starts at `end = to*1000 + 999` and pages back until `from`.
- Rate limits: 600 requests per 5 seconds per IP across HTTP. [Docs](https://bybit-exchange.github.io/docs/v5/rate-limit).
- Server hosts: `api.bybit.com` (the server echoes the request origin in `access-control-allow-origin`, but the Vost server makes the call). Bybit blocks some regions (for example the US); use `api.bytick.com` as the alternate host (verify).
- Live: websocket `wss://stream.bybit.com/v5/public/spot`. [Docs](https://bybit-exchange.github.io/docs/v5/ws/connect).
- Trade history: `GET /v5/market/recent-trade?category=spot&symbol=&limit=1000`: the latest 60 trades only, whatever `limit` asks, with no paging. `side` is the taker's. An unknown symbol is HTTP 200 with retCode 10001. [Docs](https://bybit-exchange.github.io/docs/v5/market/recent-trade). See [trade history](#trade-history). Checked 2026-12-29.
- Key: none for market data.
- ToS: [Bybit terms](https://www.bybit.com/en/help-center/article/Terms-of-Service); personal use.
- Docs: [V5 API](https://bybit-exchange.github.io/docs/v5/intro).
- Checked 2026-10-23: `api.bybit.com/v5/market/kline?category=spot&symbol=BTCUSDT&interval=60&limit=1000` returned 200, retCode 0, 1000 candles (newest first, strings); `instruments-info?category=spot` returned 200 with 527 instruments.

## Bybit Perps (supported)

"Bybit Perps" (`bybit-perps`) shares its adapter file with Bybit spot.

- Assets: USDT perpetual futures (`BTCUSDT`).
- Symbol listing: `GET https://api.bybit.com/v5/market/instruments-info?category=linear&limit=1000`, following `nextPageCursor` until it is empty (at most 10 pages), keeping `status` Trading, `contractType` `LinearPerpetual` and `quoteCoin` USDT. Dated `LinearFutures` and USDC perpetuals are left out.
- Candles: `GET /v5/market/kline?category=linear&symbol=&interval=&limit=&end=`, the same row format as spot.
- Mark price and funding: `GET /v5/market/tickers?category=linear&symbol=` (`markPrice`, `fundingRate`, `nextFundingTime`, `fundingIntervalHour`). An unknown symbol answers retCode 10001. Checked 2026-12-27. [Docs](https://bybit-exchange.github.io/docs/v5/market/tickers).
- Timeframes: Vost offers 1m, 5m, 15m, 30m, 1h, 4h, 1d, 1w, 1M.
- History: 1000 per request, paginate with `end`, back to the contract's listing (BTCUSDT daily bars start on 2020-03-25). Spans work as on spot.
- Rate limits: shared with spot, 600 requests per 5 seconds per IP. [Docs](https://bybit-exchange.github.io/docs/v5/rate-limit).
- Server hosts: `api.bybit.com`, region blocked as for spot.
- Live: websocket `wss://stream.bybit.com/v5/public/linear`, subscribe `{"op":"subscribe","args":["kline.60.BTCUSDT"]}`, ping `{"op":"ping"}` every 20 s. [Docs](https://bybit-exchange.github.io/docs/v5/websocket/public/kline).
- Trade history: `GET /v5/market/recent-trade?category=linear&symbol=&limit=1000`: the latest 1000 trades only, with no paging; `execId` is a UUID. [Docs](https://bybit-exchange.github.io/docs/v5/market/recent-trade). See [trade history](#trade-history). Checked 2026-12-29.
- Key: none for market data.
- ToS: as Bybit spot. [Terms](https://www.bybit.com/en/help-center/article/Terms-of-Service).
- Docs: [V5 instruments](https://bybit-exchange.github.io/docs/v5/market/instrument).
- Checked 2026-12-27: `kline?category=linear&symbol=BTCUSDT&interval=60` returned retCode 0; `instruments-info?category=linear&limit=1000` returned 943 instruments in one page (840 USDT `LinearPerpetual`); the websocket streamed frames.

## OKX (supported, spot and USDT perps)

- Assets: crypto spot, swaps, futures, options (`BTC-USDT`). This section is the spot provider; see OKX Perps below for swaps.
- Symbol listing: `GET https://www.okx.com/api/v5/public/instruments?instType=SPOT`.
- Candles: `GET /api/v5/market/candles` (recent, up to 300) and `/api/v5/market/history-candles` (older, up to 100 per request), with `instId`, `bar`, `after`/`before` cursors.
- Timeframes: 1m, 3m, 5m, 15m, 30m, 1H, 2H, 4H, 6H, 12H, 1D, 1W, 1M and others.
- History: 100 per request on `history-candles`, paginate by cursor; deep history is available. A span starts at `after = (to+1)*1000` and pages back until `from`.
- Rate limits: 20 requests per 2 seconds per IP for candle endpoints. [Docs](https://www.okx.com/docs-v5/en/#overview-rate-limits).
- Server hosts: `www.okx.com` (origin is echoed, but the Vost server makes the call).
- Live: websocket `wss://ws.okx.com/ws/v5/business` (port 443) for candles; OKX announces on connect that port 8443 is being retired. [Docs](https://www.okx.com/docs-v5/en/#order-book-trading-market-data-ws-candlesticks-channel).
- Trade history: `GET /api/v5/market/history-trades?instId=&limit=100`: newest first; `type=2&after=<ms>` gives the trades before a moment, `after=<tradeId>` those below an id, about 3 months back. `side` is the taker's. An unknown instrument is HTTP 200 with code 51001. [Docs](https://www.okx.com/docs-v5/en/#order-book-trading-market-data-get-trades-history). See [trade history](#trade-history). Checked 2026-12-29.
- Key: none for public data.
- ToS: [OKX terms](https://www.okx.com/help/terms-of-service); personal use.
- Docs: [API v5](https://www.okx.com/docs-v5/en/).
- Checked 2026-10-23: `www.okx.com/api/v5/market/history-candles?instId=BTC-USDT&bar=1H&limit=100` returned 200, code 0, 100 candles; `/api/v5/public/instruments?instType=SPOT` returned 200 with 1212 instruments.

## OKX Perps (supported)

"OKX Perps" (`okx-perps`) shares its adapter file with OKX spot.

- Assets: USDT-margined linear perpetual swaps (`BTC-USDT-SWAP`). Vost refuses an instrument id without `-SWAP`, since the same endpoints also serve spot.
- Symbol listing: `GET https://www.okx.com/api/v5/public/instruments?instType=SWAP`, keeping `state` live, `ctType` linear and `settleCcy` USDT. `baseCcy` and `quoteCcy` are empty for swaps, so the label comes from `ctValCcy`.
- Candles: `GET /api/v5/market/history-candles?instId=&bar=&limit=&after=`. The row format is spot's, but `vol` counts contracts (one BTC-USDT-SWAP contract is 0.01 BTC), so Vost takes the volume in coins from `volCcy`, for history and live.
- Mark price and funding: `GET /api/v5/public/funding-rate?instId=` (`fundingRate`, `fundingTime` is the next settlement and `nextFundingTime` the one after) and `GET /api/v5/public/mark-price?instType=SWAP&instId=` (`markPx`). An unknown instrument answers code 51001. Checked 2026-12-27. [Docs](https://www.okx.com/docs-v5/en/#public-data-rest-api-get-funding-rate).
- Timeframes: Vost offers 1m, 5m, 15m, 30m, 1h, 4h, 1d, 1w, 1M. Native daily bars use UTC+8 days, as on spot.
- History: 100 per request, paginate with `after`, back to the swap's listing (BTC-USDT-SWAP daily bars start on 2019-11-27). Spans work as on spot.
- Rate limits: 20 requests per 2 seconds per IP for candle endpoints. [Docs](https://www.okx.com/docs-v5/en/#overview-rate-limits).
- Server hosts: `www.okx.com`.
- Live: websocket `wss://ws.okx.com/ws/v5/business`, subscribe `{"op":"subscribe","args":[{"channel":"candle1H","instId":"BTC-USDT-SWAP"}]}`, send `ping` every 20 s. [Docs](https://www.okx.com/docs-v5/en/#order-book-trading-market-data-ws-candlesticks-channel).
- Trade history: as OKX spot, with `sz` in contracts: Vost turns it into coins with the instrument's `ctVal * ctMult`, as the live feed does. [Docs](https://www.okx.com/docs-v5/en/#order-book-trading-market-data-get-trades-history). See [trade history](#trade-history). Checked 2026-12-29.
- Key: none for public data.
- ToS: as OKX spot. [Terms](https://www.okx.com/help/terms-of-service).
- Docs: [API v5](https://www.okx.com/docs-v5/en/).
- Checked 2026-12-27: `history-candles?instId=BTC-USDT-SWAP&bar=1H` returned code 0; `instruments?instType=SWAP` returned 573 instruments (558 live linear USDT); the websocket streamed `BTC-USDT-SWAP` frames.

## MEXC (supported, spot)

- Assets: crypto spot pairs (`BTCUSDT`).
- Symbol listing: `GET https://api.mexc.com/api/v3/exchangeInfo`; Vost keeps the pairs with `status` `"1"` (online) and `isSpotTradingAllowed`.
- Candles: `GET /api/v3/klines?symbol=&interval=&limit=&startTime=&endTime=`; rows `[openMs, open, high, low, close, volume, closeMs, quoteVolume]`, ascending.
- Timeframes: 1m, 5m, 15m, 30m, 60m, 4h, 1d, 1W, 1M (Vost offers all nine natively).
- History: 500 per request (the docs say 1000; the API returned 500 on the check date). A time window needs both `startTime` and `endTime` (either alone is ignored), `endTime` is exclusive, and a longer window keeps its oldest rows, so Vost pages back in windows of at most 500 intervals. Depth observed on 2026-12-27 for BTCUSDT: 1m about 30 days, 5m about 360 days, 15m and 30m under a year, 1h and up back to 2017. The oldest daily and longer bars open at 16:00 UTC rather than 00:00, as MEXC serves them.
- Rate limits: 500 weight per 10 seconds per IP for each endpoint; a klines call weighs 1. [Docs](https://mexcdevelop.github.io/apidocs/spot_v3_en/#limits).
- Server hosts: `api.mexc.com`.
- Live: websocket `wss://wbs-api.mexc.com/ws`. Subscribe with `{"method":"SUBSCRIPTION","params":["spot@public.kline.v3.api.pb@BTCUSDT@Min1"]}` (intervals `Min1`, `Min5`, `Min15`, `Min30`, `Min60`, `Hour4`, `Day1`, `Week1`, `Month1`), keepalive `{"method":"PING"}` every 20 s. Acks and pongs are JSON; candles are pushed as binary protobuf (`PushDataV3ApiWrapper` with a `PublicSpotKlineV3Api`, [schemas](https://github.com/mexcdevelop/websocket-proto)). That is the only format MEXC pushes, so Vost decodes it with a small wire-format reader (no dependency) rather than poll REST, which would be slower and spend the rate limit. There is no close flag: Vost marks a candle closed when a frame with a newer `windowStart` arrives. Per the docs: at most 30 subscriptions per connection, a connection lives at most 24 h, and an idle one is dropped after a minute.
- Trade history: `GET /api/v3/aggTrades?symbol=&startTime=&endTime=&limit=1000`: both bounds required and less than an hour apart; the latest 1000 of the window, newest first, with no ids and times in whole seconds (`m: true` is a sell). Data reached 24 h back. [Docs](https://mexcdevelop.github.io/apidocs/spot_v3_en/#compressed-aggregate-trades-list). See [trade history](#trade-history). Checked 2026-12-29.
- Key: none for market data.
- ToS: [MEXC terms](https://www.mexc.com/terms); personal use.
- Docs: [Spot v3 API](https://mexcdevelop.github.io/apidocs/spot_v3_en/).
- Checked 2026-12-27: `api.mexc.com/api/v3/klines?symbol=BTCUSDT&interval=1d&limit=2000` returned 200 with 500 candles; `/api/v3/exchangeInfo` returned 200 with 1503 pairs (1449 online and spot-allowed); a websocket subscribe to BTCUSDT `Min1` answered a JSON ack, then protobuf kline frames, and `PING` answered `PONG`.

## Gate (supported, spot)

- Assets: crypto spot pairs (`BTC_USDT`).
- Symbol listing: `GET https://api.gateio.ws/api/v4/spot/currency_pairs`; Vost keeps `trade_status: "tradable"`.
- Candles: `GET /api/v4/spot/candlesticks?currency_pair=&interval=&from=&to=` (seconds); rows of strings `[time, quoteVolume, close, high, low, open, baseVolume, closed]`, ascending.
- Timeframes: 1m, 5m, 15m, 30m, 1h, 4h, 8h, 1d, 7d, 30d. Vost offers 1m, 5m, 15m, 30m, 1h, 4h, 1d and 1w (`7d`, which opens on Monday 00:00 UTC). `30d` is a fixed 30-day bar, not a calendar month, so 1M is built from 1d.
- History: at most 1000 points per request (`limit` cannot be combined with `from`/`to`), and only the latest 10000 points of an interval are served (1m about 7 days, 1h about 13 months, 1d all of it). Vost never asks further back than 9990 points and treats that as the start of history.
- Rate limits: about 200 requests per 10 seconds per IP for each public spot endpoint (verify). [Docs](https://www.gate.com/docs/developers/apiv4/en/).
- Server hosts: `api.gateio.ws`.
- Live: websocket `wss://api.gateio.ws/ws/v4/`. Subscribe with `{"channel":"spot.candlesticks","event":"subscribe","payload":["1m","BTC_USDT"]}`; each `update` carries `result` `{t,o,h,l,c,v,a,n,w}`, where `a` is the base volume, `v` the quote volume and `w` marks a closed window. Keepalive `{"channel":"spot.ping"}` every 20 s. [Docs](https://www.gate.com/docs/developers/apiv4/ws/en/).
- Trade history: `GET /api/v4/spot/trades?currency_pair=&limit=1000`, with `from`/`to` (s) for the latest trades of a range or `last_id=<id>&reverse=true` for those below an id; `side` is the taker's. The last 30 days are served. [Docs](https://www.gate.com/docs/developers/apiv4/en/#retrieve-market-trades). See [trade history](#trade-history). Checked 2026-12-29.
- Key: none for market data.
- ToS: [Gate user agreement](https://www.gate.com/legal/user-agreement); personal use.
- Docs: [API v4](https://www.gate.com/docs/developers/apiv4/en/).
- Checked 2026-12-27: `api.gateio.ws/api/v4/spot/candlesticks?currency_pair=BTC_USDT&interval=7d&limit=3` returned 200 with 3 candles; a `from` 9999 intervals back returned 400 "Candlestick too long ago"; `/api/v4/spot/currency_pairs` returned 200 with 2094 pairs (2092 tradable); a websocket subscribe to BTC_USDT `1m` answered an ack, then `update` frames, and `spot.ping` answered `spot.pong`.

## Hyperliquid (supported, perps and spot)

Two providers share one adapter file: "Hyperliquid Perps" (`hyperliquid-perps`) and "Hyperliquid Spot" (`hyperliquid-spot`).

- Endpoint: every REST call is `POST https://api.hyperliquid.xyz/info` with a JSON body (`content-type: application/json`).
- Perps list: `{"type":"meta"}` returns `universe[]` of `{name, szDecimals, maxLeverage, isDelisted?}` (235 markets, 56 of them `isDelisted: true`, on 2026-10-29). Seven names are mixed case (`kPEPE`, `kSHIB`, `kBONK`, `kLUNC`, `kFLOKI`, `kDOGS`, `kNEIRO`).
- Spot list: `{"type":"spotMeta"}` returns `tokens[]` (511) and `universe[]` of `{tokens:[base,quote], name, index}` (347 pairs). A token's `index` is not its position in `tokens[]` (the highest is 1308): look tokens up by `.index`.
- Coin naming: perps use the name (`BTC`, `kPEPE`); spot pairs use `@<index>` (HYPE/USDC is `@107`, UBTC/USDC `@142`, UETH/USDC `@151`, USOL/USDC `@156`) except `PURR/USDC`, which is its own name. Names are case-sensitive: `btc` answers HTTP 500 with body `null`. Vost symbols are `BTC`, `kPEPE` and `HYPE/USDC` (readable `<BASE>/<QUOTE>`, `@107` also accepted); the server maps any letter case to the exact coin and answers 404 for an unknown symbol.
- Candles: `{"type":"candleSnapshot","req":{"coin":"BTC","interval":"1h","startTime":<ms>,"endTime":<ms>}}` returns an ascending array of `{t,T,s,i,o,c,h,l,v,n}` (strings for prices and volume, `t` open time in ms, `T` close time). `endTime` is inclusive. A span with no data answers 200 `[]`.
- Mark price and funding (perps): `{"type":"metaAndAssetCtxs"}` returns `[meta, assetCtxs]`, the contexts in the order of `meta.universe` (`markPx`, `funding`). Funding settles every hour on the hour (UTC). Checked 2026-12-27. [Docs](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint/perpetuals).
- Timeframes: per the docs 1m, 3m, 5m, 15m, 30m, 1h, 2h, 4h, 8h, 12h, 1d, 3d, 1w, 1M (Vost offers 1m, 5m, 15m, 30m, 1h, 4h, 1d, 1w, 1M).
- Retention: only the latest 5000 candles per timeframe are kept (a 1h request from time 0 returned 5003 candles, the oldest in 2026-04), so 1m history covers about 3.5 days. A span starts at `endTime = to*1000 + 999` and pages back in windows of at most 5000 candles until `from` or an empty window.
- Rate limits: about 1200 weight per minute per IP across REST (per the docs; `candleSnapshot` costs extra weight per 60 candles returned). [Docs](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/rate-limits-and-user-limits).
- Live: websocket `wss://api.hyperliquid.xyz/ws`. Subscribe with `{"method":"subscribe","subscription":{"type":"candle","coin":"BTC","interval":"1m"}}`; the reply is a `subscriptionResponse` frame, then `{"channel":"candle","data":{t,T,s,i,o,c,h,l,v,n}}` frames where `s` is the coin and `i` the interval. There is no close flag: Vost marks a candle closed when a frame with a newer `t` arrives. Keepalive: send `{"method":"ping"}` (answered with `{"channel":"pong"}`) every 20 s, (per the docs, the server closes a socket silent for 60 s). Limits per IP (per the docs): 100 connections, 1000 subscriptions, 2000 messages per minute.
- Trade history: `{"type":"recentTrades","coin":...}` returns the latest 10 trades only (`side` `B` buy, `A` sell, `tid`, `time` ms); there is no public call for older ones. [Docs](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint). See [trade history](#trade-history). Checked 2026-12-29.
- Key: none for market data.
- ToS: personal use; check [Hyperliquid terms](https://app.hyperliquid.xyz/terms).
- Docs: [Info endpoint](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint), [Websocket](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/websocket).
- Checked 2026-10-29: `meta`, `spotMeta` and `candleSnapshot` (BTC 1h) answered 200 with the shapes above; a websocket subscribe to BTC 1m answered `subscriptionResponse`, then `candle` frames, and `{"method":"ping"}` answered `{"channel":"pong"}`; subscribing `@107` 1m streamed frames with `s: "@107"`.

## Alpha Vantage (not supported, free key)

Not requested from the container (needs a key). Facts are from the provider docs and pricing pages; verify before building.

- Assets: stocks, ETFs, FX, crypto, indices, commodities.
- Symbol listing: `function=SYMBOL_SEARCH` (search) and `LISTING_STATUS` (CSV of US listings).
- Candles: `function=TIME_SERIES_INTRADAY|DAILY|WEEKLY|MONTHLY`, `FX_DAILY`, `DIGITAL_CURRENCY_DAILY`.
- Timeframes: intraday 1, 5, 15, 30, 60 min, then daily, weekly, monthly.
- History: `outputsize=full` returns the full daily history (20+ years); intraday goes back by month with the `month` parameter. Some intraday and adjusted endpoints are premium only.
- Rate limits: free tier is 25 requests per day (verify). [Docs](https://www.alphavantage.co/documentation/), [premium plans](https://www.alphavantage.co/premium/).
- Server hosts: `www.alphavantage.co` (browser CORS not checked; the server would make the call).
- Live: none (polling only).
- Key: free key from the site; sent as the `apikey` query parameter, so the key would sit in the proxied URL.
- ToS: free tier is for personal, non-commercial use. [Terms](https://www.alphavantage.co/terms_of_service/).

## Twelve Data (not supported, free key)

Not requested from the container (needs a key); verify before building.

- Assets: stocks, ETFs, indices, FX, crypto.
- Symbol listing: `/stocks`, `/forex_pairs`, `/cryptocurrencies`, `/symbol_search`.
- Candles: `GET https://api.twelvedata.com/time_series?symbol=&interval=&outputsize=&apikey=`.
- Timeframes: 1min, 5min, 15min, 30min, 45min, 1h, 2h, 4h, 1day, 1week, 1month.
- History: up to 5000 points per request; overall depth varies by symbol.
- Rate limits: free "Basic" plan is 8 requests per minute and 800 per day (verify). [Docs](https://twelvedata.com/docs), [pricing](https://twelvedata.com/pricing).
- Server hosts: `api.twelvedata.com` (browser CORS not checked; the server would make the call).
- Live: websocket exists; availability on the free plan is limited (verify).
- Key: free key; `apikey` query parameter or `Authorization` header.
- ToS: free plan is for personal use; data display and redistribution rules per exchange. [Terms](https://twelvedata.com/terms).

## Finnhub (not supported, free key)

Not requested from the container (needs a key); verify before building.

- Assets: stocks (US free), FX, crypto.
- Symbol listing: `/stock/symbol?exchange=US`, `/forex/symbol`, `/crypto/symbol`.
- Candles: `/stock/candle?symbol=&resolution=&from=&to=`. Stock candles have been moved to paid plans; FX and crypto candles have a different availability. Verify on the docs before choosing Finnhub.
- Timeframes: 1, 5, 15, 30, 60, D, W, M.
- History: by `from`/`to` range.
- Rate limits: 60 API calls per minute on the free plan, with a 30 per second hard cap (verify). [Docs](https://finnhub.io/docs/api), [pricing](https://finnhub.io/pricing).
- Server hosts: `finnhub.io` (browser CORS not checked; the server would make the call).
- Live: websocket `wss://ws.finnhub.io` for trades.
- Key: free key; `token` query parameter or `X-Finnhub-Token` header (the header keeps the key out of the URL).
- ToS: personal use on free plans. [Terms](https://finnhub.io/terms-of-service).

## Tiingo (not supported, free key)

Not requested from the container (needs a key); verify before building.

- Assets: US stocks and ETFs (end of day), IEX intraday, FX, crypto.
- Symbol listing: a downloadable supported-tickers file; no search endpoint on the free plan (verify).
- Candles: `/tiingo/daily/<ticker>/prices?startDate=&endDate=`, `/iex/<ticker>/prices?resampleFreq=`, `/tiingo/crypto/prices`, `/tiingo/fx/<pair>/prices`.
- Timeframes: daily and up for equities; intraday from 1min via IEX, FX and crypto.
- History: end-of-day history goes back decades; intraday history is limited.
- Rate limits: free plan about 50 requests per hour, 1000 per day and 500 unique symbols per month (verify). [Docs](https://www.tiingo.com/documentation/general/overview), [pricing](https://www.tiingo.com/about/pricing).
- Server hosts: `api.tiingo.com` (browser CORS not checked; the server would make the call).
- Live: websocket for IEX, FX and crypto (restricted on the free plan, verify).
- Key: free token; `Authorization: Token <key>` header or `token` query parameter.
- ToS: free plan is for personal use only. [Terms](https://www.tiingo.com/about/terms).

## CoinGecko and CoinMarketCap (market lists)

Not price sources: the server asks them only for the ranking behind the crypto lists of the market search (`GET /api/market-lists`: top 30 by market cap and by 24h volume). Each coin is mapped to its Binance `<SYMBOL>USDT` pair; stablecoins, wrapped, staked and leveraged tokens are left out and coins without a TRADING Binance pair are listed as skipped. The stock and index lists are fixed and dated (copied from `docs/spikes/strategy-search/universe.json`), not fetched.

- CoinGecko: `GET https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc|volume_desc&per_page=100&page=1`. No key. The public API is rate limited (a few tens of calls per minute, unpublished); the server makes two calls per day. Browser CORS not checked (the server calls it).
- CoinMarketCap: `GET https://pro-api.coinmarketcap.com/v1/cryptocurrency/listings/latest?limit=100&sort=market_cap|volume_24h` with the header `X-CMC_PRO_API_KEY`. Only used when the owner sets `VOST_COINMARKETCAP_API_KEY` (free Basic plan key; a monthly call allowance applies, two calls per day are far below it); tried first, CoinGecko is the fallback. Without the header it answers 401. The key is a secret: never logged, never returned.
- Cache: each list is kept in memory for 24 hours; a failed refresh serves the last good list marked `stale`, and a failed load is retried on the next request but at most once a minute.
- Server hosts: `api.coingecko.com`, `pro-api.coinmarketcap.com` (plus Binance's `exchangeInfo` for the mapping).
- ToS: both free plans are for personal use with attribution rules; see [CoinGecko terms](https://www.coingecko.com/en/api_terms) and [CoinMarketCap terms](https://coinmarketcap.com/terms/). Not re-read for this entry.
- Checked: the CoinGecko `coins/markets` request above returned 200 with 100 coins on 2026-11-05 (strategy-search spike). The CoinMarketCap request and the free-plan allowances were not called or re-checked (no key available); they follow CoinMarketCap's published API documentation.

## Deribit (options data)

Not a price source: the server asks it only for the options figures of `GET /api/options?currency=BTC|ETH` (case-insensitive; any other currency is a 400), for the DVOL history of `GET /api/options/dvol` and for the options history it records. The answers are typed in [`shared/options.ts`](https://github.com/cbundy/Vost/blob/main/shared/options.ts).

- History: Deribit has none, so the server records its own (unless `VOST_OPTIONS_RECORD=off`, see [deployment](DEPLOYMENT.md#options-history)). Every 5 minutes, for BTC and ETH, it keeps `time`, `spot`, `total` (total GEX), `above` and `below` (net GEX above and below spot), `strikes` (`[strike, net GEX]` over all expiries, ascending by strike), `atmIv` (the 30-day ATM implied volatility) and `rr25` (the 30-day 25 delta risk reversal, call minus put), from the same snapshot `/api/options` answers. `atmIv` and `rr25` are decimals (0.55 is 55%), worked out as the 30-day constant maturity under Formulas below, and null when the chain gives none and on rows recorded before the server kept them.
- History query: `GET /api/options/history?currency=BTC|ETH&from=<s>&to=<s>[&step=<s>]` answers `{ currency, interval: 300, from, to, since, rows }`. All times are unix seconds (the snapshot's are milliseconds). `to` defaults to now and is clamped to it; `from` defaults to `to` minus 24 hours; `from` after `to` is a 400. `step` is a multiple of 300 (default 300); a larger one keeps the last row of each step. `since` is the oldest recorded time, or null. More than 2000 rows is a 400: ask for a shorter span or a larger step.

- DVOL query: `GET /api/options/dvol?currency=BTC|ETH&from=<s>&to=<s>&resolution=<bar seconds>` answers `{ currency, resolution, from, to, rows }`, `rows` being `[time, DVOL close]` ascending with no time twice. All times are unix seconds. `resolution` in the answer is the coarsest one Deribit has (1, 60, 3600, 43200 or 86400 seconds) that is not longer than the asked bar length, a positive integer. `to` defaults to now and is clamped to it; `from` is required; `from` after `to` is a 400. Both are floored to the resolution. More than 10000 rows is a 400, told before Deribit is asked. One answer per currency, resolution and range is kept for 60 seconds (50 at most, the oldest dropped), concurrent requests share one load, and a failure is not kept: a Deribit error, or paging that does not end within 11 pages, is a 502.
- Endpoints, all `GET https://www.deribit.com/api/v2/public/<method>`, JSON-RPC answers (`result` or `error`):
  - `get_instruments?currency=BTC&kind=option`: strike, call or put, expiry, contract size (1 coin).
  - `get_book_summary_by_currency?currency=BTC&kind=option`: bid, ask, mark, mark IV (percent), open interest, 24h volume and the expiry's forward (`underlying_price`) of every option. It has no greeks, so the server computes them.
  - `get_last_trades_by_currency_and_time?currency=BTC&kind=option&start_timestamp=<ms>&end_timestamp=<now>&count=1000&sorting=asc`: the option trades of the range, oldest first, with `has_more` when the range holds more; `direction` is the taker's side, and `combo_id`, `block_trade_id` and `block_trade_leg_count` mark combo and block trades.
  - `get_index_price?index_name=btc_usd`: spot.
  - `get_volatility_index_data?currency=BTC&start_timestamp=<now - 7 days>&end_timestamp=<now>&resolution=3600`: DVOL candles; the hourly close is kept.
  - `get_volatility_index_data` for a DVOL query: the same method at `resolution` `1`, `60`, `3600`, `43200` or `1D`. An answer holds the newest rows of the range, `[ms, open, high, low, close]` (1000 of them, seen on the live API; the reference states no page size), and `continuation`, to send as the next `end_timestamp` for the older ones; it is null at the end.
- Prices are quoted in the coin, not USD: book prices are converted at the option's forward, trade premiums at the trade's index price. The snapshot carries each option's forward (`forward`), so the coin price can be read back exactly.
- Rate limits: public requests without a key are limited per IP; `get_instruments` costs more than other methods (1 request per second sustained, burst 50), and an exceeded limit is `too_many_requests` (code 10028). [Docs](https://docs.deribit.com/articles/rate-limits).
- Trade window: the server keeps, in memory, every option trade of each currency from the last 24 hours, once per `trade_id`. A load asks only from the newest trade it keeps (24 hours back when it keeps none) and, while `has_more`, asks again from the newest time of the page it got, at most 10 pages of 1000 (a day of BTC is about 6). A load that stops at that cap answers with `flow.complete` false, and the next one carries on. A restart starts the window again from Deribit. The snapshot's `trades` are the newest 100 of the window.
- Cache: one snapshot per currency for 20 seconds; concurrent misses share one load, so any number of clients cost five calls per currency and window, plus one for each further page of new trades. A failure is not cached; a failed call, or a failed trade page, is a 502, and the trades already kept stay.
- Server hosts: `www.deribit.com` (browser CORS not checked; the server makes the calls).
- Key: none.
- ToS: [Terms of service](https://www.deribit.com/kb/terms-of-service). Not re-read for this entry.
- Checked 2026-12-28: the instruments, book summary, index price and DVOL requests returned 200 for BTC (920 options, 169 DVOL hours).
- Checked 2026-12-29: `get_last_trades_by_currency_and_time` over the last 24 hours with `count=1000&sorting=asc` returned 200 for BTC, 1000 trades oldest first with `has_more` true.
- Checked 2026-12-29: `get_volatility_index_data` for BTC returned 200 at each of the resolutions `1`, `60`, `3600`, `43200` and `1D`, 1000 rows each, newest page first, with a `continuation` one step before its oldest row.

### Formulas

Units: money and strikes in USD, implied volatility as a decimal (0.55 is 55%), OI in contracts, DVOL in index points as Deribit publishes it. An option that has expired or has no mark IV has no greeks and is left out of every figure built on them.

- Greeks (Black-Scholes on the forward, undiscounted): with `F` the option's `underlying_price`, `K` the strike, `s` the mark IV and `T` the years to expiry (ACT/365), `d1 = (ln(F/K) + s^2 T / 2) / (s sqrt(T))`. Call delta `N(d1)`, put delta `N(d1) - 1`, gamma `n(d1) / (F s sqrt(T))`, where `N` and `n` are the standard normal distribution and density. No interest rate term: the forward already carries it (Deribit's `interest_rate` is 0).
- Expected move: for the nearest expiry still ahead, the at-the-money strike is the one closest to that expiry's forward (the lower on a tie); move = call mid + put mid at that strike. The mid is (bid + ask) / 2, or the mark when either side is empty. Percent = move / spot x 100.
  The answer's `expectedMove` is the nearest expiry's alone. `expectedMoves` holds the same figure for every expiry still ahead, nearest first, leaving out an expiry that lacks a priced call or put at its strike.
- Gamma exposure (GEX) by strike, summed over all expiries: call GEX = `+gamma x OI x contract size x spot^2 x 0.01`, put GEX = `-gamma x OI x contract size x spot^2 x 0.01` (dealers taken as long calls and short puts); net = call + put. It is the USD change in dealer delta per 1% move of spot.
  `gexByStrike` is that sum over all expiries; `gexNearest` is the same formula over the options of the nearest expiry still ahead. Every other figure below that is built on GEX uses `gexByStrike`.
- GEX curve (the GEX Curve study, worked out in the browser from the snapshot's instruments): net GEX at a hypothetical spot `S` = the sum over the unexpired options with a mark IV of `sign x gamma(S) x OI x contract size x S^2 x 0.01`, calls `+`, puts `-`. `gamma(S)` is the gamma above with the option's forward moved in proportion, `F x S / spot`, its mark IV unchanged, and `T` counted from the snapshot. It is evaluated at 401 evenly spaced prices spanning the wider of spot +-15% and the listed strikes clipped to spot +-50%. Expiry picks all expiries or the nearest one still ahead.
- Gamma flip: where the GEX curve crosses zero, the crossing nearest spot, interpolated linearly between the two prices around it; none when the curve keeps one sign.
- Total GEX: the sum of net GEX over all strikes. Dealer regime: long gamma when the total is above 0, else short gamma.
- Put/call ratio: total put OI / total call OI over all expiries; none when call OI is 0.
- 25 delta risk reversal: for the nearest expiry with at least two calls and two puts that have greeks, call IV at delta 0.25 minus put IV at delta -0.25, each interpolated linearly in delta between the two neighbouring strikes around that delta; none when a delta is not bracketed.
- Volatility figures of the studies ([`shared/optionsVol.ts`](https://github.com/cbundy/Vost/blob/main/shared/optionsVol.ts)), from each option's mark IV:
  - OTM IV at a strike of one expiry: the put's mark IV when the strike is below the expiry's forward, the call's at or above it. When that side has none, the other side's.
  - Smile of one expiry: `[strike, OTM IV]` in ascending strike order, without the strikes that have no IV.
  - ATM IV of each expiry still ahead: the smile at the forward `F`, linear in strike between the strikes `K1 <= F <= K2` around it, `iv1 + (F - K1) / (K2 - K1) x (iv2 - iv1)`; none when no two strikes bracket `F`.
  - 25 delta risk reversal of each expiry still ahead that has at least two calls and two puts with greeks: the rule above.
  - 30-day constant maturity (for the history figures): linear in total variance `w = IV^2 x T` (ACT/365) between the two expiries that bracket 30 days, `w30 = w1 + (w2 - w1) x (T30 - T1) / (T2 - T1)` and `IV30 = sqrt(w30 / T30)`; when none bracket 30 days, the IV of the expiry nearest to 30 days, unchanged. Expiries without an IV are left out. ATM IV is blended so; the 25 delta RR is the call leg's IV at 30 days less the put leg's, each blended so over the expiries that have both legs.
  - Surface: a row per expiry still ahead, a column per strike any of them lists; a cell is the OTM IV, empty when that expiry has no IV at that strike.
  - IV Rank: `(now - min) / (max - min) x 100` over a series; none when max equals min or the series is empty.
- Top node: the strike with the largest absolute net GEX, with that value.
- Above and below spot: the sum of net GEX of the strikes above, and of those below, spot. A strike equal to spot counts in neither.
- Trade premium: price (in coin) x amount x index price.
- Option flow (the snapshot's `flow`, over the trade window; rules in `shared/optionsFlow.ts`): by the taker's side, bullish premium is the premium of bought calls and sold puts, bearish premium that of bought puts and sold calls. A contract's volume is the sum of its trades' contracts and its premium is bullish plus bearish. Strike, expiry and type are read from the instrument name, so a contract that expired within the window is counted. Per minute, net premium is bullish less bearish. Per minute and strike, the contracts of the calls and of the puts traded there are summed, over every expiry, combo legs and blocks included (`strikeMinutes`, the Strike Lanes study).
- Combo and Single leg: a trade is a combo leg when it has a `combo_id` or its `block_trade_leg_count` is above 1. Single leg figures count only the other trades (a block of one leg is one of them).
- Sweep: two or more fills of one instrument with the same taker side and the same millisecond timestamp, none of them a combo leg or a block trade (a trade with a `block_trade_id`). Its premium is the sum of its fills.
- Top contracts rankings (the 5 largest, ties by instrument name, a contract with nothing to show left out; each but OI over all trades or single legs):
  - Volume: contracts traded in the window.
  - Premium: USD premium traded in the window.
  - OI: open interest, over every listed instrument; Single leg does not apply.
  - Unusual: window volume / open interest, only for instruments with open interest of at least 1 contract and a ratio of at least 1 (more traded in 24 hours than is open).
  - Sweeps: premium of the contract's sweeps, only contracts with a sweep.

## Link check

Provider docs links were requested with `curl -sIL` on 2026-10-23. The ones used above returned 200, except `developers.binance.com` (202, a bot-challenge page that serves content in a browser) and `finnhub.io/docs/api` and `finnhub.io/pricing` (302, redirected; the final page was not followed to a 200 here). Other links (terms pages, rate limit sub-pages) were not individually checked.
