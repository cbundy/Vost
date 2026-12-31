# Deploying Vost

Vost is a static web client plus a tiny Node server with no runtime npm packages. The server does three things:

1. serves `client/dist` (the built web app),
2. answers the market-data API (`/api/providers`, `/api/history`, `/api/symbols`, `/api/search`): it calls the public provider APIs (Binance, Yahoo, …) on the browser's behalf, because many of them send no CORS headers,
3. keeps price alerts (`/api/alerts`) and watches prices for them around the clock, even with every browser tab closed.
4. looks up and keeps the TradingView libraries that Pine scripts import (`/api/pine/libraries`),
5. builds the crypto lists of the market search from CoinGecko or CoinMarketCap (`/api/market-lists`).
6. offers tools to AI apps over the Model Context Protocol (`/api/mcp`): read-only ones, and, only when you set the access token `VOST_MCP_TOKEN`, actions that run a backtest, change price alerts and watchlists or place paper orders: see [MCP](guide/mcp.md).
7. relays an assistant chat to a model server you run or choose (`/api/assistant`), off until `VOST_LLM_URL` is set.

There is state on disk, all in the data folder (`VOST_DATA_DIR`): the alerts file, `alerts.json`, the Paper account file, `paper.json` (the pretend cash, orders, fills, positions and trade settings of paper trading), the `settings/` folder (the app's settings, one `<name>.json` per setting; see the API list below), the `strategy-maker/` folder (the strategy maker's marked trades, find form, trained model and running job; see the API list below), the `jobs/` folder (one file per server job: its summary and, once done, its result, never the candles it ran on; see the API list below), the `images/` folder (the pictures of the Image drawing, one file per picture named by its SHA-256, and `index.json`), the Pine libraries file, `pine-libraries.json` (open-source TradingView libraries the server fetched for scripts that import them, and libraries you pasted), the Pine indicators file, `pine-indicators.json` (open-source TradingView indicators you added, with their author and licence), a candle store, `candles.sqlite` (a SQLite file the server opens with Node's built-in `node:sqlite`, so no npm dependency is added), and the options history, `options-history.sqlite` (the same kind of file; see [Options history](#options-history)). A backup and restore also use names of their own there, which are not part of the data: `.backup-tmp-<ms>/` (while a backup downloads), `.restore-upload-<ms>/` (while one uploads), `.restore-pending/` (a restore waiting for a restart), `.restore-applying/` (while a start puts it in place) and `.before-restore-<ms>/` (the data from before a restore). The options history cannot be rebuilt: deleting it loses it. The candle store holds chart history for the markets the server records (see [Recorded markets](#recorded-markets)); it is safe to delete, because the history is then fetched from the exchange again. Everything else is in memory (the symbol-list cache, the open exchange websockets). The server is TypeScript that Node runs directly (type stripping), so the server installs no npm package at runtime. The one built file is the engine bundle, `server/dist/engine.mjs`, which `npm run build` makes (the Docker image carries it); the server runs it in background worker threads (`VOST_JOB_WORKERS` sets how many) for the jobs of `/api/jobs`. Everything else — CSV parsing and indicators — runs in the visitor's browser, and so do backtests unless Settings, Heavy jobs is set to Server or Auto (then they run in those worker threads; see [Running user code on the server](#running-user-code-on-the-server)), but the app needs the server to start: it loads its settings, layouts, drawings, watchlists and datasets from the `settings/` folder at start and saves them there as you work.

- [Docker](#docker)
- [Docker Compose](#docker-compose)
- [Plain Node / systemd](#plain-node--systemd)
- [Reverse proxy & TLS (nginx)](#reverse-proxy--tls-nginx)
- [Behind a sub-path](#behind-a-sub-path)
- [Static-only hosting (not supported)](#static-only-hosting-not-supported)
- [Environment variables](#environment-variables)
- [Health checks & updates](#health-checks--updates)
- [Troubleshooting](#troubleshooting)

---

## Docker

A multi-stage `Dockerfile` is included: it installs dependencies, builds the client and produces a small runtime image with only the server + built assets.

```bash
docker build -t vost .
docker run -d --name vost -p 8787:8787 --restart unless-stopped vost
```

Open <http://localhost:8787>. The image runs as a non-root user. Mount a volume on `/data` to keep your data across container re-creation (`-v vost-data:/data`): alerts, settings, layouts, drawings, watchlists, datasets, pictures and strategy maker data all live there. Without it they live and die with the container.

## Docker Compose

```bash
docker compose up -d --build
```

The included `docker-compose.yml`:

- publishes port `8787`,
- restarts unless stopped,
- maps `PORT`/`HOST` from `.env` (copy `.env.example` → `.env`),
- adds a container health check hitting `/api/health`.

Updating:

```bash
git fetch --tags
git checkout vX.Y.Z   # the release to run, from the Releases page
docker compose up -d --build
```

## Plain Node / systemd

Requirements: Node **24** recommended (`node --version`); Node 22.18+ is the minimum supported (older versions print `Vost needs Node 22.18 or newer` and exit).

```bash
git clone https://github.com/cbundy/Vost.git
cd Vost
npm ci            # or npm install
npm run build     # typecheck + bundle -> client/dist and server/dist/engine.mjs
PORT=8787 npm start
```

Ready-made systemd unit (`/etc/systemd/system/vost.service`):

```ini
[Unit]
Description=Vost — self-hosted charts & backtesting
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=vost
WorkingDirectory=/opt/vost
Environment=NODE_ENV=production
Environment=PORT=8787
Environment=HOST=127.0.0.1
ExecStart=/usr/bin/node server/index.mjs
Restart=on-failure
RestartSec=3

# Hardening (the server only needs to read its own directory)
NoNewPrivileges=true
ProtectSystem=full
ProtectHome=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

```bash
sudo useradd --system --home /opt/vost --shell /usr/sbin/nologin vost
sudo rsync -a --exclude node_modules --exclude .git ./ /opt/vost/
cd /opt/vost && npm ci && npm run build
sudo chown -R vost:vost /opt/vost
sudo systemctl enable --now vost
```

`HOST=127.0.0.1` makes the app reachable only through your reverse proxy — recommended for internet-facing hosts.

## Reverse proxy & TLS (nginx)

Assuming Vost runs on `127.0.0.1:8787`:

```nginx
server {
    listen 443 ssl http2;
    server_name charts.example.com;

    ssl_certificate     /etc/letsencrypt/live/charts.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/charts.example.com/privkey.pem;

    # Security headers (static app, no inline scripts required)
    add_header X-Content-Type-Options nosniff always;
    add_header X-Frame-Options SAMEORIGIN always;
    add_header Referrer-Policy strict-origin-when-cross-origin always;

    # Settings, datasets, pictures and strategy maker data are saved through /api; nginx's default 1 MB cap refuses big ones
    client_max_body_size 128m;

    # Live candles: a long-lived event stream, so no buffering and no short read timeout
    location /api/live {
        proxy_pass http://127.0.0.1:8787;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 1h;
    }

    # Order flow (trades and order book): the same kind of stream, so the same treatment
    location /api/orderflow {
        proxy_pass http://127.0.0.1:8787;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 1h;
    }

    location / {
        proxy_pass http://127.0.0.1:8787;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}

server {
    listen 80;
    server_name charts.example.com;
    return 301 https://$host$request_uri;
}
```

Notes:

- `/api/live` and `/api/orderflow` are server-sent-events streams. Without their `location` blocks above (`proxy_buffering off`, a long `proxy_read_timeout`) the proxy holds the events back or cuts the stream, and the live indicator will not recover cleanly. The server also sends a `: ping` comment every 15 s and replies with `X-Accel-Buffering: no`.
- The app saves your settings, layouts, drawings, watchlists, datasets, pictures and strategy maker data through `/api` (requests of up to 32 MB, 5 MB for a picture, 64 MB for the one-time settings move and 128 MB for a strategy maker import or move). A proxy's request-size cap below that (nginx defaults to 1 MB) answers `413`, and the app then reports the save as refused and does not retry it, so raise the cap as in `client_max_body_size` above.
- Hashed assets (`/assets/*.js`, `*.css`) are served with `Cache-Control: immutable`; `index.html` with `no-cache`. Don't override this — it's what makes updates instant.
- If you gate the app behind HTTP basic auth or an SSO proxy, protect `/` **and** `/api/*` so the market-data API isn't left open.

## Running user code on the server

With **Server** (or **Auto**, when it picks the server) under Settings, Heavy jobs, Pine and custom-code strategies run their backtests, optimizer runs and Monte Carlo runs in the server's worker threads. The code a visitor writes there runs with the full rights of the Vost server process: the data folder, the environment (including the Telegram token), the network and child processes. Vost has no login, so anyone who can reach the page can run code on the host. Keep Vost on a trusted network, or put it behind a login (see [Reverse proxy & TLS](#reverse-proxy--tls-nginx)). Chart indicators always run in the browser.

## Behind a sub-path

The client calls `/api/...` with absolute paths, so it assumes it's served from the domain root. The built-in manual (the user guide, opened by the Help button) is served the same way, at `/docs` from the domain root. The simplest reliable setup for `https://example.com/charts/` is to keep Vost at the root, or mount it on a dedicated subdomain (`charts.example.com`) and use the nginx block above. Sub-path mounting is possible with a prefix-stripping proxy but is not a tested configuration yet.

## Static-only hosting (not supported)

Deploying `client/dist/` alone (GitHub Pages, Netlify, S3, nginx serving files) is no longer supported. The app reads everything it keeps (settings, layouts, drawings, watchlists, datasets) from `/api/settings` when it starts, so without the Node server it shows "The Vost server cannot be reached" and builds no chart. Always serve the app through the Node server (or Docker).

`npm run dev` automatically proxies `/api/*` from Vite (:5173) to the Node server (:8787).

## Environment variables

| Variable | Applies to | Default | Meaning |
|---|---|---|---|
| `PORT` | server (runtime) | `8787` | HTTP listen port |
| `HOST` | server (runtime) | `0.0.0.0` | Bind address; use `127.0.0.1` behind a proxy |
| `VOST_STATUS_INTERVAL` | server (runtime) | `60` | Seconds between background health checks of the exchanges (see `/api/status`); `0` turns them off, and the status then stays `unknown` until someone presses "Test now" or real requests report in |
| `VOST_JOB_WORKERS` | server (runtime) | CPU count minus one (at least 1) | Worker threads the server runs its background jobs on, using `server/dist/engine.mjs` (made by `npm run build`; without it the server still starts and a job reports `server jobs unavailable: run npm run build`). A positive integer; anything else uses the default. It bounds how many jobs run at once: the rest of the jobs wait queued, in order |
| `VOST_DATA_DIR` | server (runtime) | `<repo>/data` (`/data` in the Docker image) | Folder for `alerts.json`, `paper.json`, `pine-libraries.json`, `pine-indicators.json`, `candles.sqlite`, `options-history.sqlite`, the `settings/`, `strategy-maker/`, `jobs/` and `images/` folders (plus `settings-imported-<ms>.json` and `strategy-maker-imported-<ms>.json` archives), created on first write. If it is not writable the server still starts, alerts, settings and strategy maker data can be listed but every change answers `503` naming this variable, Pine libraries are still fetched and served but not kept (pasting one answers `503`), and the candle store is off (charts then come from the exchange as before) |
| `VOST_RECORD` | server (runtime) | `binance:BTCUSDT binance:ETHUSDT coinbase:BTC-USD coinbase:ETH-USD hyperliquid-perps:BTC hyperliquid-perps:ETH` | The markets the server records at all times, separated by commas or spaces. Each entry is `provider:SYMBOL` (every timeframe the provider's live feed supports) or `provider:SYMBOL:tf/tf` (those timeframes only), e.g. `binance:BTCUSDT:1h/1d`. `off` records nothing. A bad entry is skipped with a `[recorder]` warning. See [Recorded markets](#recorded-markets) |
| `VOST_RECORD_BARS` | server (runtime) | `20000` | Bars kept per recorded series; an integer of at least 100 (a bad value logs a warning and uses the default) |
| `VOST_OPTIONS_RECORD` | server (runtime) | on | `off` records no options history. Otherwise the server records the BTC and ETH gamma exposure by strike, 30-day ATM implied volatility and 25 delta risk reversal every 5 minutes, which calls `www.deribit.com` even when no one is looking. See [Options history](#options-history) |
| `VOST_OPTIONS_RECORD_DAYS` | server (runtime) | `30` | Days of options history kept; an integer of at least 1 (a bad value logs a warning and uses the default) |
| `VOST_ALERT_POLL` | server (runtime) | `60` | Seconds between price polls for alerts and the Paper account on providers without a live feed (Yahoo); values below 10 count as 10. Binance, Coinbase, Kraken, Bybit, OKX, MEXC, Gate and Hyperliquid alerts use the shared live stream instead |
| `VOST_TELEGRAM_BOT_TOKEN` | server (runtime) | unset | Bot token from [@BotFather](https://t.me/BotFather) (`/newbot`). With `VOST_TELEGRAM_CHAT_ID` also set, every alert that fires sends one Telegram message. **A secret**: it is never logged or returned by the API, but keep it out of git and tickets. Needs outbound access to `api.telegram.org` |
| `VOST_TELEGRAM_CHAT_ID` | server (runtime) | unset | Chat that receives the messages. Send your bot a message, then open `https://api.telegram.org/bot<token>/getUpdates` and read `message.chat.id`. If only one of the two Telegram variables is set the server logs a warning and sends nothing |
| `VOST_COINMARKETCAP_API_KEY` | server (runtime) | unset | Optional free CoinMarketCap key. With it the crypto market lists (`/api/market-lists`) ask CoinMarketCap first and CoinGecko second; without it only CoinGecko is used. **A secret**: it is never logged or returned by the API (not even when CoinMarketCap echoes it in an error), but keep it out of git and tickets. Needs outbound access to `pro-api.coinmarketcap.com` |
| `VOST_MCP_TOKEN` | server (runtime) | unset | Access token of the MCP actions, at least 16 characters (a shorter one is ignored with a warning). An MCP client that sends it as `Authorization: Bearer <token>` may run server backtests, create, edit and delete price alerts, edit the watchlists and trade the Paper account; unset, the MCP tools only read. **A secret**: it is never logged or returned, but keep it out of git and tickets. It guards the MCP actions only, not the REST API |
| `VOST_LLM_URL` | server (runtime) | unset | Base URL, including `/v1`, of an OpenAI-compatible model server (Ollama, LM Studio, llama.cpp, ...), e.g. `http://localhost:11434/v1`; turns the assistant on (`/api/assistant`). Only `http:` and `https:` without user, password or query: anything else is ignored with a warning. The server needs outbound access to that host and port; inside Docker, `localhost` is the container itself. Chat messages, the chart context and tool results (price history, alerts, watchlists) are sent there |
| `VOST_LLM_MODEL` | server (runtime) | first listed | Model the assistant uses when a request names none |
| `VOST_LLM_API_KEY` | server (runtime) | unset | Sent to the model server as `Authorization: Bearer <key>`. **A secret**: it is never logged or returned, but keep it out of git and tickets |
| `VOST_SERVER_URL` | Vite dev server | `http://localhost:8787` | Upstream for the dev-time `/api` proxy |

Variables are read once at process start. See [`.env.example`](../.env.example).

## Health checks & updates

- `GET /api/health` → `{ ok, version, uptimeSeconds, node, clientsBuilt }`. `version` is the running release (the top bar and the startup log show the same number). Use it for Docker health checks, uptime monitors and load-balancer probes.
- `GET /api/status` → `{ server: { state, version, uptimeSeconds }, intervalSeconds, checks: [...], candles: { on, series, rows, bytes }, recorder: { on, depthBars, series: [{ provider, symbol, timeframe, live, lastCandleTime, missingBars, refills, lastRefillAt, lastError }] } }`: one check per exchange and data type (price history, symbol lookup, live stream; 40 in all), each with `state` (`ok`, `degraded`, `down`, `unknown`), `latencyMs`, `checkedAt`, `lastOkAt`, `error` and `source` (`probe`, `relay` or `traffic`). It backs the connection light in the top bar; add `?refresh=1` to run a fresh round of checks first (rate limited: a refresh within 15 s of the last round reuses it). Unlike `/api/health` it reports on the exchanges, not just on Vost. The server makes these test requests itself about every `VOST_STATUS_INTERVAL` seconds, so an outbound firewall must allow the same exchange hosts as the data requests, and every state change is logged as `[status] <provider> <feed> <old> -> <new>`.
- Updating to a release = `git fetch --tags && git checkout vX.Y.Z && npm ci && npm run build && restart`. Hashed asset filenames change, so clients pick up the new build on next load; no cache-busting dance needed.
- `GET /api/alerts` → `{ alerts: [...], telegram: { configured }, email: { configured: false }, webhook: { available: true } }`; `POST /api/alerts/telegram-test` sends a test message (`200 { ok: true }`, `503` when Telegram is not set up, `502` when Telegram refuses or cannot be reached; same-origin and JSON like the other writes); `POST /api/alerts/webhook-test` with `{ "url": "..." }` posts `{"text": "Vost: test message"}` there (`200 { ok: true }`, `400` for an address that is not allowed, `502` naming why it failed; same-origin and JSON too); each firing sends a Telegram message and the alert records `telegram` (`sent`, `failed` or `off`) of the latest one and, on failure, `telegramError`; `POST /api/alerts`, `PUT /api/alerts/<id>` and `DELETE /api/alerts/<id>` change them, and `GET /api/alerts/events` is an event stream of every change and every firing. Alert changes are same-origin only: they must be `application/json` and must come from the Vost page itself (a request with a foreign `Origin` header or `Sec-Fetch-Site: cross-site` gets `403`), and alert replies carry no CORS header. A reverse proxy must therefore pass the `Host` header through unchanged.
- An alert has `conditions` (1 to 5, which must all hold on the same candle): `{ kind, level }` for `crosses-above`, `crosses-below`, `crossing`, `greater-than` and `less-than`; `{ kind, lower, upper }` for `entering-channel`, `exiting-channel`, `inside-channel` and `outside-channel`; `{ kind, percent, bars }` for `moving-up` and `moving-down` (percent at most 1000, measured from the lowest or highest close of the last `bars` closed candles, at most 100). It also has `interval` (a timeframe of the provider, default its smallest), `check` (`instant`, the default, checks every price update; `close` only closed candles), `trigger` (`once`, the default; `once-per-bar`; `once-per-bar-close`, which fires only on a closed candle, so give crossing conditions `check: "close"` with it; `every-time`, each time the conditions start to hold), `expiresAt` (unix ms or `null`), `notify` (`{ toast, email, webhook, sound }`; `webhook` is an http or https URL without a user or password; email and sound are only stored for now), `note` (at most 2000 characters), `status` (`active`, `paused`, `triggered` after a `once` alert fired, or `expired`), `fireCount` and `lastFiredAt`. `POST` and `PUT` also take the single-level form `condition` (`crossing-up`, `crossing-down` or `crossing`) with `level`, not together with `conditions`; on `PUT` it changes the first condition. `PUT` with `{ "status": "paused" }` pauses, `{ "status": "active" }` resumes and arms the alert again (refused once `expiresAt` has passed), and any other change arms it again too.
- A firing of an alert with `notify.webhook` sends one `POST` with `content-type: application/json` to that address. A `note` that is a JSON object or list (once its placeholders are filled) is the body as it is; otherwise the body is `{ "text": "<the Telegram wording>", "alert": { id, symbol, provider, interval, conditions, price, firedAt } }` (`firedAt` in unix ms). Redirects are not followed, the server waits 25 s for an answer, and it tries up to three times on a network error or a `5xx` (not on a timeout, a `3xx` or a `4xx`). The alert records `webhook` (`sent` or `failed`) of the latest firing and, on failure, `webhookError`; the log names only the address's host. The server calls any address a visitor gives it, including ones inside your network, so keep Vost on a trusted network (see [Running user code on the server](#running-user-code-on-the-server)). Outbound access to the webhook's host is needed.
- In a `note`, `{{alert.name}}` (symbol and condition), `{{symbol}}`, `{{exchange}}`, `{{interval}}`, `{{open}}`, `{{high}}`, `{{low}}`, `{{close}}`, `{{volume}}` (of the candle that fired it) and `{{time}}` (ISO 8601, UTC) are filled in when the alert fires; the filled text is the alert's `message`, used by the popup, Telegram and the webhook.
- `/api/trading` is the Paper account: pretend money, filled on the server's prices; nothing is sent to any exchange and no keys are needed. `GET /api/trading` → `{ account, orders, fills, positions, settings, writable }`, and `GET /api/trading/events` is an event stream with a `state` event carrying the same on connect and after each change (price-only changes at most once a second). `POST /api/trading/orders` places an order (`{ provider, symbol, side, type, quantity, price?, stopPrice?, reduceOnly?, takeProfit?, stopLoss?, referencePrice?, confirmed? }`) and answers `201` with it; an order the account or the trade settings forbid is kept with `status: "rejected"` and a `rejectReason`. `PUT /api/trading/orders/<id>` changes `price`, `stopPrice` or `quantity` (`422` when forbidden, the order stays as it was) and `DELETE` cancels it. `POST /api/trading/cancel-all` (`{ provider?, symbol? }`), `/flatten` and `/reverse` (`{ provider, symbol, referencePrice? }`) and `/reset` (`{ startingBalance? }`, default 100000, at most 10000000) act on the account; `GET` and `PUT /api/trading/settings` read and save the trade settings. The newest 1000 closed orders and 1000 fills are kept. Same-origin only like the alerts: writes must be `application/json` from the Vost page (`403` otherwise), no reply carries a CORS header, and every change answers `503` naming `VOST_DATA_DIR` when the folder is not writable.
- `GET /api/pine/libraries/<user>/<name>/<version>` → `{ path, source, origin: "tradingview" | "pasted", scriptId?, fetchedAt }`: the stored copy, else a lookup on TradingView (saved on success). `404 { error, reason: "not-found" | "closed-source" }` when TradingView has no open-source copy (remembered for 10 minutes), `502` when TradingView cannot be reached, `400` for a path that is not `user/name/version`. `GET /api/pine/libraries` lists what is stored (no source). `PUT` on the same path with `{ "source": "..." }` (a Pine v5 or v6 library, at most 1 MB) saves a pasted library and `DELETE` removes one; both are same-origin only like the alert writes (`403` for a foreign `Origin` or `Sec-Fetch-Site: cross-site`, no CORS header, `503` naming `VOST_DATA_DIR` when the folder is not writable). The lookup uses TradingView's own web endpoints, which are not an official API and may change; pasting a library is the fallback. An outbound firewall must allow `www.tradingview.com` and `pine-facade.tradingview.com`. Each lookup is logged as `[pine-libraries] <path> <outcome> (...)`.
- `GET /api/pine/indicators/search?q=<text>` → `{ results: [{ scriptId, shortId, name, author, plots, stored }] }`: at most 50 open-source TradingView indicators (up to 3 search pages; `400` for an empty `q`, `502` when TradingView cannot be reached). `POST /api/pine/indicators` with `{ "scriptId": "PUB;..." }` or `{ "link": "https://www.tradingview.com/script/<id>/..." }` fetches the source from TradingView and keeps it in `pine-indicators.json` with its name, author, version and licence (the leading comment block, at most 500 characters), answering the stored summary; adding one that is stored refreshes it. `404 { error, reason: "closed-source" | "not-found" }` for a script TradingView does not share, `400` for a link that is not a `www.tradingview.com/script/` link, a source that is a strategy or a library, or one over 1 MB. `GET /api/pine/indicators` lists what is stored (no source), `GET /api/pine/indicators/<scriptId>` returns one with its source (`404` when missing) and `DELETE` removes one. POST and DELETE are same-origin only like the library writes (`403` for a foreign `Origin` or `Sec-Fetch-Site: cross-site`, no CORS header, `503` naming `VOST_DATA_DIR` when the folder is not writable). Like the libraries it uses TradingView's own web endpoints, which are not an official API and may change; it needs the same two hosts, `www.tradingview.com` and `pine-facade.tradingview.com`. Each lookup and add is logged as `[pine-indicators] <scriptId|link> <outcome> (...)`.
- `GET /api/market-lists` → `{ lists: [...] }`, five lists in order: `crypto-cap`, `crypto-volume` (top 30 by market cap and by 24h volume, mapped to Binance USDT pairs), `stocks-cap`, `stocks-volume` and `indices` (fixed, dated 2026-11-05). Each list has `id`, `title`, `source` (the site and endpoint that answered), `date`, `live`, `entries`, `excluded` and `skipped`, and `stale: true` or `error` when a crypto refresh failed. The crypto lists are fetched from `api.coingecko.com` (or `pro-api.coinmarketcap.com` first when `VOST_COINMARKETCAP_API_KEY` is set) plus Binance's symbol list, kept for 24 hours, shared by concurrent requests, and a failed load is retried at most once a minute (the last good list is served meanwhile, marked `stale`). An outbound firewall must allow those hosts. Each failure is logged once per refresh as `[market-lists] <list> <host> <status or reason>`, never with the key.
- `GET /api/settings` → `{ values: { <name>: <value> } }`, every stored setting; `GET /api/settings/<name>` → the value, or `404`. `PUT /api/settings/<name>` with a JSON body (at most 32 MB) stores it (`204`) and `DELETE` removes it (`204`, or `404`). A name is 1 to 128 letters, digits, `.`, `_` or `-`, starting with a letter or digit (`400` otherwise; `import` and `events` are reserved). `POST /api/settings/import` with `{ "values": { ... } }` (at most 64 MB) stores each valid name the server does not have yet and never overwrites one it has; the values it did not adopt are written together to `settings-imported-<ms>.json` in the data folder, and the answer is `{ adopted: [...], archived: [...], file: <file name or null> }`. `GET /api/settings/events` is a server-sent event stream (a heartbeat every 15 s) with `event: changed` and `data: { "name": "<name>", "writer": "<id>" | null }` after every saved change: a `PUT`, a `DELETE`, each name an import adopted and each watchlist change over MCP. `writer` repeats the `x-vost-writer` header of the request (1 to 64 letters, digits, `_` or `-`), with which the app knows its own changes; it is `null` without one and for MCP. Settings are same-origin only like the alert writes: `403` for a foreign `Origin` or `Sec-Fetch-Site: cross-site` on a write, no CORS header on any reply (reads and `OPTIONS` included), `415` without a JSON content type, `405` for another method, `413` over the size cap, and `503` naming `VOST_DATA_DIR` when the folder is not writable (reads still work). Every `403` and `503` is logged as `[settings] <status> <method> <path>: <reason>`.
- `GET /api/backup` streams every file of the data folder as a gzip-compressed tar (`vost-backup-<version>-<UTC time>.tar.gz`, `cache-control: no-store`, no CORS header). The first entry is `vost-backup.json` (`{ format: 1, app: "vost", version, created, files, bytes }`); temp files, the SQLite `-wal` and `-shm` files and the backup's own folders are left out, symlinks are not followed, and `503` names `VOST_DATA_DIR` when the folder is not writable. `GET /api/backup/status` → `{ files, bytes, pending: <the waiting backup's vost-backup.json> | null }`. `POST /api/backup/restore` takes such an archive as the body (`content-type` `application/gzip`, `application/x-gzip` or `application/octet-stream`; no size cap beyond the disk), checks it and stores it for the next start: `202 { pending, restartNeeded: true }`. It answers `403` for a cross-site request, `415` for another content type, `409` while another upload runs, `400` for a file that is not a Vost backup, is from a newer format, is damaged or holds an unsafe entry, and `503` naming `VOST_DATA_DIR` when the folder cannot be written. `DELETE /api/backup/restore` drops the waiting restore (`204`, or `404`), `405` for another method. Every refused write is logged as `[backup] <status> <method> <path>: <reason>`. Like the rest of the API it has no sign-in: anyone who can reach the server can download all its data, so keep Vost on a trusted network.
- `GET /api/images` → `{ count, bytes, writable }`. `PUT /api/images/<key>?w=<w>&h=<h>` stores a picture of the Image drawing: the body is the raw bytes, `<key>` is their SHA-256 in 64 lowercase hex characters, `w` and `h` are its size (integers 1 to 16384) and the content type is `image/png`, `image/jpeg`, `image/gif` or `image/webp`. It answers `201 { key, w, h }` for a new picture and `200` for one already stored, `400` for a bad key, size or hash, `415 { code: "type" }` when the type or the bytes are not one of the four, `413 { code: "size" }` over 5 MB and `507 { code: "store" }` when the store would pass 50 MB. `GET /api/images/<key>` returns the bytes (cached for a year, `immutable`) or `404`. `POST /api/images/sweep` with `{ "refs": [key, ...] }` (JSON, at most 1 MB) keeps the pictures named in `refs` or anywhere in a stored setting, and removes the others that were last in use over 24 hours ago; the answer is `{ removed: [...] }`, and if the settings cannot be read nothing is removed. Pictures are same-origin only like the settings: `403` for a foreign `Origin` or `Sec-Fetch-Site: cross-site` on a write, no CORS header on any reply, and `503` naming `VOST_DATA_DIR` when the folder is not writable. Every `403` and `503` is logged as `[images] <status> <method> <path>: <reason>`.
- `/api/strategy-maker` keeps the strategy maker's data, same-origin only exactly like `/api/settings` (`403`, `415`, `405`, `413`, `503` naming `VOST_DATA_DIR`, no CORS header on any reply; every `403` and `503` is logged as `[strategy-maker] <status> <method> <path>: <reason>`). `GET /api/strategy-maker/sets` → `{ sets: [...] }`; `GET`, `PUT` (at most 32 MB, the body's `id` must equal the path's, `400` otherwise, `204`) and `DELETE` on `/api/strategy-maker/sets/<URI-encoded set id>`; the same on `/api/strategy-maker/inputs` (the find form), `/api/strategy-maker/model` and `/api/strategy-maker/job` (the server job a Find, Retrain or market search is waiting for, so the page can pick it up again after a reload); `404` when absent. `POST /api/strategy-maker/import` with `{ sets, model }` (at most 128 MB) overwrites all-or-nothing: every file is written to a temp file first and renamed only when all succeeded (`503` and nothing changed otherwise). `POST /api/strategy-maker/migrate` with `{ sets, inputs, model }` (at most 128 MB) stores each record the server lacks, counts a record equal to the server's as present, and keeps the server's copy of a differing one while writing the browser's to `strategy-maker-imported-<ms>.json` in the data folder (never overwriting an existing file); the answer is `{ adopted, present, archived, file }` and it is logged as `[strategy-maker] migrate: adopted N, present P, archived A (<file>)`.
- `/api/jobs` runs heavy jobs on the server, so a page can start one, follow it, and read its result later, even after the tab that started it closed. `POST /api/jobs` with `{ "kind", "request", "scope", "placement"? }` (at most 64 MB) answers `201` with the job summary: `kind` is `run`, `optimize`, `montecarlo`, `find`, `train` or `sweep`; `request` is the worker request body without its `id`; `scope` is a client key of 1 to 200 characters such as `chart:<id>` or `strategy-maker`; `placement` (`{ where: "server" | "browser", reason: "setting" | "auto" | "fallback", benchmarkMs?, benchmark?: { browserMs: number | null, serverMs: number | null, at: number } }`; the `benchmark` is what Auto compared, finite numbers or null, anything else is a `400`) is stored as given. A summary is `{ id, kind, scope, state, progress, stage?, error?, created, started?, finished?, placement? }`, with `state` one of `queued`, `running`, `done`, `failed`, `cancelled` or `interrupted`, `progress` from 0 to 1 and times in ms since the epoch. `GET /api/jobs` → `{ jobs: [...] }`, newest first (`?scope=` keeps one scope); `GET /api/jobs/<id>` → the summary, plus `result` (the engine's final message) when done, or `404`; `GET /api/jobs/events` (optionally `?scope=`) is a server-sent stream with a `job` event carrying the summary on every state change and on progress at most every 250 ms per job, and a `: ping` heartbeat. `DELETE /api/jobs/<id>` cancels a queued or running job (`200` with the summary) or removes a finished one (`204`), `404` for an unknown id. At most `VOST_JOB_WORKERS` jobs run at once; the rest wait queued, in order. An engine error, a worker crash or a failed start makes a job `failed` with the message in `error`. Pine and custom-code strategies are accepted like any other (their code runs on the server, see [Running user code on the server](#running-user-code-on-the-server)); a bad kind, request, scope or placement with `400`, and a server without the engine bundle with `503 { error: "server jobs unavailable: run npm run build" }`. Jobs are same-origin only like the settings: `403` for a foreign `Origin` or `Sec-Fetch-Site: cross-site` on a write, `415` without a JSON content type on `POST`, `405`, `413` over the cap, no CORS header on any reply, and `503` naming `VOST_DATA_DIR` when the folder is not writable. Every `403` and `503` is logged as `[jobs] <status> <method> <path>: <reason>`, and each finish as `[jobs] <id> <kind> <state> in <ms> ms (queued <ms> ms)`. The record of a job (summary and result) is written under `jobs/` on each state change only, and after each finish the finished jobs beyond the newest 100 are removed. A job still queued or running when the server stops is marked `interrupted` (with `finished` set) at the next start; the server does not write it `failed` on shutdown.
- `POST /api/mcp` is the MCP (Model Context Protocol) endpoint for AI apps, Streamable HTTP with plain JSON replies and no session; `GET` answers `405`. A request from another website is refused (`403`). The read tools have no sign-in: anyone who can reach the server can call them. The action tools (run a backtest, create, edit and delete alerts, create watchlists and add or remove their symbols, and place, change, cancel and close paper orders) are listed and run only for a request with `Authorization: Bearer $VOST_MCP_TOKEN`, and are off while that variable is unset. The token guards these MCP actions only: the REST API itself stays open on the network, so any client that is not a browser can still make the same changes through `/api/alerts`, `/api/jobs`, `/api/settings` and `/api/trading`. See [MCP](guide/mcp.md).
- `/api/assistant` is the assistant's server side, same-origin only: a foreign `Origin` or `Sec-Fetch-Site: cross-site` gets `403` and no reply carries a CORS header. `GET /api/assistant` → `{ configured, models, defaultModel, error? }` (`models` as the model server lists them; `error` says why the listing failed). `POST /api/assistant/chat` with `{ "model"?, "messages": [{ "role": "user" | "assistant", "content" }], "context"?: { "provider"?, "symbol"?, "timeframe"?, "range"?: { "from", "to" }, "indicators"?: [] } }` (JSON, at most 1 MB; `range` in unix seconds) answers an event stream: `text { delta }`, `tool { name, args, ok, summary }`, `confirm { id, tool, args, destructive }`, `done { reason: "stop" | "confirm" }` and `error { message }`, ending after `done` or `error`. The model gets the tools of [MCP](guide/mcp.md): those that only read run at once, and an action (run a backtest, create, edit or delete an alert, create a watchlist or add or remove its symbols, or place, change, cancel or close a paper order) waits for `POST /api/assistant/confirm` with `{ "id", "approve": true | false }`, which answers a stream that continues the turn. An id works once (`404` after that) and for 5 minutes; at most 50 actions wait at a time. A request runs at most 8 tool rounds, and ends with an error when the model server sends nothing for 120 s. While `VOST_LLM_URL` is unset every `POST` answers `503`. Actions confirmed here need no `VOST_MCP_TOKEN`: the REST API is already open to the same page. Each approved, declined, expired or capped action is logged as `[assistant] <tool> <outcome> (model=<name> rounds=<n>)`.
- The server writes to disk only to save `alerts.json` (`{ version: 2, alerts }`, atomically, on every change; a version 1 file from an earlier release is converted when read, with each alert becoming a `once`, `instant` alert with one condition, and is written as version 2 by the next save; an earlier release cannot read version 2 and moves it aside), `paper.json` (atomically, on every change; price-only changes at most once a minute; a bad file is renamed `paper.json.bad-<time>` and a fresh account starts), `pine-libraries.json` (atomically, when a library is fetched, pasted or removed; a file it cannot read is renamed `pine-libraries.json.bad-<time>` and the server starts with none), `pine-indicators.json` (the same, when an indicator is added or removed; a bad file is renamed `pine-indicators.json.bad-<time>`) one file per setting under `settings/` (atomically; a file that is not valid JSON is renamed `<name>.json.bad-<ms>` and reads as missing), the `settings-imported-<ms>.json` archive an import may write, one file per server job under `jobs/` (atomically, on each state change; the newest 100 finished jobs are kept), the pictures under `images/` (bytes first, then `index.json`, both atomically; an unreadable `index.json` is renamed `index.json.bad-<ms>` and the index starts empty), one file per strategy maker set (`strategy-maker/set-<sha256 of the set id>.json`) plus `inputs.json`, `model.json` and `job.json` there (atomically, an import all-or-nothing), the `strategy-maker-imported-<ms>.json` archive a migration may write, and to keep `candles.sqlite` and `options-history.sqlite` (each with its `-wal` and `-shm` siblings while it runs). An alerts file it cannot read is renamed `alerts.json.bad-<time>` and the server starts with no alerts. A `candles.sqlite` that is corrupt or of another schema version is renamed `candles.sqlite.bad-<time>` (with its siblings) and a fresh one is created; if that fails too the store is off and the server carries on.

## Backup and restore

**Back up** with Settings > Backup > **Download backup** ([guide](guide/getting-started.md#backup)), or from a script: `curl -o vost-backup.tar.gz http://<server>:8787/api/backup`. The server can keep running: the `.sqlite` files in the archive are consistent snapshots. While it makes the archive it needs free disk space in the data folder for a copy of the two databases. Without the server, stop it and copy the whole data folder (stopping it keeps the `.sqlite` files consistent); `candles.sqlite` is safe to lose and may be skipped, `options-history.sqlite` is not.

**Restore** with Settings > Backup > **Restore from file...**, then restart the server. The upload needs free disk space for the whole unpacked backup, and a reverse proxy in front of Vost must allow a request body that large. At the start, before anything is read, the server moves every file of the data folder into a new `.before-restore-<ms>/` folder and the backup's files into its place; stopped half way, it finishes at the next start. It never deletes a `.before-restore-<ms>/` folder: remove one yourself once you no longer need it. To go back to it, stop the server, move the restored files out of the data folder and the folder's contents up into it.

## Recorded markets

The server keeps a list of markets recorded and live at all times (`VOST_RECORD`; by default BTC and ETH on Binance, Coinbase and Hyperliquid, on every timeframe, back to 20000 bars). On start it fills each series' history from the exchange into `candles.sqlite`, then holds one live connection per series that writes every closed candle to disk. After a dropped connection or a restart it refills the missed span from the exchange, and every 15 minutes it re-checks each series for holes and deletes candles older than the depth (`VOST_RECORD_BARS`). `/api/history` answers a recorded series from disk and asks the exchange only for what is missing and for the forming bar.

What to expect:

- **Always-open connections.** One websocket per series stays open for as long as the server runs: about 45 with the default list. Your firewall must allow the exchange websocket hosts outbound.
- **The first start fetches a lot.** Each series is filled back to the depth, newest first, one request at a time per exchange with a pause between requests (Binance and Coinbase 250 ms, Hyperliquid Perps and Spot share one queue, 1 s; pages of 1000, 300 and 5000 bars). With the default list that is a few thousand requests and takes up to about ten minutes; charts keep working meanwhile (a part not stored yet comes from the exchange). A restart fetches only the bars missed since. Exchanges that hold less history than the depth (weekly and monthly bars, Hyperliquid's latest 5000 bars) are filled with what exists, once.
- **Rate limits.** On HTTP 429 or 418 an exchange's fill pauses for 60 s, doubling up to 15 minutes, and carries on after a success. The other exchanges are not held up.
- **Disk.** Measured by a test: 20000 one-minute rows take about 1.8 MB, around 90 bytes a row. The default list holds roughly 600000 rows at most (the exchanges hold fewer on weekly and monthly bars, and Hyperliquid keeps 5000), so expect on the order of 50 MB. A shorter `VOST_RECORD_BARS` shrinks it in proportion.
- **Changing the list.** A series that leaves the list is no longer served from disk or updated. Its rows stay until you delete them: the server logs `[recorder] not recorded any more: ...` at start. To drop them, stop the server and delete `candles.sqlite` (with its `-wal` and `-shm` siblings); it is rebuilt for the current list on the next start.
- **Where to look.** The start log prints `[recorder] on: N series (...)`. Each fill logs `[recorder] <provider> <symbol> <tf> filled <from>..<to>: <n> candles (cause: start | reconnect | sweep)`. `recorder` in `GET /api/status` shows per series the feed state, the newest stored bar, the bars still missing, the fills done since start and the last error. With the candle store off (data folder not writable) nothing is recorded.

## Options history

Unless `VOST_OPTIONS_RECORD=off`, the server records on every 5-minute boundary the BTC and ETH gamma exposure by strike, with the total and the sums above and below spot, and the 30-day ATM implied volatility and 25 delta risk reversal, into `options-history.sqlite` in `VOST_DATA_DIR`. `GET /api/options/history` answers it (see [Deribit](DATA-SOURCES.md#deribit-options-data)).

- **It cannot be rebuilt.** Deribit has no history, so unlike `candles.sqlite` this file is the only copy: deleting it loses the history. A time the server was down, or a tick failed, stays a gap. Back it up.
- **Calls to Deribit.** Five requests per currency every 5 minutes, even when no one is looking; a panel open at the same moment shares them. Your firewall must allow `www.deribit.com` outbound.
- **Disk.** Measured by a test: about 4 KB a row (one currency at one time, about 100 strikes). Both currencies make 576 rows a day, so the default 30 days take about 70 MB. `VOST_OPTIONS_RECORD_DAYS` changes that in proportion. Each tick deletes the rows older than that.
- **A bad file.** A file that is corrupt, from another schema version or not writable is left as it is: the server logs one `[options-history] store off: ...` line, records nothing and carries on.
- **Where to look.** The start log prints `[options-recorder] on: BTC, ETH every 5 minutes, kept 30 days (<file>)`, or why it is off. A tick that fails logs `[options-recorder] <currency> skipped: <reason>`. `since` in the query answer is the oldest recorded time.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `Vost needs Node 22.18 or newer` | The server runs TypeScript directly and needs Node 22.18+ (24 recommended). Upgrade Node. |
| Yahoo returns `429` | Shared/datacenter IPs are rate-limited by Yahoo's edge. The server retries automatically; if it persists, wait or switch networks. CSV import always works. |
| Stale page after deploy | Hard-refresh once. `index.html` is `no-cache`, but a layer between the browser and Vost may cache HTML — check your reverse proxy isn't overriding `Cache-Control`. |
| Port already in use | `PORT=9090 npm start`, or update `docker-compose.yml`. |
| Client shows "HTTP 404" or "fetch failed" for a remote provider | You're on a static-only deployment without the Node server. Serve the app through the Node server (or Docker). |

## Data provider terms

The bundled providers use only public, keyless endpoints (Binance, Coinbase, Kraken, Bybit, OKX, MEXC, Gate and Hyperliquid REST/WS, Yahoo chart API). They are intended for **personal research use**; if you run a heavily-trafficked public instance, review each provider's terms of service and rate limits first — or plug in your own licensed data API (see [CONTRIBUTING.md](../CONTRIBUTING.md#adding-a-data-provider)).
