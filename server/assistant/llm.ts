/**
 * The model behind the assistant: any OpenAI-compatible server (Ollama, LM Studio, llama.cpp, ...), reached over
 * `/models` and streaming `/chat/completions`. Every `LlmError` message is safe to show and log: it never holds
 * the API key, not even when the model server echoes it.
 */
import type { FetchFn } from '../providers/upstream.ts';
import { oneLine } from '../mcp/actions.ts';
import { isRecord } from '../mcp/args.ts';

/** A turn ends when the model server sends nothing for this long. */
export const IDLE_TIMEOUT_MS = 120_000;
/** The model listing is small, and the page waits for it. */
export const LIST_TIMEOUT_MS = 10_000;
const REASON_CHARS = 200;

export interface LlmConfig {
  /** Base URL including `/v1`, without a trailing slash. */
  url: string;
  model?: string;
  apiKey?: string;
}

/** `VOST_LLM_URL`, `VOST_LLM_MODEL` and `VOST_LLM_API_KEY`; undefined (the assistant is off) without a usable URL. */
export function readLlmConfig(env: Record<string, string | undefined>, warn: (line: string) => void): LlmConfig | undefined {
  const raw = env.VOST_LLM_URL?.trim();
  if (!raw) return undefined;
  let url: URL | undefined;
  try {
    url = new URL(raw);
  } catch {
    /* refused below */
  }
  // The value is not echoed: it may hold a password.
  if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password || url.search || url.hash) {
    warn('[assistant] VOST_LLM_URL is not a plain http(s) URL (no user, password, query or fragment): the assistant stays off');
    return undefined;
  }
  return {
    url: `${url.origin}${url.pathname.replace(/\/+$/, '')}`,
    model: env.VOST_LLM_MODEL?.trim() || undefined,
    apiKey: env.VOST_LLM_API_KEY?.trim() || undefined,
  };
}

export interface ToolCall {
  id: string;
  name: string;
  /** JSON text, as the model wrote it. */
  arguments: string;
}

export type ChatMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string; tool_calls?: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }> }
  | { role: 'tool'; tool_call_id: string; content: string };

export interface ToolSpec {
  type: 'function';
  function: { name: string; description: string; parameters: unknown };
}

export interface ChatReply {
  content: string;
  toolCalls: ToolCall[];
}

export interface LlmClient {
  listModels(signal?: AbortSignal): Promise<string[]>;
  /** One model reply. `onText` gets the text as it arrives. */
  streamChat(request: { model: string; messages: ChatMessage[]; tools: ToolSpec[] }, onText: (delta: string) => void, signal?: AbortSignal): Promise<ChatReply>;
}

export class LlmError extends Error {}

/** The `data:` payloads of an SSE stream, however its bytes are cut into chunks. */
export function sseParser(onData: (data: string) => void): { push(chunk: Uint8Array): void; end(): void } {
  const decoder = new TextDecoder();
  let buffer = '';
  const line = (raw: string): void => {
    const text = raw.replace(/\r$/, '');
    if (text.startsWith('data:')) onData(text.slice(5).trim());
  };
  return {
    push(chunk) {
      const lines = (buffer + decoder.decode(chunk, { stream: true })).split('\n');
      buffer = lines.pop()!;
      lines.forEach(line);
    },
    end() {
      line(buffer + decoder.decode());
      buffer = '';
    },
  };
}

/** Rebuilds a reply from the chunks of a streamed chat completion. */
function replyBuilder(onText: (delta: string) => void, clean: (text: string) => string) {
  let content = '';
  let complete = false;
  const calls: Array<ToolCall & { index: number }> = [];

  const addCall = (part: Record<string, unknown>): void => {
    const id = typeof part.id === 'string' ? part.id : '';
    const last = calls.at(-1);
    // `index` says which call a part belongs to; without it a new id starts the next call.
    const index = typeof part.index === 'number' ? part.index : last && (!id || id === last.id) ? last.index : calls.length;
    let call = calls.find((c) => c.index === index);
    if (!call) calls.push((call = { index, id: '', name: '', arguments: '' }));
    if (id) call.id = id;
    const fn = isRecord(part.function) ? part.function : {};
    if (typeof fn.name === 'string' && fn.name) call.name = fn.name;
    if (typeof fn.arguments === 'string') call.arguments += fn.arguments;
    else if (isRecord(fn.arguments)) call.arguments = JSON.stringify(fn.arguments);
  };

  return {
    data(data: string): void {
      if (data === '') return;
      if (data === '[DONE]') {
        complete = true;
        return;
      }
      let chunk: unknown;
      try {
        chunk = JSON.parse(data);
      } catch {
        throw new LlmError('The model server sent a malformed stream');
      }
      if (!isRecord(chunk)) throw new LlmError('The model server sent a malformed stream');
      if (chunk.error) throw new LlmError(`The model server reported an error: ${clean(errorText(chunk))}`);
      const choice: unknown = Array.isArray(chunk.choices) ? chunk.choices[0] : undefined;
      if (!isRecord(choice)) return;
      if (typeof choice.finish_reason === 'string') complete = true;
      const delta = isRecord(choice.delta) ? choice.delta : {};
      if (typeof delta.content === 'string' && delta.content) {
        content += delta.content;
        onText(delta.content);
      }
      if (Array.isArray(delta.tool_calls)) delta.tool_calls.filter(isRecord).forEach(addCall);
    },
    reply(): ChatReply {
      if (!complete) throw new LlmError('The model server ended the stream early');
      return { content, toolCalls: calls.map(({ index: _index, ...call }, i) => ({ ...call, id: call.id || `call_${Date.now().toString(36)}_${i}` })) };
    },
  };
}

/** What an error body says: OpenAI's `error.message`, Ollama's `error` string, else the text itself. */
function errorText(body: unknown): string {
  if (typeof body === 'string') return body;
  if (isRecord(body)) {
    if (typeof body.error === 'string') return body.error;
    if (isRecord(body.error) && typeof body.error.message === 'string') return body.error.message;
  }
  return JSON.stringify(body);
}

export function createLlmClient(config: LlmConfig, fetch: FetchFn, timeouts: { idleMs?: number; listMs?: number } = {}): LlmClient {
  const { idleMs = IDLE_TIMEOUT_MS, listMs = LIST_TIMEOUT_MS } = timeouts;
  // Redacted before it is cut, so that no part of the key survives at the edge.
  const clean = (text: string): string => oneLine(config.apiKey ? text.replaceAll(config.apiKey, '[key]') : text, REASON_CHARS);

  /** One request whose answer `read` consumes, ended when `timeoutMs` pass without a byte. */
  async function request<T>(path: string, body: unknown, timeoutMs: number, signal: AbortSignal | undefined, read: (res: Response, alive: () => void) => Promise<T>): Promise<T> {
    const idle = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const alive = (): void => {
      clearTimeout(timer);
      timer = setTimeout(() => idle.abort(), timeoutMs);
    };
    alive();
    let answered = false;
    try {
      const headers: Record<string, string> = {};
      if (config.apiKey) headers.authorization = `Bearer ${config.apiKey}`;
      if (body !== undefined) headers['content-type'] = 'application/json';
      const res = await fetch(`${config.url}${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: signal ? AbortSignal.any([signal, idle.signal]) : idle.signal,
      });
      answered = true;
      alive();
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        let parsed: unknown = text;
        try {
          parsed = JSON.parse(text);
        } catch {
          /* plain text */
        }
        const said = clean(errorText(parsed));
        throw new LlmError(`The model server answered ${res.status}${said ? `: ${said}` : ''}`);
      }
      return await read(res, alive);
    } catch (err) {
      if (signal?.aborted) throw err;
      if (idle.signal.aborted) throw new LlmError(`The model server sent nothing for ${Math.round(timeoutMs / 1000)} s`);
      if (err instanceof LlmError) throw err;
      // Only the error code: a fetch error message may quote the URL or a header.
      const cause = err instanceof Error && isRecord(err.cause) && typeof err.cause.code === 'string' ? ` (${clean(err.cause.code)})` : '';
      throw new LlmError(`${answered ? 'The connection to the model server broke' : 'Cannot reach the model server'}${cause}`);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    listModels(signal) {
      return request('/models', undefined, listMs, signal, async (res) => {
        const body: unknown = await res.json().catch(() => null);
        if (!isRecord(body) || !Array.isArray(body.data)) throw new LlmError('The model server sent no model list');
        return body.data.flatMap((m: unknown) => (isRecord(m) && typeof m.id === 'string' ? [m.id] : []));
      });
    },
    streamChat(chat, onText, signal) {
      return request('/chat/completions', { ...chat, stream: true }, idleMs, signal, async (res, alive) => {
        const builder = replyBuilder(onText, clean);
        const parser = sseParser(builder.data);
        const reader = res.body?.getReader();
        if (!reader) throw new LlmError('The model server sent no stream');
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            alive();
            parser.push(value);
          }
          parser.end();
        } finally {
          void reader.cancel().catch(() => undefined);
        }
        return builder.reply();
      });
    },
  };
}
