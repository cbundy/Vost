/**
 * The tool registry: every tool Vost offers to an AI, defined once with its name, description, input schema and
 * handler. Transport-free (no HTTP, no JSON-RPC), so the MCP server and anything else in the server can call
 * the same tools. Every tool here only reads.
 */
import { MAX_BARS, type Candle } from '../../shared/market.ts';
import type { StatusResponse } from '../../shared/status.ts';
import type { AlertsService } from '../alerts/index.ts';
import { queryApi, type ApiDeps } from '../api.ts';
import type { Jobs } from '../jobs/jobs.ts';
import { InputError, NotFoundError, UpstreamError } from '../providers/errors.ts';
import type { DocStore } from '../settings/store.ts';

/** Bars `get_history` returns when the caller names neither `bars` nor `from`. */
export const DEFAULT_BARS = 300;
/** Where the app keeps its watchlists (`WATCHLISTS_KEY` in the client). */
export const WATCHLISTS_SETTING = 'watchlists.v1';

export interface ToolDeps {
  api: ApiDeps;
  alerts: Pick<AlertsService, 'list'>;
  settings: Pick<DocStore, 'get'>;
  status: { response(): StatusResponse };
  jobs: Pick<Jobs, 'list' | 'get'>;
}

type Args = Record<string, unknown>;

export interface Tool {
  name: string;
  description: string;
  /** JSON Schema of the arguments. */
  inputSchema: { type: 'object'; properties: Record<string, unknown>; required?: string[] };
  /** Whether the tool changes nothing. */
  readOnly: boolean;
  /** The result as plain JSON data. Throws InputError, NotFoundError or UpstreamError. */
  run(deps: ToolDeps, args: Args, signal?: AbortSignal): Promise<unknown>;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A string argument, '' when absent (the REST API then says what is missing). Numbers are accepted: models often mix them up. */
function text(args: Args, name: string): string {
  const v = args[name];
  if (v === undefined || v === null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return String(v);
  throw new InputError(`${name} must be a string`);
}

const string = (description: string) => ({ type: 'string', description });
const integer = (description: string, extra: Record<string, unknown> = {}) => ({ type: 'integer', description, ...extra });
const providerArg = string('Data provider id, as list_providers returns it, such as binance or yahoo');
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

/* ------------------------------- job results ------------------------------ */

/** Per-bar series of a job result: never returned, they are candles or as long as the candles. */
const SERIES_KEYS = new Set(['candles', 'bars', 'equity', 'buyHold', 'signals']);
/** Items kept of any list (a trade list, optimizer rows: these come best first), tried in turn until the result fits. */
const LIST_CAPS = [20, 5, 1];
const MAX_RESULT_CHARS = 40_000;
const MAX_TEXT_CHARS = 500;
const MAX_NOTES = 20;

function prune(value: unknown, cap: number, path: string, notes: string[]): unknown {
  if (typeof value === 'string') return value.length > MAX_TEXT_CHARS ? `${value.slice(0, MAX_TEXT_CHARS)}… (${value.length} characters)` : value;
  if (Array.isArray(value)) {
    if (value.length > cap) notes.push(`${path}: first ${cap} of ${value.length}`);
    return value.slice(0, cap).map((v, i) => prune(v, cap, `${path}[${i}]`, notes));
  }
  if (!isRecord(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    if (SERIES_KEYS.has(key) && Array.isArray(v)) notes.push(`${path}.${key}: ${v.length} entries left out`);
    else out[key] = prune(v, cap, `${path}.${key}`, notes);
  }
  return out;
}

/** A job result small enough for a model to read: metrics stay, per-bar series go, long lists are cut. */
export function boundResult(result: unknown): { result?: unknown; shortened?: string[] } {
  for (const cap of LIST_CAPS) {
    const notes: string[] = [];
    const bounded = prune(result, cap, 'result', notes);
    if (JSON.stringify(bounded).length > MAX_RESULT_CHARS) continue;
    if (notes.length === 0) return { result: bounded };
    const more = notes.length - MAX_NOTES;
    return { result: bounded, shortened: more > 0 ? [...notes.slice(0, MAX_NOTES), `and ${more} more`] : notes };
  }
  return { shortened: ['result: too large to return; open it in Vost'] };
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
        provider: providerArg,
        symbol: string('Symbol as the provider writes it, such as BTCUSDT; search_symbols finds it'),
        timeframe: string('Bar length: a number and a unit m, h, d, w or M, such as 15m, 1h or 1d'),
        bars: integer(`How many bars (default ${DEFAULT_BARS}); ignored when from is set`, { minimum: 1, maximum: MAX_BARS }),
        from: integer('Start of a time range, unix seconds'),
        to: integer('End of the range or of the latest bars, unix seconds (default now)'),
      },
      required: ['provider', 'symbol', 'timeframe'],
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
];

export interface ToolOutcome {
  /** The result as compact JSON, or the error message. */
  text: string;
  isError: boolean;
}

/** Runs a tool; a failure is an outcome the model can read, with the message the REST API would give. */
export async function runTool(tool: Tool, deps: ToolDeps, args: Args, log: (line: string) => void, signal?: AbortSignal): Promise<ToolOutcome> {
  try {
    return { text: JSON.stringify(await tool.run(deps, args, signal)), isError: false };
  } catch (err) {
    if (err instanceof InputError || err instanceof NotFoundError) return { text: err.message, isError: true };
    if (err instanceof UpstreamError) {
      log(`[mcp] ${tool.name}: ${err.message}`);
      return { text: err.message, isError: true };
    }
    if (!signal?.aborted) log(`[mcp] ${tool.name}: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
    return { text: 'Internal server error', isError: true };
  }
}
