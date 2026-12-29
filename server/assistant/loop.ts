/**
 * One assistant turn: the model talks, its read-only tool calls run at once, and the first action call stops the
 * turn until the page confirms or declines it. What a stopped turn needs to go on is held here, in memory, under
 * a one-time id.
 */
import { randomUUID } from 'node:crypto';
import { oneLine } from '../mcp/actions.ts';
import { isRecord } from '../mcp/args.ts';
import { runTool, TOOLS, type Args, type ToolDeps } from '../mcp/tools.ts';
import { LlmError, type ChatMessage, type LlmClient, type ToolCall, type ToolSpec } from './llm.ts';

export const MAX_TOOL_ROUNDS = 8;
export const CONFIRM_TTL_MS = 5 * 60_000;
export const MAX_PENDING = 50;
export const DECLINED = 'The user declined this action';
const SUMMARY_CHARS = 200;
const CONTEXT_CHARS = 60;
const MAX_INDICATORS = 20;

export interface TurnState {
  model: string;
  messages: ChatMessage[];
  /** Calls of the last model reply that have no result yet; in a stopped turn the first one awaits the user. */
  calls: ToolCall[];
  /** Tool rounds of the request that last ran the turn. */
  rounds: number;
}

export type AssistantEvent =
  | { event: 'text'; data: { delta: string } }
  | { event: 'tool'; data: { name: string; args: Args; ok: boolean; summary: string } }
  | { event: 'confirm'; data: { id: string; tool: string; args: Args; destructive: boolean } }
  | { event: 'done'; data: { reason: 'stop' | 'confirm' } }
  | { event: 'error'; data: { message: string } };

export type Emit = (e: AssistantEvent) => void;

export function logOutcome(log: (line: string) => void, tool: string, outcome: 'approved' | 'declined' | 'expired' | 'capped', state: TurnState): void {
  log(`[assistant] ${oneLine(tool)} ${outcome} (model=${oneLine(state.model, 80)} rounds=${state.rounds})`);
}

/* ------------------------------ confirm store ----------------------------- */

export interface ConfirmStore {
  put(state: TurnState): string;
  /** The stopped turn, removed: an id works once. Undefined when unknown, used or expired. */
  take(id: string): TurnState | undefined;
}

export function createConfirmStore(log: (line: string) => void, clock: () => number = Date.now): ConfirmStore {
  const held = new Map<string, { state: TurnState; expires: number; timer: NodeJS.Timeout }>();

  const remove = (id: string): TurnState | undefined => {
    const entry = held.get(id);
    if (!entry) return undefined;
    clearTimeout(entry.timer);
    held.delete(id);
    return entry.state;
  };
  const expire = (id: string): void => {
    const state = remove(id);
    if (state) logOutcome(log, state.calls[0].name, 'expired', state);
  };

  return {
    put(state) {
      // A Map keeps insertion order: the first key is the oldest.
      while (held.size >= MAX_PENDING) expire(held.keys().next().value!);
      const id = randomUUID();
      held.set(id, { state, expires: clock() + CONFIRM_TTL_MS, timer: setTimeout(() => expire(id), CONFIRM_TTL_MS).unref() });
      return id;
    },
    take(id) {
      const entry = held.get(id);
      if (entry && clock() >= entry.expires) expire(id);
      return remove(id);
    },
  };
}

/* ------------------------------ the messages ------------------------------ */

const ABOUT = [
  'You are the assistant inside Vost, a self-hosted app for charting markets and backtesting trading strategies.',
  'Your tools read Vost’s market data (providers, symbols, price history, market lists), price alerts, watchlists, status, server jobs and the Paper account, and list the built-in strategies.',
  'Some tools act: they run a backtest on the server create, edit and delete price alerts, create watchlists and add or remove their symbols, or place, change and cancel orders and close positions on the Paper account (paper money only). Every action waits until the user confirms it on the page, so call the tool when the user wants it done and do not ask for permission in text first. When the user declines, do not call it again unless asked.',
  'Use the tools for facts about prices, alerts and jobs instead of guessing.',
  'When you write Pine Script, write Pine Script v6 in a fenced code block marked pine.',
].join('\n');

const shortText = (v: unknown): string => (typeof v === 'string' ? oneLine(v, CONTEXT_CHARS) : '');
const unixTime = (v: unknown): number | undefined => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : undefined);

/** The system prompt, with what the page shows. Each field of `context` is checked and cut; the rest is ignored. */
export function systemPrompt(context?: Record<string, unknown>): string {
  const lines: string[] = [];
  for (const [field, label] of [['provider', 'Data provider'], ['symbol', 'Symbol'], ['timeframe', 'Timeframe']]) {
    const value = shortText(context?.[field]);
    if (value) lines.push(`${label}: ${value}`);
  }
  const range = isRecord(context?.range) ? context.range : {};
  const from = unixTime(range.from);
  const to = unixTime(range.to);
  if (from !== undefined && to !== undefined) lines.push(`Visible range (unix seconds, UTC): ${from} to ${to}`);
  const indicators = Array.isArray(context?.indicators) ? context.indicators.slice(0, MAX_INDICATORS).map(shortText).filter(Boolean) : [];
  if (indicators.length) lines.push(`Indicators on the chart: ${indicators.join(', ')}`);
  return lines.length ? `${ABOUT}\n\nThe user’s chart now:\n${lines.join('\n')}` : ABOUT;
}

export const toolSpecs = (): ToolSpec[] => TOOLS.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } }));

/** The arguments of a call, or null when they are not a JSON object. */
function parseArgs(raw: string): Args | null {
  if (raw.trim() === '') return {};
  try {
    const value: unknown = JSON.parse(raw);
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

/* ---------------------------------- turn ---------------------------------- */

export interface TurnDeps {
  client: LlmClient;
  tools: ToolDeps;
  confirms: ConfirmStore;
  log: (line: string) => void;
}

const summary = (text: string): string => (text.length > SUMMARY_CHARS ? `${text.slice(0, SUMMARY_CHARS - 1)}…` : text);

/** Gives the model the result of the first open call and tells the page. */
function answer(state: TurnState, emit: Emit, args: Args, ok: boolean, text: string): void {
  const call = state.calls.shift()!;
  state.messages.push({ role: 'tool', tool_call_id: call.id, content: text });
  emit({ event: 'tool', data: { name: call.name, args, ok, summary: summary(text) } });
}

async function run(state: TurnState, emit: Emit, deps: TurnDeps, signal: AbortSignal): Promise<void> {
  const call = state.calls[0];
  const tool = TOOLS.find((t) => t.name === call.name);
  const args = parseArgs(call.arguments);
  if (!tool) return answer(state, emit, args ?? {}, false, `Unknown tool: ${call.name}`);
  if (!args) return answer(state, emit, {}, false, 'The arguments are not a JSON object');
  const out = await runTool(tool, deps.tools, args, deps.log, signal);
  answer(state, emit, args, !out.isError, out.text);
}

async function steps(state: TurnState, emit: Emit, deps: TurnDeps, signal: AbortSignal, approve: boolean | undefined): Promise<void> {
  if (approve !== undefined) {
    logOutcome(deps.log, state.calls[0].name, approve ? 'approved' : 'declined', state);
    if (approve) await run(state, emit, deps, signal);
    else answer(state, emit, parseArgs(state.calls[0].arguments) ?? {}, false, DECLINED);
  }
  state.rounds = 0;
  for (;;) {
    while (state.calls.length) {
      signal.throwIfAborted();
      const call = state.calls[0];
      const tool = TOOLS.find((t) => t.name === call.name);
      const args = parseArgs(call.arguments);
      if (tool && !tool.readOnly && args) {
        const id = deps.confirms.put(state);
        emit({ event: 'confirm', data: { id, tool: tool.name, args, destructive: tool.destructive === true } });
        return emit({ event: 'done', data: { reason: 'confirm' } });
      }
      await run(state, emit, deps, signal);
    }

    signal.throwIfAborted();
    const reply = await deps.client.streamChat({ model: state.model, messages: state.messages, tools: toolSpecs() }, (delta) => emit({ event: 'text', data: { delta } }), signal);
    if (!reply.toolCalls.length) return emit({ event: 'done', data: { reason: 'stop' } });
    if (state.rounds >= MAX_TOOL_ROUNDS) {
      logOutcome(deps.log, reply.toolCalls[0].name, 'capped', state);
      return emit({ event: 'error', data: { message: `Stopped after ${MAX_TOOL_ROUNDS} tool rounds. Ask again to continue.` } });
    }
    state.rounds++;
    state.messages.push({
      role: 'assistant',
      content: reply.content,
      // A model server may refuse a history whose arguments it cannot parse.
      tool_calls: reply.toolCalls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: parseArgs(c.arguments) && c.arguments ? c.arguments : '{}' } })),
    });
    state.calls = reply.toolCalls;
  }
}

/**
 * Runs the turn until the model is done, an action awaits the user, or it fails; the last event is `done` or
 * `error`. `approve` answers the action a stopped turn waits on. Nothing is emitted once `signal` is aborted.
 */
export async function runTurn(state: TurnState, emit: Emit, deps: TurnDeps, signal: AbortSignal, approve?: boolean): Promise<void> {
  try {
    await steps(state, emit, deps, signal, approve);
  } catch (err) {
    if (signal.aborted) return;
    if (err instanceof LlmError) deps.log(`[assistant] ${err.message}`);
    else deps.log(`[assistant] ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
    emit({ event: 'error', data: { message: err instanceof LlmError ? err.message : 'Internal server error' } });
  }
}
