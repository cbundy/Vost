<div align="center">

# Vost

**Self-hosted, open-source charts & backtesting — a TradingView alternative you actually own.**

Pull free public market data, import your own CSV files, chart them with [lightweight-charts](https://github.com/tradingview/lightweight-charts), and run **unlimited** backtests with a parameter optimizer — all from a single Node server that installs **no runtime npm packages**.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](#license)
[![Release](https://img.shields.io/github/v/release/cbundy/Vost)](https://github.com/cbundy/Vost/releases)
[![CI](https://github.com/cbundy/Vost/actions/workflows/ci.yml/badge.svg)](https://github.com/cbundy/Vost/actions/workflows/ci.yml)
[![Node](https://img.shields.io/badge/node-%3E%3D22.18-brightgreen.svg)](#quick-start)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

</div>

**New to Vost? Read the [user guide](docs/guide/README.md)** - one page per feature, with screenshots. It is also built into the app: the **Help** button in the top bar opens it at `/docs`, with no internet connection needed.

---

## Why Vost?

| | |
|---|---|
| 🔑 **No accounts, no keys, no quotas** | Data comes from free public APIs (Binance, Yahoo Finance, Eastmoney) or your own files. Nothing is metered, nothing phones home. |
| 🏠 **Everything stays on your machine** | Import an OHLCV CSV → chart it → backtest it with no market-data network at all. Parsing and computing happen in your browser; your settings, layouts, drawings, watchlists and datasets are kept in your Vost server's data folder, so Vost needs its server to start. |
| ♾️ **Unlimited backtests** | No "upgrade to run more". The engine runs client-side in a Web Worker; even 100k-bar datasets and thousands-of-combinations grid searches are just local CPU. |
| 🏠 **Self-hosted in one command** | `docker compose up` or `npm start`. A single Node process serves the app and its market-data API. |
| 🧪 **A backtester that respects reality** | Next-bar-open fills, fees & slippage in bps, stop loss / take profit, long & short, position sizing, equity curve, drawdown, Sharpe/Sortino/Calmar… |
| 🧩 **Hackable** | ~40 lines to plug in your own market-data API. Custom signal logic in plain JavaScript. Everything is TypeScript, everything is tested. |

## Feature tour

Each area below has a page in the [user guide](docs/guide/README.md).

**Charting** ([guide](docs/guide/charts.md))
- Candlestick chart with volume, powered by TradingView's open-source *lightweight-charts* (v5, panes supported)
- Indicators: SMA, EMA, Bollinger Bands, VWAP, Volume, RSI, MACD — configurable periods & colors, live editing
- Coloured crosshair legend (label, OHLC, change, volume), a bar under the chart with quick ranges (1D to All), the Range picker and the time-zone clock, fit-to-screen, PNG screenshot, CSV export
- Bar replay: pick a starting bar (click it or type a date, and pick a new one at any time during replay), then step or play forward at 1, 3 or 10 bars a second with no look-ahead in the chart, indicators, Pine output or trade markers; backtests still use all the data and live bars keep arriving in the background ([guide](docs/guide/replay.md))
- Layouts ([guide](docs/guide/layouts.md)): 1 to 16 charts in 56 arrangements with one active chart, **Sync in layout** switches (symbol, interval, crosshair, time, price scale, date range) and named layouts you can save (Ctrl/Cmd+S), autosave, copy, rename and reopen
- Interval picker ([guide](docs/guide/timeframes.md)): favourite intervals on the top bar, a grid by unit, a list from the chart legend, and any number-and-unit timeframe such as 2h, 10m or 3M by typing it
- Drawings ([guide](docs/guide/drawings.md)): trend line, horizontal line, ray, rectangle, Fibonacci, text notes, measure and magnet, saved per symbol, each with its own style and a settings dialog
- AI apps ([guide](docs/guide/mcp.md)): a built-in MCP server lets LM Studio, Claude Desktop or any MCP client read symbols, price history, alerts, watchlists, status and server jobs, and, with an access token you set, run backtests, manage alerts and edit watchlists
- Price alerts ([guide](docs/guide/alerts.md)): the server watches prices around the clock and can message you on Telegram
- Watchlist ([guide](docs/guide/watchlist.md)): lists, sections, tags and live quotes
- Pine Script ([guide](docs/guide/pine.md)): Pine v5 and v6 indicators and strategies, an editor pane, old-script conversion, TradingView libraries and a side-by-side compare page
- Live streaming candles (the server keeps one exchange websocket per feed, shared by all tabs, with auto-reconnect and a Binance fallback host)
- Connection health light in the top bar: whether each exchange's price history, symbol lookup and live stream is working right now, with a "Test now" button (the server checks about once a minute; `VOST_STATUS_INTERVAL=0` turns that off)

**Data** ([guide](docs/guide/data.md))
- **Binance** — free public crypto klines + realtime websocket, no key
- **Yahoo Finance** — stocks, ETFs, indices, forex, crypto (some markets delayed; each chart's [badge](docs/guide/data.md#currency-and-market-badge) says which), no key
- **China and Hong Kong** - Shanghai, Shenzhen and Hong Kong stocks and indices from Eastmoney, with Tencent as the fallback ([how to write a symbol](docs/guide/data.md#china-and-hong-kong)), no key
- **Demo** — deterministic synthetic candles, fully offline
- **CSV import** — auto-detects delimiter, header, column roles, and ~8 timestamp formats (see [CSV support](#csv-import--the-offline-workflow))
- Local library: imported datasets are kept on the server (in its data folder); chart & backtest with no market-data network

**Backtesting** ([guide](docs/guide/backtesting.md))
- Built-in strategies: SMA/EMA crossover, MACD, RSI mean-reversion, Bollinger (breakout & reversion), Donchian breakout, Buy & hold — plus **custom JavaScript strategies**
- Engine: single position, next-bar-open fills, bps fees & slippage per side, intrabar stops/takes (stop-first conservative assumption, gap-through fills), shorts optional
- Results: 20+ metrics (CAGR, Sharpe, Sortino, Calmar, max drawdown & duration, profit factor, exposure, expectancy…), equity + underwater chart, full trade log, CSV exports, trade markers drawn on the chart
- Time range: the backtester and the optimizer run on the From / To range set in the Backtest pane (default: all loaded data)
- **Optimizer**: grid-search any number of parameters, ranked by any metric, with a clickable heatmap and a Cancel button — apply the best combo and re-run in one click

## Quick start

### Docker (recommended for self-hosting)

```bash
git clone https://github.com/cbundy/Vost.git
cd Vost
git checkout vX.Y.Z   # a release tag from the Releases page (or: git clone --branch vX.Y.Z ...)
docker compose up -d
```

Open <http://localhost:8787>. Done. The running version is shown in the top bar (next to the logo), in `GET /api/health` and in the server startup log.

### Local (Node 24 recommended, 22.18+ supported)

```bash
git clone https://github.com/cbundy/Vost.git
cd Vost
git checkout vX.Y.Z   # a release tag from the Releases page (or: git clone --branch vX.Y.Z ...)
npm install
npm run build     # typecheck + bundle the web client and the server engine
npm start         # serves http://localhost:8787
```

### Development

```bash
npm run dev        # API server (:8787) + Vite dev server (:5173) with HMR
npm test           # unit + integration tests (vitest)
npm run typecheck  # strict TypeScript
npm run -s e2e:capture -- chart  # screenshots/video into docs/evidence (see docs/e2e-visual-verification.md)
```

## Data sources

| Provider | Coverage | Key needed | Live | Notes |
|---|---|---|---|---|
| **Binance** | Crypto (1000+ pairs) | No | ✅ | Public REST + websocket. Falls back to `data-api.binance.vision` when the main host is region-blocked. |
| **Coinbase** | Crypto spot | No | Yes (built from trades) | Public REST candles (300 per request). The public feed has no candle channel, so the server builds live candles from its trade stream, starting each bar from Coinbase's own candle. 30m, 4h, 1w and 1M are built from lower timeframes (marked `*` in the picker) and stream live too. |
| **Kraken** | Crypto spot | No | ✅ | Public REST + websocket v2. History is limited to the latest 720 candles per timeframe. 1M is built from daily candles (marked `*`) and streams live too. |
| **Bybit** | Crypto spot | No | ✅ | Public v5 REST (1000 per request) + websocket. |
| **OKX** | Crypto spot | No | ✅ | Public v5 history candles (100 per request) + websocket. |
| **MEXC** | Crypto spot | No | ✅ | Public v3 REST (500 per request) + websocket. Short timeframes reach back a limited time (1m about 30 days). |
| **Gate** | Crypto spot | No | ✅ | Public v4 REST (1000 per request) + websocket. Only the latest 10000 candles per timeframe are served. 1M is built from daily candles (marked `*`). |
| **Binance Perps, Bybit Perps, OKX Perps** | USDT perpetual futures | No | ✅ | Public futures REST + websocket, with full history and symbol search. |
| **Hyperliquid Perps** | Crypto perpetuals | No | ✅ | Public info API (POST) + websocket. Only the latest 5000 candles per timeframe are kept. |
| **Hyperliquid Spot** | Crypto spot | No | ✅ | Same API; pairs are written `HYPE/USDC`. Only the latest 5000 candles per timeframe are kept. |
| **Yahoo Finance** | Stocks, ETFs, indices, FX, crypto | No | — | Public chart API. Some markets are delayed, shown by the chart's [badge](docs/guide/data.md#currency-and-market-badge). Intraday history limits apply (1m ≈ 7 days, 1h ≈ 2 years). 4h is built from 1h on the exchange's session calendar (marked `*`). |
| **China and Hong Kong** | Shanghai, Shenzhen and Hong Kong stocks and indices | No | - | Unofficial Eastmoney endpoints, switching to Tencent by itself when they fail; delayed. Forward, backward or no price adjustment, written into the symbol (`SSE:600519:back`). Hong Kong and back adjusted intraday bars have no fallback. |
| **Demo (offline)** | Synthetic | No | — | Deterministic random walk — try the whole app with zero network. |
| **CSV import** | Anything you have | No | — | Fully offline workflow. See below. |

The **Build** toggle next to the timeframe picker (remembered, off by default) builds every timeframe above the provider's lowest from the next lower native one instead of using the exchange's own bars; see [docs/DATA-SOURCES.md](docs/DATA-SOURCES.md). To chart any other interval (such as 2h, 10m, 3d, 2w or 3M), open the interval grid and type it: it is built from the best lower timeframe the provider has, saved on the server, and can be removed from the grid.

For a full comparison of these and candidate providers (limits, CORS, keys, terms), see [docs/DATA-SOURCES.md](docs/DATA-SOURCES.md).

The Vost server fetches all remote market data for the browser (`/api/history`, `/api/search`, `/api/symbols`, `/api/providers`) and only talks to a fixed set of providers (and, to look up the TradingView libraries a Pine script imports and to search for and fetch the open-source TradingView indicators you add, to `www.tradingview.com` and `pine-facade.tradingview.com`, and, for the crypto lists of the market search at `/api/market-lists`, to `api.coingecko.com` and optionally `pro-api.coinmarketcap.com`, and, for the BTC and ETH options figures at `/api/options` and the DVOL history at `/api/options/dvol`, to `www.deribit.com`). About once a minute it also makes a small test request to each provider's history, symbol-search and live feeds (40 checks, spread out, with the full symbol lists only every 10th round) to power the connection health light at `/api/status`; set `VOST_STATUS_INTERVAL=0` to switch that off. Your browser never calls those third parties for history or symbol search. Live candles also come from the server: it keeps one websocket per exchange feed, shared by every open tab, and streams the updates to the browser over one same-origin `/api/live` event stream per tab, shared by all its charts, so the browser talks to no exchange at all. For crypto exchange markets it can also stream live trades and the order book over a second stream, `/api/orderflow` (see [order flow](docs/guide/order-flow.md)). It also records a list of markets around the clock (BTC and ETH on Binance, Coinbase and Hyperliquid by default, up to 20000 bars on every timeframe), keeping their live connections open and their history on disk. Every 5 minutes it also records the BTC and ETH gamma exposure by strike from Deribit into an options history on disk, kept 30 days, even when no one is looking (`VOST_OPTIONS_RECORD=off` turns that off). The server also keeps your price alerts in a small file and watches prices for them around the clock, so an alert fires once when the price crosses its level even with every browser tab closed. Vost no longer runs without its Node server: the app loads and saves your settings, layouts, drawings, watchlists and datasets through it, so a static-only deployment is not supported.

> **Bring your own API:** add a server adapter in `server/providers/` and a catalog entry in `shared/providerCatalog.ts` — the UI picks it up automatically in the provider dropdown. See [CONTRIBUTING.md](CONTRIBUTING.md#adding-a-data-provider).

## CSV import — the offline workflow

Drag a file (or paste text) into **Import CSV**. The parser auto-detects:

- **Delimiter**: comma, semicolon, tab, pipe, space
- **Header**: present/absent (and MT4/MT5 `<DATE>` `<TIME>` style headers)
- **Columns**: time/date, open, high, low, close, volume — matched by name or by position
- **Timestamps**: UNIX seconds / milliseconds / nanoseconds, `YYYY-MM-DD`, `YYYY/MM/DD`, `dd/mm/yyyy` & `mm/dd/yyyy`, `YYYYMMDD`, `2024.01.02 09:30`, Excel serial numbers, month names
- **Split DATE + TIME columns** (classic MT4/MT5 exports)
- Rows are validated (high ≥ max(o,c), low ≤ min(o,c)), duplicates collapsed, and the bar interval is inferred

Everything is editable in a column-mapping preview before import. Two ready-made examples live in [`examples/`](examples/):

```bash
# standard daily CSV with header
open examples/sample-daily.csv
# tab-separated MT5-style export with split DATE/TIME
open examples/sample-mt5-format.csv
```

Imported datasets are saved on the server, in its data folder (Library section in the side panel), and can be exported back to CSV at any time.

## Backtesting

Signals are computed per bar from data **up to and including that bar**, then executed at the **next bar's open** — no look-ahead, ever. Fees and slippage are charged on both sides in basis points.

| Strategy | Idea | Parameters |
|---|---|---|
| SMA crossover | Golden/death cross | fast, slow, direction |
| EMA crossover | Faster cross | fast, slow, direction |
| MACD | Histogram > 0 | fast, slow, signal, direction |
| RSI mean reversion | Buy the oversold cross back up | length, oversold, overbought, direction |
| Bollinger | Band breakout or mean reversion, exit at middle | length, mult, mode, direction |
| Donchian breakout | Turtle-style channel break | entry, exit, direction |
| Buy & hold | The benchmark | — |
| Custom (JS) | Your code | your params (JSON) |

Risk controls: initial capital, position size (% of equity), fees (bps), slippage (bps), stop loss %, take profit %, long/short toggle.

The **Optimizer** runs full backtests over a parameter grid of any number of parameters in a dedicated Web Worker (progress bar and Cancel included), ranks results by any metric, and renders a heatmap. Click a cell → parameters applied → backtest re-run. The backtester and the optimizer both run on the time range set in the Backtest pane (empty = all loaded data).

Custom strategies are plain JavaScript with indicator helpers, executed in the worker:

```js
// Available: candles, params, indicators {sma, ema, rsi, macd, bollinger, atr,
// vwap, highest, lowest, stdev, crossover, crossunder}
// Return per-bar signals: 1 = long, 0 = flat, -1 = short, null = warm-up
const fast = indicators.sma(undefined, params.fast || 10);
const slow = indicators.sma(undefined, params.slow || 30);
const signals = new Array(candles.length).fill(null);
for (let i = 0; i < candles.length; i++) {
  if (fast[i] == null || slow[i] == null) continue;
  signals[i] = fast[i] > slow[i] ? 1 : 0;
}
return signals;
```

Full guide: [docs/STRATEGIES.md](docs/STRATEGIES.md).

## Architecture

```
Vost/
├── client/                    # Vite + React + TypeScript web app
│   └── src/
│       ├── components/        # UI: chart panel, top bar, dock, CSV modal…
│       ├── lib/
│       │   ├── providers/     # provider registry, /api client, live stream client, demo
│       │   ├── backtest/      # engine, metrics, strategies, optimizer
│       │   ├── csv.ts         # dialect-tolerant CSV import engine
│       │   ├── indicators.ts  # SMA/EMA/RSI/MACD/BB/ATR/VWAP…
│       │   └── workers/       # backtest Web Worker
│       └── state/             # app store (prefs, datasets, layout, saved layouts) + one chart store per chart (data, runs, live)
├── server/
│   ├── index.mjs              # entry point: checks the Node version, then loads main.ts
│   ├── main.ts                # zero-dep Node server: static files + the /api routes
│   ├── api.ts                 # /api/providers, /history, /symbols, /search, /options
│   ├── alerts/                # /api/alerts: stored price alerts, watched around the clock
│   ├── trading/               # /api/trading: the Paper account (pretend money on live prices)
│   ├── live/                  # /api/live and /api/orderflow (orderFlow*.ts, orderBook.ts): shared exchange websockets streamed to the browser
│   └── providers/             # one REST adapter per data provider (Binance, Yahoo, …)
├── shared/                    # wire types and the provider catalog, used by server and client
├── examples/                  # ready-to-import sample CSVs
└── docs/                      # user guide (docs/guide), strategy authoring & deployment guides
```

- The **server** does two things: serve `client/dist` and answer the market-data API by calling the public provider APIs for the browser (many of them send no CORS headers), including the live candle stream. Its state on disk is the price-alerts file (`alerts.json`), the Paper account (`paper.json`), the app's settings (one file per setting in the `settings/` folder), the server jobs (one file per job in the `jobs/` folder), the Pine libraries it keeps for scripts that import them (`pine-libraries.json`: open-source TradingView libraries it fetched, and ones you pasted), the TradingView indicators you added (`pine-indicators.json`) and the candle store (`candles.sqlite`, a SQLite file written through Node's built-in `node:sqlite`), both in `VOST_DATA_DIR`; the candle store holds chart history for the markets the server records and is safe to delete (history is refetched from the exchange). The symbol-list cache and the open exchange websockets are in memory. It is TypeScript that Node runs directly (type stripping) and installs no npm package at runtime; it also runs a prebuilt engine bundle (`server/dist/engine.mjs`, made by `npm run build`) in background worker threads.
- The **client** holds everything else: CSV parsing, indicator math, backtests (in a Web Worker) and what you see. Everything it keeps (settings, layouts, drawings, watchlists, datasets) is saved on the server through `/api/settings`; drawing pictures go through `/api/images` and the strategy maker's data through `/api/strategy-maker`. `/api/jobs` runs heavy jobs (backtests, optimizer, Monte Carlo, strategy maker) on the server and keeps their results.

### Configuration

| Variable | Where | Default | Meaning |
|---|---|---|---|
| `PORT` | server | `8787` | HTTP port |
| `HOST` | server | `0.0.0.0` | Bind address (use `127.0.0.1` behind a reverse proxy) |
| `VOST_RECORD` | server | BTC and ETH on Binance, Coinbase and Hyperliquid | Markets recorded at all times: `provider:SYMBOL` or `provider:SYMBOL:tf/tf`, separated by commas or spaces; `off` records nothing |
| `VOST_RECORD_BARS` | server | `20000` | Bars kept per recorded series (at least 100) |
| `VOST_OPTIONS_RECORD` | server | on | `off` stops the server recording the BTC and ETH gamma exposure by strike every 5 minutes |
| `VOST_OPTIONS_RECORD_DAYS` | server | `30` | Days of options history kept (at least 1) |
| `VOST_SERVER_URL` | dev | `http://localhost:8787` | Target for the Vite dev proxy |

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for Docker, systemd and nginx/TLS examples.

## Roadmap

- [x] Drawing tools: trend line, horizontal line, ray, rectangle, Fibonacci retracement and text notes (select, move, resize, delete, undo/redo, saved per symbol), per-drawing styles (colour, opacity, width, line style, fill, extend, Fibonacci levels, text size) with a settings dialog (double-click a drawing), saved defaults and per-timeframe visibility, magnet, hide all, delete all and touch drawing with a phone menu, plus a temporary measure tool (price change, percent, bars and time)
- [x] Price alerts (stored and watched by the server around the clock, optional Telegram message)
- [ ] Alerts on indicator conditions
- [x] Multiple chart layouts (named, saved on the server)
- [ ] Compare mode
- [ ] More providers: keyless crypto exchanges (Coinbase, Kraken, Bybit, OKX) then free-key Twelve Data and Alpha Vantage - see [docs/DATA-SOURCES.md](docs/DATA-SOURCES.md)
- [ ] Walk-forward & portfolio (multi-asset) backtesting
- [ ] PWA install for full offline app caching
- [ ] Indicator/strategy plugin files loaded from disk

PRs are very welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

## Pine Script

Vost can run Pine Script indicators and strategies in the background worker, using [PineTS](https://github.com/QuantForgeOrg/PineTS). PineTS is licensed AGPL-3.0-only; Vost itself stays MIT. See [docs/PINE.md](docs/PINE.md). The page at `/compare` shows 2 to 4 Pine scripts side by side and marks how each differs from a reference script.

## Disclaimer

Vost is a tool for research and education. Market data may be delayed, incomplete or inaccurate; backtest results are hypothetical and ignore many real-world effects (liquidity, funding, borrow costs, survivorship bias…). Nothing here is financial advice. Respect the terms of service of any data provider you use.

## License

[MIT](LICENSE) — do whatever you want, no warranty.

The icons, emojis and stickers bundled for the drawing tools come from Lucide, Twemoji and OpenMoji under their own licences, credited in [docs/third-party-notices.md](docs/third-party-notices.md).
