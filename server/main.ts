/**
 * Vost server - serves the built web client and the market-data API
 * (`/api/*`), which calls the public provider APIs on the browser's behalf,
 * and the live candle stream (`/api/live`), which shares one exchange
 * websocket per feed between all open tabs.
 *
 * Zero npm dependencies: only Node built-ins (>= 22.18, which runs this
 * TypeScript by type stripping). Started through `server/index.mjs`. Run with
 * `npm start` after `npm run build`, or use `npm run dev` for the Vite dev server.
 *
 * Env:
 *   PORT  (default 8787)
 *   HOST  (default 0.0.0.0)
 *   VOST_STATUS_INTERVAL  seconds between background health checks of the
 *                         exchanges (default 60; 0 turns them off)
 *   VOST_DATA_DIR  folder for the files the server writes: alerts.json, paper.json (the Paper account),
 *                  pine-libraries.json, the settings/ folder (one file per
 *                  setting), the strategy-maker/ folder (marked trades, find form and
 *                  trained model of the strategy maker), the jobs/ folder (one file per server job: its summary and result), the images/ folder (drawing pictures), the candle store and the options history (default <repo>/data; /data in the Docker image).
 *                  /api/backup keeps .backup-tmp-*, .restore-upload-*, .restore-pending, .restore-applying and
 *                  .before-restore-* (the data from before a restore, never deleted) there
 *   VOST_ALERT_POLL  seconds between price polls for alerts and the Paper account on providers
 *                    without a live feed (default 60; minimum 10)
 *   VOST_TELEGRAM_BOT_TOKEN, VOST_TELEGRAM_CHAT_ID  both set: every alert that
 *                       fires is also sent to that Telegram chat (the token is a secret)
 *   VOST_MCP_TOKEN  optional, at least 16 characters (a secret, never logged or returned): an MCP client that
 *                   sends it as `Authorization: Bearer <token>` may run server backtests and change alerts
 *                   through /api/mcp. Unset: the MCP tools only read
 *   VOST_LLM_URL  optional base URL, including /v1, of an OpenAI-compatible model server (Ollama, LM Studio,
 *                 llama.cpp, ...), e.g. http://localhost:11434/v1. Turns the assistant on (/api/assistant)
 *   VOST_LLM_MODEL  optional model the assistant uses by default (else the first one the model server lists)
 *   VOST_LLM_API_KEY  optional key sent to the model server as `Authorization: Bearer` (a secret, never logged
 *                     or returned)
 *   VOST_COINMARKETCAP_API_KEY  optional free CoinMarketCap key (a secret, never logged or
 *                       returned): the crypto market lists try CoinMarketCap first, then CoinGecko
 *   VOST_RECORD  the markets the server records at all times (history filled
 *                from the exchange, then every closed candle written to the
 *                candle store): entries separated by commas or spaces, each
 *                provider:SYMBOL or provider:SYMBOL:tf/tf. Default: BTC and ETH
 *                on Binance, Coinbase and Hyperliquid, every timeframe. `off`
 *                records nothing. Keeps one exchange connection open per series.
 *   VOST_RECORD_BARS  bars kept per recorded series (default 20000; minimum 100)
 *   VOST_OPTIONS_RECORD  `off` stops the server from recording the BTC and ETH gamma exposure by strike every
 *                        5 minutes into options-history.sqlite (on by default; it calls Deribit)
 *   VOST_OPTIONS_RECORD_DAYS  days of that history kept (default 30; at least 1)
 *   VOST_JOB_WORKERS  worker threads that run server jobs on the prebuilt engine bundle
 *                     (server/dist/engine.mjs, made by npm run build): a positive integer
 *                     (default: the CPU count minus one, at least 1)
 *   VOST_TEST_UPSTREAM  test only: http://127.0.0.1:<port> of a fake market-data
 *                       service that every outbound call is rewritten to (see
 *                       docs/e2e-visual-verification.md). Refused when
 *                       NODE_ENV=production or when it is not a loopback URL.
 */
import http from 'node:http';
import { createReadStream, existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { createAlerts, isAlertsPath } from './alerts/index.ts';
import { applyPendingRestore } from './backup/applyPending.ts';
import { handleBackup, isBackupPath, UPLOAD_REQUEST_TIMEOUT_MS, type BackupDeps } from './backup/route.ts';
import { readLlmConfig } from './assistant/llm.ts';
import { createAssistant, handleAssistant, isAssistantPath } from './assistant/route.ts';
import { createTelegram, readTelegramConfig } from './alerts/telegram.ts';
import { createApiDeps, handleApi, providerHistory } from './api.ts';
import { createLibraries } from './pine/libraries.ts';
import { handlePineLibraries, isPineLibrariesPath } from './pine/route.ts';
import { createIndicators } from './pine/indicators.ts';
import { handlePineIndicators, isPineIndicatorsPath } from './pine/indicatorsRoute.ts';
import { createImageStore } from './images/store.ts';
import { handleImages, isImagesPath } from './images/route.ts';
import { createPool, ENGINE_BUNDLE } from './jobs/pool.ts';
import { createJobs } from './jobs/jobs.ts';
import { handleJobs, isJobsPath } from './jobs/route.ts';
import { handleSettings, isSettingsPath } from './settings/route.ts';
import { createSettingsChanges } from './settings/changes.ts';
import { createDocStore } from './settings/store.ts';
import { handleStrategyMaker, isStrategyMakerPath } from './strategyMaker/route.ts';
import { createRelay } from './live/relay.ts';
import { handleLive } from './live/route.ts';
import { createOrderFlowRelay } from './live/orderFlowRelay.ts';
import { handleOrderFlow } from './live/orderFlowRoute.ts';
import { createTradeHistory } from './live/tradeHistory.ts';
import { handleTrades } from './live/tradeHistoryRoute.ts';
import { describeRecord, readRecordConfig, recordedFilter } from './candles/recordConfig.ts';
import { createRecorder } from './candles/recorder.ts';
import { adapters } from './providers/index.ts';
import { openCandleStore } from './candles/store.ts';
import { openOptionsHistoryStore } from './options/historyStore.ts';
import { createOptionsRecorder } from './options/recorder.ts';
import { describeOptionsRecord, readOptionsRecordConfig } from './options/recordConfig.ts';
import { sendJson } from './respond.ts';
import { handleStatus } from './status/route.ts';
import { createStatusService } from './status/scheduler.ts';
import { createTrading, isTradingPath } from './trading/index.ts';
import { handleMcp, isMcpPath, readMcpToken } from './mcp/route.ts';
import { readTestUpstream, setTestUpstream } from './testUpstream.ts';
import { themeDocsHtml } from './docsTheme.ts';
import { MIME, TEXT_TYPES } from './staticTypes.ts';

try {
  setTestUpstream(readTestUpstream(process.env));
} catch (err) {
  console.error(`Vost: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}

const ROOT = path.resolve(import.meta.dirname, '..');
const DIST = path.join(ROOT, 'client', 'dist');
const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? '0.0.0.0';

let version = '0.0.0';
try {
  version = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8')).version ?? '0.0.0';
} catch {
  /* ignore */
}

/* --------------------------------- static -------------------------------- */

async function handleStatic(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> {
  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    pathname = url.pathname;
  }
  if (pathname === '/') pathname = '/index.html';

  let filePath = path.normalize(path.join(DIST, pathname));
  if (!filePath.startsWith(DIST)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  try {
    const st = await stat(filePath);
    if (st.isDirectory()) filePath = path.join(filePath, 'index.html');
  } catch {
    // Missing asset file (e.g. stale /assets/*.js) -> proper 404.
    const ext = path.extname(pathname).toLowerCase();
    if (ext && ext !== '.html' && ext !== '.htm') {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    // SPA fallback for client-side routes; if dist is missing show setup help.
    const indexPath = path.join(DIST, 'index.html');
    try {
      await stat(indexPath);
      filePath = indexPath;
    } catch {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(
        `<!doctype html><html><body style="background:#09090b;color:#e8e8ed;font-family:system-ui;padding:40px;max-width:640px;margin:auto">
        <h1>Vost is running — but the client is not built yet</h1>
        <p>The market-data API is live at <code>/api/providers</code>. To build the web app:</p>
        <pre style="background:#111114;padding:14px;border-radius:8px">npm install
npm run build
npm start</pre>
        <p>…or, for development with hot reload: <code>npm run dev</code></p>
        </body></html>`,
      );
      return;
    }
  }

  const ext = path.extname(filePath).toLowerCase();
  const type = MIME[ext] ?? 'application/octet-stream';
  const isHashed = filePath.includes(`${path.sep}assets${path.sep}`);
  const cacheControl = isHashed ? 'public, max-age=31536000, immutable' : 'no-cache';
  const baseHeaders = {
    'content-type': type,
    'cache-control': cacheControl,
    'access-control-allow-origin': '*',
  };

  const wantsGzip = TEXT_TYPES.has(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');

  // The manual's pages take the app's theme from the stored settings, so they are read and rewritten here.
  if (ext === '.html' && filePath.startsWith(path.join(DIST, 'docs') + path.sep)) {
    try {
      const html = themeDocsHtml(await readFile(filePath, 'utf8'), await settings.get('prefs.v1'));
      const body = wantsGzip ? zlib.gzipSync(html) : Buffer.from(html);
      res.writeHead(200, { ...baseHeaders, ...(wantsGzip ? { 'content-encoding': 'gzip' } : {}), 'content-length': body.length });
      res.end(body);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('Not found');
    }
    return;
  }

  if (wantsGzip) {
    try {
      const buf = await readFile(filePath);
      const gz = zlib.gzipSync(buf);
      res.writeHead(200, { ...baseHeaders, 'content-encoding': 'gzip', 'content-length': gz.length });
      res.end(gz);
      return;
    } catch {
      /* fall through to streaming */
    }
  }

  try {
    const st = await stat(filePath);
    res.writeHead(200, { ...baseHeaders, 'content-length': st.size });
    createReadStream(filePath).pipe(res);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('Not found');
  }
}

/* --------------------------------- server -------------------------------- */

const relay = createRelay({ history: (p, req) => providerHistory(apiDeps, p, req) });
const intervalEnv = Number(process.env.VOST_STATUS_INTERVAL ?? 60);
const status = createStatusService({
  version,
  intervalSeconds: Number.isFinite(intervalEnv) && intervalEnv > 0 ? intervalEnv : 0,
  relayStats: () => relay.stats(),
  candleStats: () => candles.stats(),
  recorderStats: () => recorder.stats(),
});
const DATA_DIR = path.resolve(process.env.VOST_DATA_DIR || path.join(ROOT, 'data'));
// Before any store opens: a waiting restore replaces the files they read.
try {
  await applyPendingRestore(DATA_DIR, (line) => console.log(line));
} catch (err) {
  console.error(`Vost: the waiting restore could not be finished (${err instanceof Error ? err.message : String(err)}). Fix the cause and start again; no data was deleted.`);
  process.exit(1);
}
const candles = await openCandleStore({ dir: DATA_DIR });
const recordConfig = readRecordConfig(process.env, (line) => console.warn(line));
const optionsHistory = await openOptionsHistoryStore({ dir: DATA_DIR });
const optionsRecordConfig = readOptionsRecordConfig(process.env, (line) => console.warn(line));
const apiDeps = createApiDeps({ candles, optionsHistory, coinMarketCapKey: process.env.VOST_COINMARKETCAP_API_KEY?.trim() || undefined, isRecorded: recordedFilter(recordConfig), onOutcome: (provider, feed, result) => status.registry.record(provider, feed, result, 'traffic') });

const orderFlow = createOrderFlowRelay({ fetch: apiDeps.fetch });
const tradeHistory = createTradeHistory({ fetch: apiDeps.fetch });

const recorder = createRecorder({
  config: recordConfig,
  store: candles,
  relay,
  adapters,
  ctx: () => ({ fetch: apiDeps.fetch, symbols: apiDeps.symbols }),
});
const optionsRecorder = createOptionsRecorder({ config: optionsRecordConfig, store: optionsHistory, options: apiDeps.options, tradeWindow: apiDeps.tradeWindow, fetch: apiDeps.fetch });

const pollEnv = Number(process.env.VOST_ALERT_POLL ?? 60);
const telegramConfig = readTelegramConfig(process.env, (line) => console.warn(line));
const telegram = createTelegram({ config: telegramConfig, fetch: apiDeps.fetch, log: (line) => console.log(line) });
console.log(telegramConfig ? `[alerts] telegram on (chat ${telegramConfig.chatId})` : '[alerts] telegram off');
const alerts = await createAlerts({
  dataDir: DATA_DIR,
  telegram,
  pollSeconds: Number.isFinite(pollEnv) ? pollEnv : 60,
  relay,
  ctx: () => ({ fetch: apiDeps.fetch, symbols: apiDeps.symbols }),
});

// The Paper account: pretend money on live prices; it sends nothing to any exchange.
const trading = await createTrading({
  dataDir: DATA_DIR,
  pollSeconds: Number.isFinite(pollEnv) ? pollEnv : 60,
  relay,
  ctx: () => ({ fetch: apiDeps.fetch, symbols: apiDeps.symbols }),
});

const pineLibraries = createLibraries({ dir: DATA_DIR, fetch: apiDeps.fetch, log: (line) => console.log(line) });
await pineLibraries.load();
const pineIndicators = createIndicators({ dir: DATA_DIR, fetch: apiDeps.fetch, log: (line) => console.log(line) });
await pineIndicators.load();

const pool = createPool({
  answer: async (ask) => {
    if (ask.kind === 'history') return providerHistory(apiDeps, String(ask.provider), ask.req as Parameters<typeof providerHistory>[2]);
    if (ask.kind === 'library') {
      const found = await pineLibraries.get(String(ask.path));
      return found.ok ? found.source : null;
    }
    throw new Error(`unknown ask ${String(ask.kind)}`);
  },
});
const jobsStore = createDocStore({ dir: path.join(DATA_DIR, 'jobs'), log: (line) => console.log(line) });
const jobs = createJobs({ store: jobsStore, pool, log: (line) => console.log(line) });
await jobs.start();
const jobsDeps = { jobs, store: jobsStore, log: (line: string) => console.log(line) };

const settings = createDocStore({ dir: path.join(DATA_DIR, 'settings'), log: (line) => console.log(line) });
const settingsChanges = createSettingsChanges();
const settingsDeps = { store: settings, archiveDir: DATA_DIR, log: (line: string) => console.log(line), changes: settingsChanges };
const settingsCount = Object.keys(await settings.list()).length;

const images = await createImageStore({ dir: path.join(DATA_DIR, 'images'), log: (line) => console.log(line) });
const imagesDeps = { store: images, settings, log: (line: string) => console.log(line) };
const strategyMakerDir = path.join(DATA_DIR, 'strategy-maker');
const strategyMaker = createDocStore({ dir: strategyMakerDir, log: (line) => console.log(line) });
const strategyMakerDeps = { store: strategyMaker, archiveDir: DATA_DIR, log: (line: string) => console.log(line) };
const strategyMakerCount = Object.keys(await strategyMaker.list()).filter((name) => name.startsWith('set-')).length;
const backupDeps: BackupDeps = { dir: DATA_DIR, version, databases: { candles, optionsHistory }, log: (line: string) => console.log(line) };
const mcpToken = readMcpToken(process.env, (line) => console.warn(line));
const mcpDeps = { version, token: mcpToken, tools: { api: apiDeps, alerts: alerts.service, settings, settingsChanges, status, jobs, trading: trading.service }, log: (line: string) => console.log(line) };
const llmConfig = readLlmConfig(process.env, (line) => console.warn(line));
// The plain fetch: the market-data test hook does not apply to the model server.
const assistantDeps = createAssistant({ config: llmConfig, tools: mcpDeps.tools, fetch: globalThis.fetch, log: (line) => console.log(line) });

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

  // Alerts are same-origin only: no CORS grant, not even on the preflight.
  if (isAlertsPath(url.pathname)) return void alerts.handle(req, res, url);

  // The Paper account is same-origin only as well.
  if (isTradingPath(url.pathname)) return void trading.handle(req, res, url);

  // Settings are same-origin only too: no CORS grant on any reply.
  if (isSettingsPath(url.pathname)) return void handleSettings(req, res, url, settingsDeps);

  // Backup and restore are same-origin only too.
  if (isBackupPath(url.pathname)) return void handleBackup(req, res, url, backupDeps);

  // Pictures are same-origin only as well.
  if (isImagesPath(url.pathname)) return void handleImages(req, res, url, imagesDeps);

  // Server jobs are same-origin only as well.
  if (isJobsPath(url.pathname)) return void handleJobs(req, res, url, jobsDeps);

  // The strategy maker's data is same-origin only too.
  if (isStrategyMakerPath(url.pathname)) return void handleStrategyMaker(req, res, url, strategyMakerDeps);

  // MCP is same-origin only too (and open to any client that sends no Origin).
  if (isMcpPath(url.pathname)) return void handleMcp(req, res, url, mcpDeps);

  // The assistant is same-origin only too.
  if (isAssistantPath(url.pathname)) return void handleAssistant(req, res, url, assistantDeps);

  // Pine libraries: reads get the usual CORS grant, writes are same-origin only.
  if (isPineLibrariesPath(url.pathname)) return void handlePineLibraries(req, res, url, pineLibraries, (line) => console.log(line));

  // TradingView indicators kept on the server: same rules.
  if (isPineIndicatorsPath(url.pathname)) return void handlePineIndicators(req, res, url, pineIndicators, (line) => console.log(line));

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, HEAD, OPTIONS',
      'access-control-allow-headers': '*',
    });
    res.end();
    return;
  }

  if (url.pathname === '/api/health') {
    return sendJson(res, 200, {
      ok: true,
      name: 'vost',
      version,
      uptimeSeconds: Math.round(process.uptime()),
      node: process.version,
      clientsBuilt: await stat(path.join(DIST, 'index.html')).then(() => true).catch(() => false),
    });
  }

  if (url.pathname === '/api/live') {
    return handleLive(req, res, url, relay);
  }

  if (url.pathname === '/api/orderflow') {
    return handleOrderFlow(req, res, url, orderFlow);
  }

  if (url.pathname === '/api/trades') {
    return void handleTrades(req, res, url, tradeHistory);
  }

  if (url.pathname === '/api/status') {
    return void handleStatus(req, res, url, status);
  }

  if (url.pathname.startsWith('/api/')) {
    return void handleApi(req, res, url, apiDeps);
  }

  return void handleStatic(req, res, url);
});

server.requestTimeout = UPLOAD_REQUEST_TIMEOUT_MS; // the restore upload

server.listen(PORT, HOST, () => {
  console.log('');
  console.log(`  ▲ Vost v${version} — self-hosted charts & backtesting`);
  console.log(`  → http://localhost:${PORT}`);
  console.log(`  → market data: /api/providers, /api/history, /api/symbols, /api/search, /api/market-info, /api/status`);
  console.log(`  → live candles: /api/live`);
  console.log(`  → order flow (trades and order book): /api/orderflow`);
  console.log(`  → trade history: /api/trades`);
  console.log(`  → MCP (AI apps): /api/mcp (actions ${mcpToken ? 'on' : 'off'})`);
  console.log(`  → assistant: /api/assistant (model ${llmConfig ? new URL(llmConfig.url).host : 'off'})`);
  console.log(`  → price alerts: /api/alerts (stored in ${DATA_DIR}; Telegram ${telegram.configured ? 'on' : 'off'})`);
  console.log(`  → paper trading: /api/trading (stored in ${DATA_DIR})`);
  console.log(`  → pine libraries: /api/pine/libraries (${pineLibraries.count} stored in ${DATA_DIR})`);
  console.log(`  → pine indicators: /api/pine/indicators (${pineIndicators.count} stored in ${DATA_DIR})`);
  console.log(`  → settings: /api/settings (${settingsCount} stored in ${path.join(DATA_DIR, 'settings')})`);
  console.log(`  → backup: /api/backup`);
  console.log(`  → pictures: /api/images (${images.stats().count} stored in ${path.join(DATA_DIR, 'images')})`);
  console.log(`  → strategy maker: /api/strategy-maker (${strategyMakerCount} sets stored in ${strategyMakerDir})`);
  console.log(`  → server jobs: /api/jobs (${pool.size} workers; engine bundle ${existsSync(ENGINE_BUNDLE) ? 'present' : 'missing'}; stored in ${path.join(DATA_DIR, 'jobs')})`);
  console.log(`  → candle store: ${`${candles.on ? 'on' : 'off'} (${candles.file})`}`);
  console.log(`  → ${describeRecord(recordConfig, candles.on)}`);
  console.log(`  → ${describeOptionsRecord(optionsRecordConfig, optionsHistory)}`);
  console.log('');
  status.scheduler.start();
  recorder.start();
  optionsRecorder.start();
});

const shutdown = (): void => {
  status.scheduler.stop();
  const saved = Promise.all([alerts.stop(), trading.stop()]); // drop their feeds, end their streams, write held prices
  jobs.close(); // no job is written failed: the next start marks the unfinished ones interrupted
  pool.close();
  recorder.stop(); // unsubscribes its feeds and aborts its fill, before the relay and the store go
  optionsRecorder.stop(); // a load still in flight writes nothing
  relay.closeAll(); // ends the streams, so server.close does not wait on them
  orderFlow.closeAll();
  settingsChanges.close();
  candles.close();
  optionsHistory.close();
  server.close(() => void saved.finally(() => process.exit(0)));
  setTimeout(() => process.exit(0), 2000).unref();
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
