/**
 * `/api/assistant`: what the model server offers (GET), a chat turn (`POST /chat`) and the answer to an action
 * it asks for (`POST /confirm`), the last two as event streams. Same-origin only: no CORS header on any reply,
 * and a request a foreign web page made is refused.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ApiError } from '../../shared/market.ts';
import { crossSiteReason } from '../alerts/route.ts';
import { readBody } from '../body.ts';
import { HEARTBEAT_MS } from '../live/route.ts';
import { isRecord } from '../mcp/args.ts';
import type { ToolDeps } from '../mcp/tools.ts';
import type { FetchFn } from '../providers/upstream.ts';
import { createLlmClient, LlmError, type ChatMessage, type LlmClient, type LlmConfig } from './llm.ts';
import { createConfirmStore, runTurn, systemPrompt, type Emit, type TurnDeps, type TurnState } from './loop.ts';

export const MAX_BODY_BYTES = 1024 * 1024;
const MAX_MODEL_CHARS = 200;
const BASE = '/api/assistant';
const NOT_CONFIGURED = 'The assistant is off: set VOST_LLM_URL on the server to an OpenAI-compatible base URL, such as http://localhost:11434/v1';

export const isAssistantPath = (pathname: string): boolean => pathname === BASE || pathname.startsWith(`${BASE}/`);

export interface AssistantDeps {
  /** Absent: the assistant is off. */
  llm?: TurnDeps & { model?: string };
  log: (line: string) => void;
  heartbeatMs?: number;
}

export function createAssistant(options: {
  config: LlmConfig | undefined;
  tools: ToolDeps;
  /** The plain global fetch: the model server is not a market-data host. */
  fetch: FetchFn;
  log: (line: string) => void;
}): AssistantDeps {
  const { config, tools, fetch, log } = options;
  if (!config) return { log };
  return { log, llm: { client: createLlmClient(config, fetch), tools, confirms: createConfirmStore(log), log, model: config.model } };
}

function reply(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

/** The model list, or why there is none. */
async function listing(client: LlmClient, signal: AbortSignal): Promise<{ models: string[]; error?: string }> {
  try {
    return { models: await client.listModels(signal) };
  } catch (err) {
    if (!(err instanceof LlmError)) throw err;
    return { models: [], error: err.message };
  }
}

interface ChatRequest {
  model?: string;
  messages: ChatMessage[];
  context?: Record<string, unknown>;
}

/** The body of `POST /chat`, or why it is not one. */
function parseChat(body: unknown): ChatRequest | string {
  if (!isRecord(body)) return 'The body must be a JSON object';
  const { model, messages, context } = body;
  if (model !== undefined && (typeof model !== 'string' || !model || model.length > MAX_MODEL_CHARS)) return 'model must be a short non-empty string';
  if (context !== undefined && !isRecord(context)) return 'context must be an object';
  if (!Array.isArray(messages) || messages.length === 0) return 'messages must be a non-empty array';
  const out: ChatMessage[] = [];
  for (const m of messages) {
    if (!isRecord(m) || (m.role !== 'user' && m.role !== 'assistant') || typeof m.content !== 'string') return 'Each message needs role "user" or "assistant" and a string content';
    out.push({ role: m.role, content: m.content });
  }
  return { model, messages: out, context };
}

/** Answers with an event stream that `turn` writes. */
async function stream(res: ServerResponse, heartbeatMs: number, turn: (emit: Emit) => Promise<void>): Promise<void> {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no', connection: 'keep-alive' });
  res.flushHeaders();
  const open = (): boolean => !res.writableEnded && !res.destroyed;
  // A model may think for long before its first word.
  const heartbeat = setInterval(() => {
    if (open()) res.write(': ping\n\n');
  }, heartbeatMs);
  try {
    await turn(({ event, data }) => {
      if (open()) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    });
  } finally {
    clearInterval(heartbeat);
    res.end();
  }
}

export async function handleAssistant(req: IncomingMessage, res: ServerResponse, url: URL, deps: AssistantDeps): Promise<void> {
  const method = req.method ?? 'GET';
  const { llm, log, heartbeatMs = HEARTBEAT_MS } = deps;
  const refuse = (status: number, reason: string): void => {
    req.resume();
    if (status === 403 || status === 413) log(`[assistant] ${status} ${method} ${url.pathname}: ${reason}`);
    reply(res, status, { error: reason } satisfies ApiError);
  };

  // Stops the model request and any running tool when the client goes away.
  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableFinished) controller.abort();
  });
  const { signal } = controller;

  try {
    const why = crossSiteReason(req);
    if (why) return refuse(403, `The assistant is not open to other websites (${why})`);
    if (method === 'POST' && !llm) return refuse(503, NOT_CONFIGURED);
    const route = url.pathname.slice(BASE.length);
    if (route !== '' && route !== '/chat' && route !== '/confirm') return refuse(404, 'Unknown assistant endpoint');
    const allowed = route === '' ? 'GET' : 'POST';
    if (method !== allowed) {
      res.setHeader('allow', allowed);
      return refuse(405, `Use ${allowed}`);
    }

    if (route === '') {
      if (!llm) return reply(res, 200, { configured: false, models: [], defaultModel: null });
      const { models, error } = await listing(llm.client, signal);
      if (signal.aborted) return;
      return reply(res, 200, { configured: true, models, defaultModel: llm.model ?? models[0] ?? null, ...(error ? { error } : {}) });
    }

    // Every POST without a model server was refused above.
    const on = llm!;
    if (!/^application\/json\s*(;|$)/i.test(req.headers['content-type'] ?? '')) return refuse(415, 'Send content-type: application/json');
    const raw = await readBody(req, MAX_BODY_BYTES);
    if (raw === 'too-large') return refuse(413, `Body must be at most ${MAX_BODY_BYTES} bytes`);
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return refuse(400, 'The body is not valid JSON');
    }

    if (route === '/confirm') {
      if (!isRecord(body) || typeof body.id !== 'string' || typeof body.approve !== 'boolean') return refuse(400, 'Send { id: string, approve: boolean }');
      const { id, approve } = body;
      const state = on.confirms.take(id);
      if (!state) return refuse(404, 'This action is not waiting any more: it was already answered, or it expired');
      return await stream(res, heartbeatMs, (emit) => runTurn(state, emit, on, signal, approve));
    }

    const chat = parseChat(body);
    if (typeof chat === 'string') return refuse(400, chat);
    return await stream(res, heartbeatMs, async (emit) => {
      let model = chat.model ?? on.model;
      if (!model) {
        const { models, error } = await listing(on.client, signal);
        model = models[0];
        if (!model) return emit({ event: 'error', data: { message: error ?? 'The model server lists no model' } });
      }
      const state: TurnState = { model, messages: [{ role: 'system', content: systemPrompt(chat.context) }, ...chat.messages], calls: [], rounds: 0 };
      await runTurn(state, emit, on, signal);
    });
  } catch (err) {
    if (signal.aborted) return;
    log(`[assistant] ${method} ${url.pathname}: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
    if (!res.headersSent) return reply(res, 500, { error: 'Internal server error' } satisfies ApiError);
    res.end();
  }
}
