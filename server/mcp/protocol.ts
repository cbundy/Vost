/**
 * MCP over JSON-RPC 2.0: one message in, at most one reply out. Stateless (no session), so any request can be
 * answered on its own. The HTTP side is `route.ts`, which says whether a request may run the action tools.
 */
import { logAction, startAction } from './actions.ts';
import { isRecord } from './args.ts';
import { runTool, TOOLS, type ToolDeps } from './tools.ts';

/** Protocol versions this server speaks, newest first. */
export const PROTOCOL_VERSIONS: readonly string[] = ['2025-06-18', '2025-03-26'];

export const PARSE_ERROR = -32700;
export const INVALID_REQUEST = -32600;
export const METHOD_NOT_FOUND = -32601;
export const INVALID_PARAMS = -32602;

type Id = string | number;

export interface RpcReply {
  jsonrpc: '2.0';
  id: Id | null;
  result?: unknown;
  error?: { code: number; message: string };
}

/** What to answer over HTTP: a reply, or nothing (202) for a notification or a response. */
export type Handled = { status: 200 | 400; reply: RpcReply } | { status: 202 };

export interface McpContext {
  /** Vost's version, sent as the server info. */
  version: string;
  tools: ToolDeps;
  log: (line: string) => void;
  signal?: AbortSignal;
  /** Whether this request may run the action tools: `off` when the server has no token, `denied` without the right one. */
  access: Access;
}

export type Access = 'off' | 'denied' | 'granted';

const REFUSALS = {
  off: { outcome: 'refused-off', text: 'MCP actions are off on this server (set VOST_MCP_TOKEN)' },
  denied: { outcome: 'refused-token', text: 'This tool needs the MCP access token (send Authorization: Bearer <token>)' },
} as const;

const ABOUT = 'Vost is a charting and backtesting app. These tools read its market data, alerts, watchlists, status, server jobs and the Paper account';
const INSTRUCTIONS: Record<'reading' | 'acting', string> = {
  reading: `${ABOUT}; they change nothing.`,
  acting: `${ABOUT}. They can also run a backtest on the server, create, edit or delete price alerts, and create watchlists and add or remove their symbols. They can also trade the Paper account (paper money only, nothing reaches an exchange): place, change and cancel paper orders and close paper positions.`,
};

const toolResult = (text: string, isError: boolean) => ({ result: { content: [{ type: 'text', text }], isError } });

const isId = (v: unknown): v is Id => typeof v === 'string' || typeof v === 'number';

const failure = (id: Id | null, code: number, message: string): RpcReply => ({ jsonrpc: '2.0', id, error: { code, message } });
const bad = (code: number, message: string, id: Id | null = null): Handled => ({ status: 400, reply: failure(id, code, message) });

class ParamsError extends Error {}

async function call(method: string, params: Record<string, unknown>, ctx: McpContext): Promise<{ result: unknown } | null> {
  switch (method) {
    case 'initialize': {
      const asked = params.protocolVersion;
      if (typeof asked !== 'string') throw new ParamsError('protocolVersion must be a string');
      return {
        result: {
          protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
          capabilities: { tools: {} },
          serverInfo: { name: 'vost', version: ctx.version },
          instructions: INSTRUCTIONS[ctx.access === 'granted' ? 'acting' : 'reading'],
        },
      };
    }
    case 'ping':
      return { result: {} };
    case 'tools/list':
      return {
        result: {
          tools: TOOLS.filter((t) => t.readOnly || ctx.access === 'granted').map((t) => ({
            name: t.name,
            description: t.description,
            inputSchema: t.inputSchema,
            annotations: { readOnlyHint: t.readOnly, destructiveHint: t.destructive === true },
          })),
        },
      };
    case 'tools/call': {
      const { name, arguments: args = {} } = params;
      if (typeof name !== 'string') throw new ParamsError('name must be a string');
      if (!isRecord(args)) throw new ParamsError('arguments must be an object');
      const tool = TOOLS.find((t) => t.name === name);
      if (!tool) throw new ParamsError(`Unknown tool: ${name}`);
      if (!tool.readOnly && ctx.access !== 'granted') {
        const refusal = REFUSALS[ctx.access];
        logAction(ctx.log, tool.name, refusal.outcome, startAction(args).facts);
        return toolResult(refusal.text, true);
      }
      const out = await runTool(tool, ctx.tools, args, ctx.log, ctx.signal);
      return toolResult(out.text, out.isError);
    }
    default:
      return null;
  }
}

/** `versionHeader` is the `MCP-Protocol-Version` header, which clients send after `initialize`. */
export async function handleMessage(raw: string, ctx: McpContext, versionHeader?: string): Promise<Handled> {
  let message: unknown;
  try {
    message = JSON.parse(raw);
  } catch {
    return bad(PARSE_ERROR, 'Parse error: the body is not valid JSON');
  }
  if (Array.isArray(message)) return bad(INVALID_REQUEST, 'Invalid request: batches are not supported, send one message per request');
  if (!isRecord(message) || message.jsonrpc !== '2.0') return bad(INVALID_REQUEST, 'Invalid request: not a JSON-RPC 2.0 message');

  const { method, id, params = {} } = message;
  if (method === undefined && isId(id) && ('result' in message || 'error' in message)) return { status: 202 };
  if (typeof method !== 'string') return bad(INVALID_REQUEST, 'Invalid request: method must be a string', isId(id) ? id : null);
  if (!('id' in message)) return { status: 202 };
  if (!isId(id)) return bad(INVALID_REQUEST, 'Invalid request: id must be a string or a number');
  if (method !== 'initialize' && versionHeader !== undefined && !PROTOCOL_VERSIONS.includes(versionHeader)) {
    return bad(INVALID_REQUEST, `Unsupported MCP-Protocol-Version ${versionHeader}; use one of ${PROTOCOL_VERSIONS.join(', ')}`, id);
  }
  if (!isRecord(params)) return { status: 200, reply: failure(id, INVALID_PARAMS, 'params must be an object') };

  try {
    const out = await call(method, params, ctx);
    if (!out) return { status: 200, reply: failure(id, METHOD_NOT_FOUND, `Method not found: ${method}`) };
    return { status: 200, reply: { jsonrpc: '2.0', id, result: out.result } };
  } catch (err) {
    if (err instanceof ParamsError) return { status: 200, reply: failure(id, INVALID_PARAMS, err.message) };
    throw err;
  }
}
