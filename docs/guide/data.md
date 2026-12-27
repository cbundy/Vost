# Data

## Providers

Pick a provider in the top bar. All remote data is fetched by the Vost server, so the browser never needs a key or a cross-origin call.

| Provider | Coverage | Live |
|---|---|---|
| Binance, Coinbase, Kraken, Bybit, OKX, MEXC, Gate | Crypto spot | Yes |
| Binance Perps, Bybit Perps, OKX Perps | USDT perpetual futures | Yes |
| Hyperliquid Perps and Hyperliquid Spot | Crypto perpetuals and spot (latest 5000 bars per timeframe) | Yes |
| Yahoo Finance | Stocks, ETFs, indices, FX (delay depends on the exchange; see [the badge](#currency-and-market-badge)) | No |
| Demo (offline) | Synthetic, deterministic | No |

Limits per provider (such as Kraken's latest 720 candles, Gate's latest 10000, MEXC's shorter history on short timeframes, or Yahoo's intraday history) are in the [data sources](../DATA-SOURCES.md) survey and the README's table. The Demo provider needs no network. On OKX Perps a symbol is written `BTC-USDT-SWAP` and volume is in coins, as on the other sources.

![A Gate chart, with the provider picked in the top bar](../evidence/network-audit/network-audit-provider-gate-desktop.png)

![A perpetual futures chart on Binance Perps](../evidence/network-audit/network-audit-provider-binance-perps-desktop.png)

### Symbol prefixes

Vost names a symbol `PREFIX:TICKER` in the search box, the chart legend and the watchlist. Type such a name in the [search box](watchlist.md#symbol-search) (any letter case) to open it on the right provider, whatever provider the chart is on. Saved layouts, watchlists and alerts keep the provider's own symbol.

| Prefix | What follows | Opens on | Example (provider's symbol) |
|---|---|---|---|
| `US:`, `NASDAQ:`, `NYSE:` | US ticker | Yahoo Finance | `US:AAPL` (`AAPL`) |
| `CME:`, `CBOT:`, `COMEX:`, `NYMEX:` | Futures root | Yahoo Finance | `CME:ES` (`ES=F`), `COMEX:GC` (`GC=F`) |
| `FX:` | Currency pair | Yahoo Finance | `FX:EURUSD` (`EURUSD=X`) |
| `CBOE:`, `INDEX:` | VIX family, other indices | Yahoo Finance | `CBOE:VIX` (`^VIX`), `INDEX:GSPC` (`^GSPC`) |
| `XETR:` | Deutsche Boerse XETRA ticker | Yahoo Finance | `XETR:SAP` (`SAP.DE`) |
| `LSE:` | London ticker | Yahoo Finance | `LSE:VOD` (`VOD.L`) |
| `EURONEXT:` | Paris or Amsterdam ticker, looked up with one search | Yahoo Finance | `EURONEXT:ASML` (`ASML.AS`) |
| `SIX:`, `XOSL:`, `XDUB:`, `ATHEX:`, `BVB:` | Swiss, Oslo, Dublin, Athens, Bucharest ticker | Yahoo Finance | `SIX:NESN` (`NESN.SW`), `XOSL:EQNR` (`EQNR.OL`), `XDUB:RYA` (`RYA.IR`), `ATHEX:OPAP` (`OPAP.AT`), `BVB:TLV` (`TLV.RO`) |
| `TSE:`, `KRX:` | Tokyo, Korea code | Yahoo Finance | `TSE:7203` (`7203.T`), `KRX:000660` (`000660.KS`) |
| `HKEX:` | Hong Kong code (`700`, `0700` or `00700`) | Yahoo Finance | `HKEX:700` (`0700.HK`) |
| `YAHOO:` | Any Yahoo symbol as it is | Yahoo Finance | `YAHOO:BTC-USD` |
| `BINANCE:`, `COINBASE:`, `KRAKEN:`, `BYBIT:`, `OKX:`, `MEXC:`, `GATE:` | The exchange's symbol (`OKX:BTCUSDT` works too) | That exchange's spot | `BYBIT:ETHUSDT` |
| `BINANCE:`, `BYBIT:`, `OKX:` ending in `.P` | Perpetual future | Its Perps provider | `BINANCE:BTCUSDT.P`, `OKX:BTC-USDT.P` (`BTC-USDT-SWAP`) |
| `HYPERLIQUID:` | Coin ending in `.P` for perpetuals, else the spot coin or pair | Hyperliquid | `HYPERLIQUID:BTC.P`, `HYPERLIQUID:HYPE/USDC` |
| `DEMO:` | Demo symbol | Demo (offline) | `DEMO:DEMO` |

A bare US ticker shows as `US:` on the chart and in the watchlist; search results say `NASDAQ:` or `NYSE:` when Yahoo names the exchange.

### Currency and market badge

A chart from a market provider shows the price's currency after its title, and one badge for the kind of data it has:

| Badge | Meaning |
|---|---|
| **Live** (green dot) | Candles stream as they trade (the crypto exchanges). |
| **Delayed 15m** (amber) | The provider's data for this exchange is that many minutes behind. |
| **Real-time** | No delay, but not streamed: the chart shows what it last loaded (Yahoo's US stocks and FX). |
| **Market closed** | The exchange is outside its regular hours. |

Hover the badge for the exchange, the day's trading hours in the exchange's own time zone, and the delay with where the figure comes from. The delays are a table kept in Vost ([list and sources](../DATA-SOURCES.md#market-delays)). A market that is not in the table shows its currency with no badge. Demo data and local datasets show neither.

On a phone the line sits under the chart buttons, and a long title is shortened from its start so the symbol and the badge stay on one line.

![A delayed German stock: currency and Delayed 15m badge](../evidence/market-info/market-info-delayed-desktop.png)

![A crypto chart with the Live badge](../evidence/market-info/market-info-live-desktop.png)

![A closed market on a phone](../evidence/market-info/market-info-closed-narrow.png)

### How history loads

By default a chart from a market provider (or Demo) opens on its latest 1000 bars and loads older bars in pages of 1000 as you scroll or zoom back, so a chart opens fast and the view stays where it is while older bars arrive. Paging stops at the start of the provider's history (or at 200000 loaded bars), and a failed page shows one warning in the inbox and is retried the next time you scroll back. There is no **Number of bars** menu in this mode. A local dataset, a chart range and bar replay never page.

The **Settings** popup (the gear at the right end of the top bar; see [Getting started](getting-started.md#the-settings-popup)), under **Charts**, **Chart history**, switches to the older behaviour by picking **Load all bars at once**. The choice is saved and the open charts reload at once: the **Number of bars** menu in the **Chart data** pop-up in the top bar (500 to 20k) sets how many bars one request loads, and nothing is paged in as you scroll. A backtest or optimizer run on Full data, or with a From before the loaded bars, still loads the older history it needs.

![Older bars paged in as the chart is zoomed out](../evidence/chart-history/chart-history-zoomed-out-desktop.png)

![A chart on Binance data](../evidence/chart/chart-desktop.png)

## How often data updates

Each kind of data has its own rhythm. "Fetched" means the Vost server asks the provider; "sent" means the server pushes to your browser.

| Data | Fetched from the provider | Sent to the browser |
|---|---|---|
| Live candles (Binance, Coinbase, Kraken, Bybit, OKX, MEXC, Gate, Hyperliquid) | One websocket per feed, shared by every tab. How often it updates is set by the exchange (see [update rates](../DATA-SOURCES.md#update-rates)). | Every update is forwarded as soon as it arrives, with no extra delay or batching. One event stream per tab carries all its charts, with a keepalive every 15 s, and it reconnects by itself. |
| History | Only when a chart opens, changes or scrolls back (pages of 1000 bars). A recorded market loads from the server's store and fetches only what is missing. | On request, as the chart loads. |
| Yahoo Finance and Demo | No live stream. Some Yahoo markets are delayed; the chart's [badge](#currency-and-market-badge) says by how much. | The chart shows what was loaded and refreshes only when you reload or change it. |
| Watchlist quotes | About once a minute: a row is checked every 15 s and its quote refetched once it is 60 s old, and only while the tab is visible. | On each refetch. |
| Alerts | Exchanges are watched on the live stream. Yahoo is polled every `VOST_ALERT_POLL` seconds (60 by default); see [Alerts](alerts.md). | Fired alerts arrive as they trigger. |
| Connection health checks | About once a minute (`VOST_STATUS_INTERVAL`); see [Connection light](charts.md#connection-light). | On each check. |
| Recorder hole filling | Every 15 minutes and after a feed drop, paced per provider. | Not applicable (stays on the server). |
| Symbol lists | Cached for 24 hours. | On request. |

## CSV import

Press **Import CSV** in the top bar, drop a file (or click to browse, or paste text). The parser detects the delimiter, a header row, the columns and the timestamp format, and shows a preview where you can change the delimiter, header, date order and the column roles. Name the dataset and import: it charts at once, with no network. **Load demo dataset** there makes synthetic data. Ready-made samples are in `examples/` in the repo. The README has the [list of formats](../../README.md#csv-import--the-offline-workflow) the parser accepts.

## Local library

Open **Data and library** from the icon rail (in the OpenMarket theme, from the **Panels** menu in the chart toolbar). **Data** shows what is on the chart (range, bar count, last close) with **Save to library** and **Export CSV**. **Local library** lists the datasets you kept: click one to chart it, export it as CSV or delete it. Datasets are saved on the server, in its data folder, so you can chart and backtest them with no market-data network.

## Recorded markets

The server records some markets all the time into a candle store (`candles.sqlite` in `VOST_DATA_DIR`). By default that is BTC and ETH on Binance, Coinbase and Hyperliquid Perps, on every timeframe, kept back to 20000 bars. For you this means a recorded market loads from disk and Vost asks the exchange only for what is missing, so long histories open fast. Nothing changes in the UI; the store is safe to delete (history is refetched). To change what is recorded, see `VOST_RECORD` and `VOST_RECORD_BARS` in the [README configuration table](../../README.md#configuration) and [deployment](../DEPLOYMENT.md).
