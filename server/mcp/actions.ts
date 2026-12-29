/**
 * The tools that start a server backtest or change the price alerts (`watchlists.ts` has the watchlist ones). Who may run them is
 * the transport's business (`protocol.ts`). Each call is logged in one line, without Pine source or note text.
 */
import {
  ALERT_CHECKS,
  ALERT_CONDITION_KINDS,
  ALERT_CONDITIONS,
  ALERT_TRIGGERS,
  MAX_CONDITIONS,
  MAX_MOVING_BARS,
  MAX_MOVING_PERCENT,
} from '../../shared/alerts.ts';
import { ALERT_PLACEHOLDERS } from '../../shared/alertMessage.ts';
import { MAX_BARS, type Candle } from '../../shared/market.ts';
import { NOT_WRITABLE, saveFailed } from '../alerts/route.ts';
import { queryApi } from '../api.ts';
import type { Jobs, JobState } from '../jobs/jobs.ts';
import { InputError, NotFoundError } from '../providers/errors.ts';
import { ActionError, integer, PREFIXED_SYMBOL, string, symbolProviderArg, text } from './args.ts';
import { boundResult } from './result.ts';
import { buildRunConfig, CONFIG_DEFAULTS, toNumber } from './strategies.ts';
import type { Args, Tool, ToolDeps } from './tools.ts';

/** Bars `run_backtest` loads when the caller names neither `bars` nor `from`. */
export const BACKTEST_BARS = 2000;
/** A `run_backtest` call answers within this time: MCP clients give up on a request after 60 s. */
export const RUN_WAIT_MS = 50_000;
/** The scope of the jobs an MCP client starts. */
export const JOB_SCOPE = 'mcp';

/* -------------------------------- the log --------------------------------- */

export type ActionOutcome = 'ok' | 'refused-off' | 'refused-token' | 'input-error' | 'failed' | 'still-running';

export interface ActionNote {
  facts: Record<string, string | number>;
  outcome?: 'still-running';
}

/** Text of a caller as part of one log line. */
export const oneLine = (value: string, max = 40): string => value.replace(/[\s\p{C}]+/gu, ' ').trim().slice(0, max);

/** The facts a call names itself. Never the source or the note. */
export function startAction(args: Args): ActionNote {
  const facts: ActionNote['facts'] = {};
  for (const name of ['provider', 'symbol', 'timeframe', 'id']) {
    const v = args[name];
    if ((typeof v === 'string' || typeof v === 'number') && v !== '') facts[name] = oneLine(String(v), name === 'id' ? 64 : 40);
  }
  return { facts };
}

export function logAction(log: (line: string) => void, tool: string, outcome: ActionOutcome, facts: ActionNote['facts']): void {
  log(`[mcp] ${tool} ${outcome} (${Object.entries(facts).map(([k, v]) => `${k}=${v}`).join(' ')})`);
}

/* ------------------------------- backtests -------------------------------- */

const pending = (state: JobState): boolean => state === 'queued' || state === 'running';

/** Resolves when the job has ended, the time is up or the client is gone. The job itself is left alone. */
async function waitForJob(jobs: Pick<Jobs, 'get' | 'subscribe'>, id: string, ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return;
  let stop: () => void = () => undefined;
  const over = new Promise<void>((resolve) => (stop = resolve));
  const off = jobs.subscribe((s) => {
    if (s.id === id && !pending(s.state)) stop();
  });
  const timer = setTimeout(stop, ms);
  signal?.addEventListener('abort', stop);
  try {
    // It may have ended before the subscription.
    const now = await jobs.get(id);
    if (now && pending(now.state)) await over;
  } finally {
    off();
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}

async function runBacktest(deps: ToolDeps, args: Args, signal?: AbortSignal, note: ActionNote = startAction(args)): Promise<unknown> {
  const started = Date.now();
  try {
    const config = buildRunConfig(args);
    note.facts.strategy = config.strategyId;
    const params: Record<string, string> = {};
    for (const name of ['provider', 'symbol', 'timeframe', 'bars', 'from', 'to']) {
      const value = text(args, name);
      if (value !== '') params[name] = value;
    }
    if (params.from === undefined) params.bars ??= String(BACKTEST_BARS);
    const candles = (await queryApi(deps.api, '/api/history', params, signal)) as Candle[];
    note.facts.bars = candles.length;
    signal?.throwIfAborted();

    const created = await deps.jobs.create({ kind: 'run', scope: JOB_SCOPE, request: { type: 'run', candles, config } });
    if (!created.ok) throw new ActionError(created.error);
    const { id } = created.summary;
    note.facts.job = id;
    // Loading the candles counts against the same time.
    await waitForJob(deps.jobs, id, Math.max(0, RUN_WAIT_MS - (Date.now() - started)), signal);

    const job = await deps.jobs.get(id);
    if (!job) throw new ActionError(`Job ${id} was removed`);
    const { result, ...summary } = job;
    if (pending(summary.state)) {
      note.outcome = 'still-running';
      return { job: summary, note: 'still running: read it with get_job' };
    }
    if (summary.state !== 'done') throw new ActionError(summary.error ?? `The job was ${summary.state}`);
    return { job: summary, ...(result === undefined ? {} : boundResult(result)) };
  } finally {
    note.facts.ms = Date.now() - started;
  }
}

/* --------------------------------- alerts --------------------------------- */

/** Runs a change of the alerts, with the messages the REST route gives when it cannot be saved. */
async function saved<T>(deps: ToolDeps, change: () => Promise<T>): Promise<T> {
  if (!deps.alerts.writable) throw new ActionError(NOT_WRITABLE);
  try {
    return await change();
  } catch (err) {
    if (err instanceof Error && err.name === 'StoreError') throw new ActionError(saveFailed(err.message));
    throw err;
  }
}

/** The alert fields the call gives; the service validates them. */
function alertBody(args: Args, names: string[]): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const name of names) {
    if (args[name] === undefined) continue;
    body[name] = name === 'level' || name === 'expiresAt' ? (toNumber(args[name]) ?? args[name]) : args[name];
  }
  return body;
}

function alertId(args: Args): string {
  const id = text(args, 'id');
  if (!id) throw new InputError('Missing id');
  return id;
}

/* -------------------------------- registry -------------------------------- */

const number = (description: string) => ({ type: 'number', description });
const condition = { type: 'string', enum: [...ALERT_CONDITIONS], description: 'Which way the price must cross the level; with level, the short form of conditions' };
const level = number('Price level, above 0');
const noteArg = string(
  `Text sent with the alert. ${ALERT_PLACEHOLDERS.map((p) => p.token).join(', ')} are filled in when it fires; a note that is a JSON object or list is posted to the webhook as it is`,
);
const alertFields = {
  condition,
  level,
  conditions: {
    type: 'array',
    minItems: 1,
    maxItems: MAX_CONDITIONS,
    description: 'Conditions that must all hold on the same candle; give this, or condition and level',
    items: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: [...ALERT_CONDITION_KINDS] },
        level: number('For crosses-above, crosses-below, crossing, greater-than and less-than: price level, above 0'),
        upper: number('For the channel kinds: upper price, above lower'),
        lower: number('For the channel kinds: lower price, above 0'),
        percent: number(`For moving-up and moving-down: percent move, above 0 and at most ${MAX_MOVING_PERCENT}`),
        bars: integer('For moving-up and moving-down: how many closed bars it is measured over', { minimum: 1, maximum: MAX_MOVING_BARS }),
      },
      required: ['kind'],
    },
  },
  interval: string('Candle length the conditions are checked on, one of the provider timeframes, such as 1m, 1h or 1d (default the smallest)'),
  check: { type: 'string', enum: [...ALERT_CHECKS], description: 'instant (default) checks every price update, close only closed candles' },
  trigger: { type: 'string', enum: [...ALERT_TRIGGERS], description: 'How often it fires (default once)' },
  expiresAt: { type: ['integer', 'null'], description: 'When it stops, unix milliseconds; null (default) for never' },
  notify: {
    type: 'object',
    description: 'Notification settings; what is left out stays',
    properties: {
      toast: { type: 'boolean' },
      email: { type: 'boolean', description: 'Stored only: Vost sends no email yet' },
      webhook: { type: ['string', 'null'], description: 'http or https URL, without a user or password; it gets one POST with the message when the alert fires' },
      sound: string('Sound name'),
    },
  },
  status: { type: 'string', enum: ['active', 'paused'], description: 'paused stops watching it, active resumes it' },
  note: noteArg,
};
const ALERT_FIELDS = Object.keys(alertFields);
const idArg = string('Alert id, as list_alerts returns it');

export const ACTION_TOOLS: readonly Tool[] = [
  {
    name: 'run_backtest',
    description: `Backtest a built-in strategy (strategyId, see list_strategies) or a Pine Script v6 strategy (source) on a symbol's history, on the Vost server. Returns the metrics and trades, or the job id when it is still running after ${RUN_WAIT_MS / 1000} s (then read it with get_job).`,
    inputSchema: {
      type: 'object',
      properties: {
        provider: symbolProviderArg,
        symbol: string(`Symbol as the provider writes it, such as BTCUSDT (search_symbols finds it), ${PREFIXED_SYMBOL}`),
        timeframe: string('Bar length: a number and a unit m, h, d, w or M, such as 15m, 1h or 1d'),
        bars: integer(`How many of the latest bars (default ${BACKTEST_BARS}); ignored when from is set`, { minimum: 1, maximum: MAX_BARS }),
        from: integer('Start of a time range, unix seconds'),
        to: integer('End of the range or of the latest bars, unix seconds (default now)'),
        strategyId: string('Built-in strategy id; give this or source'),
        params: { type: 'object', description: 'Parameters of the built-in strategy, as list_strategies names them; the rest keep their defaults' },
        source: string('Pine Script v6 strategy() source; give this or strategyId'),
        initialCapital: number(`Starting capital (default ${CONFIG_DEFAULTS.initialCapital})`),
        positionSizePct: number(`Percent of equity per trade (default ${CONFIG_DEFAULTS.positionSizePct})`),
        feeBps: number(`Fee per side in basis points (default ${CONFIG_DEFAULTS.feeBps})`),
        slippageBps: number(`Slippage per fill in basis points (default ${CONFIG_DEFAULTS.slippageBps})`),
        allowShort: { type: 'boolean', description: 'Whether short trades are taken (default false)' },
        stopLossPct: number('Stop loss distance in percent (default none)'),
        takeProfitPct: number('Take profit distance in percent (default none)'),
      },
      required: ['symbol', 'timeframe'],
    },
    readOnly: false,
    run: runBacktest,
  },
  {
    name: 'create_alert',
    description: 'Create a price alert in Vost: give condition and level, or conditions. By default it checks every price update and fires once.',
    inputSchema: {
      type: 'object',
      properties: { provider: symbolProviderArg, symbol: string(`Symbol as the provider writes it, such as BTCUSDT, ${PREFIXED_SYMBOL}`), ...alertFields },
      required: ['symbol'],
    },
    readOnly: false,
    run: async (deps, args, _signal, note) => {
      const alert = await saved(deps, () => deps.alerts.create(alertBody(args, ['provider', 'symbol', ...ALERT_FIELDS])));
      if (note) note.facts.id = alert.id;
      return { alert };
    },
  },
  {
    name: 'edit_alert',
    description: 'Change a price alert; what is left out stays. condition and level change its first condition. Any change other than pausing arms it again.',
    inputSchema: { type: 'object', properties: { id: idArg, ...alertFields }, required: ['id'] },
    readOnly: false,
    run: async (deps, args) => {
      const id = alertId(args);
      const alert = await saved(deps, () => deps.alerts.edit(id, alertBody(args, ALERT_FIELDS)));
      if (!alert) throw new NotFoundError(`No alert ${id}`);
      return { alert };
    },
  },
  {
    name: 'delete_alert',
    description: 'Delete a price alert for good.',
    inputSchema: { type: 'object', properties: { id: idArg }, required: ['id'] },
    readOnly: false,
    destructive: true,
    run: async (deps, args) => {
      const id = alertId(args);
      if (!(await saved(deps, () => deps.alerts.remove(id)))) throw new NotFoundError(`No alert ${id}`);
      return { deleted: id };
    },
  },
];
