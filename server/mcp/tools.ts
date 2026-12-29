/**
 * The tool registry: every tool Vost offers to an AI, defined once with its name, description, input schema and
 * handler. Transport-free (no HTTP, no JSON-RPC), so the MCP server and anything else in the server can call
 * the same tools. A tool with `readOnly: false` changes something (`actions.ts`, `watchlists.ts`, `trading.ts`): the transport decides who may
 * run it.
 */
import { MAX_BARS, type Candle } from '../../shared/market.ts';
import type { StatusResponse } from '../../shared/status.ts';
import { WATCHLISTS_KEY } from '../../shared/watchlist.ts';
import type { AlertsService } from '../alerts/index.ts';
import { queryApi, type ApiDeps } from '../api.ts';
import type { Jobs } from '../jobs/jobs.ts';
import { InputError, NotFoundError, UpstreamError } from '../providers/errors.ts';
import type { SettingsChanges } from '../settings/changes.ts';
import type { DocStore } from '../settings/store.ts';
import type { TradingService } from '../trading/index.ts';
import { ACTION_TOOLS, logAction, oneLine, startAction, type ActionNote } from './actions.ts';
import { ActionError, integer, isRecord, PREFIXED_SYMBOL, providerArg, string, symbolProviderArg, text } from './args.ts';
import { boundResult } from './result.ts';
import { STRATEGY_CATALOG } from './strategies.ts';
import { resolvePrefixed } from './symbols.ts';
import { TRADING_TOOLS } from './trading.ts';
import { WATCHLIST_TOOLS } from './watchlists.ts';

export { boundResult };

/** Bars `get_history` returns when the caller names neither `bars` nor `from`. */
export const DEFAULT_BARS = 300;
/** Where the app keeps its watchlists. */
export const WATCHLISTS_SETTING = WATCHLISTS_KEY;

export interface ToolDeps {
  api: ApiDeps;
  alerts: Pick<AlertsService, 'list' | 'create' | 'edit' | 'remove' | 'writable'>;
  settings: Pick<DocStore, 'get' | 'update' | 'writable'>;
  settingsChanges: Pick<SettingsChanges, 'emit'>;
  status: { response(): StatusResponse };
  jobs: Pick<Jobs, 'list' | 'get' | 'create' | 'subscribe'>;
  trading: Pick<TradingService, 'state' | 'writable' | 'agentLimit' | 'place' | 'modify' | 'cancel' | 'flatten'>;
}

export type Args = Record<string, unknown>;

export interface Tool {
  name: string;
  description: string;
  /** JSON Schema of the arguments. */
  inputSchema: { type: 'object'; properties: Record<string, unknown>; required?: string[] };
  /** Whether the tool changes nothing. */
  readOnly: boolean;
  /** Whether the tool can destroy something. */
  destructive?: boolean;
  /** The result as plain JSON data. Throws InputError, NotFoundError, UpstreamError or ActionError. `note` is given to actions only, for their log line. */
  run(deps: ToolDeps, args: Args, signal?: AbortSignal, note?: ActionNote): Promise<unknown>;
}

const noArgs = { type: 'object' as const, properties: {} };

async function getHistory(deps: ToolDeps, args: Args, signal?: AbortSignal): Promise<unknown> {
  const params: Record<string, string> = {};
  for (const name of ['provider', 'symbol', 'timeframe', 'bars', 'from', 'to']) {
    const value = text(args, name);
    if (value !== '') params[name] = value;
  }
  if (params.from === undefined) {
    params.bars ??= String(DEFAULT_BARS);
    // More than the limit is cut to it; anything else odd is refused by the REST rule.
    if (/^\d+$/.test(params.bars) && Number(params.bars) > MAX_BARS) params.bars = String(MAX_BARS);
  }
  const candles = (await queryApi(deps.api, '/api/history', params, signal)) as Candle[];
  return {
    provider: params.provider,
    symbol: params.symbol.trim(),
    timeframe: params.timeframe,
    columns: ['time', 'open', 'high', 'low', 'close', 'volume'],
    rows: candles.map((c) => [c.time, c.open, c.high, c.low, c.close, c.volume]),
  };
}

/* -------------------------------- registry -------------------------------- */

export const TOOLS: readonly Tool[] = [
  {
    name: 'list_providers',
    description: 'List the market-data providers Vost can read, with their timeframes and popular symbols.',
    inputSchema: noArgs,
    readOnly: true,
    run: async (deps, _args, signal) => ({ providers: await queryApi(deps.api, '/api/providers', {}, signal) }),
  },
  {
    name: 'search_symbols',
    description: 'Find the symbols of one provider that match a name or ticker. An empty query gives the provider’s default list.',
    inputSchema: { type: 'object', properties: { provider: providerArg, query: string('Text to look for, such as BTC or Apple') }, required: ['provider', 'query'] },
    readOnly: true,
    run: async (deps, args, signal) => ({ symbols: await queryApi(deps.api, '/api/search', { provider: text(args, 'provider'), q: text(args, 'query') }, signal) }),
  },
  {
    name: 'get_history',
    description: `Price history (OHLCV candles, oldest first) of one symbol. Each row is [time, open, high, low, close, volume], time in unix seconds (UTC). Without from, returns the latest bars (default ${DEFAULT_BARS}, at most ${MAX_BARS}).`,
    inputSchema: {
      type: 'object',
      properties: {
        provider: symbolProviderArg,
        symbol: string(`Symbol as the provider writes it, such as BTCUSDT (search_symbols finds it), ${PREFIXED_SYMBOL}`),
        timeframe: string('Bar length: a number and a unit m, h, d, w or M, such as 15m, 1h or 1d'),
        bars: integer(`How many bars (default ${DEFAULT_BARS}); ignored when from is set`, { minimum: 1, maximum: MAX_BARS }),
        from: integer('Start of a time range, unix seconds'),
        to: integer('End of the range or of the latest bars, unix seconds (default now)'),
      },
      required: ['symbol', 'timeframe'],
    },
    readOnly: true,
    run: getHistory,
  },
  {
    name: 'get_market_lists',
    description: 'The crypto market lists (largest and most traded coins) that Vost offers in its market search.',
    inputSchema: noArgs,
    readOnly: true,
    run: (deps, _args, signal) => queryApi(deps.api, '/api/market-lists', {}, signal),
  },
  {
    name: 'list_alerts',
    description: 'The price alerts stored in Vost, active and triggered. Times are unix milliseconds.',
    inputSchema: noArgs,
    readOnly: true,
    run: async (deps) => ({ alerts: deps.alerts.list() }),
  },
  {
    name: 'list_watchlists',
    description: 'The watchlists saved in Vost: their sections, symbols, notes and tags.',
    inputSchema: noArgs,
    readOnly: true,
    run: async (deps) => {
      const stored = await deps.settings.get(WATCHLISTS_SETTING);
      return isRecord(stored) && Array.isArray(stored.lists) ? stored : { lists: [], tags: [] };
    },
  },
  {
    name: 'get_status',
    description: 'Whether Vost and each data provider are working right now, plus what Vost records.',
    inputSchema: noArgs,
    readOnly: true,
    run: async (deps) => deps.status.response(),
  },
  {
    name: 'list_jobs',
    description: 'The server jobs (backtests, optimizer, Monte Carlo, strategy maker), newest first, with their state. Times are unix milliseconds.',
    inputSchema: noArgs,
    readOnly: true,
    run: async (deps) => ({ jobs: deps.jobs.list() }),
  },
  {
    name: 'get_job',
    description: 'One server job: its state and, once done, its result (metrics; long trade lists and tables are cut, per-bar series left out).',
    inputSchema: { type: 'object', properties: { id: string('Job id, as list_jobs returns it') }, required: ['id'] },
    readOnly: true,
    run: async (deps, args) => {
      const id = text(args, 'id');
      if (!id) throw new InputError('Missing id');
      const job = await deps.jobs.get(id);
      if (!job) throw new NotFoundError(`No job ${id}`);
      const { result, ...summary } = job;
      return result === undefined ? summary : { ...summary, ...boundResult(result) };
    },
  },
  {
    name: 'list_strategies',
    description: 'The built-in strategies a server backtest can run, with their parameters. The pine entry takes a Pine Script source instead.',
    inputSchema: noArgs,
    readOnly: true,
    run: async () => ({ strategies: STRATEGY_CATALOG }),
  },
  ...ACTION_TOOLS,
  ...WATCHLIST_TOOLS,
  ...TRADING_TOOLS,
];

export interface ToolOutcome {
  /** The result as compact JSON, or the error message. */
  text: string;
  isError: boolean;
}

/** Runs a tool; a failure is an outcome the model can read, with the message the REST API would give. An action logs one line. */
export async function runTool(tool: Tool, deps: ToolDeps, args: Args, log: (line: string) => void, signal?: AbortSignal): Promise<ToolOutcome> {
  const note = tool.readOnly ? undefined : startAction(args);
  try {
    const resolved = 'symbol' in tool.inputSchema.properties ? await resolvePrefixed(deps.api, args, signal) : args;
    // The log line names the native provider and symbol.
    if (note && resolved !== args) note.facts = startAction(resolved).facts;
    const data = await tool.run(deps, resolved, signal, note);
    if (note) logAction(log, tool.name, note.outcome ?? 'ok', note.facts);
    return { text: JSON.stringify(data), isError: false };
  } catch (err) {
    const badInput = err instanceof InputError || err instanceof NotFoundError;
    const known = badInput || err instanceof UpstreamError || err instanceof ActionError;
    if (note) {
      // The one line carries the cause of a fault nobody expected.
      if (!known && !signal?.aborted) note.facts.error = oneLine(err instanceof Error ? `${err.name}: ${err.message}` : String(err), 200);
      logAction(log, tool.name, badInput ? 'input-error' : 'failed', note.facts);
    } else if (err instanceof UpstreamError) log(`[mcp] ${tool.name}: ${err.message}`);
    else if (!known && !signal?.aborted) log(`[mcp] ${tool.name}: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
    return { text: known ? (err as Error).message : 'Internal server error', isError: true };
  }
}
