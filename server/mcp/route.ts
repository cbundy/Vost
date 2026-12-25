/**
 * `/api/mcp`: the MCP Streamable HTTP endpoint. POST only, plain JSON replies, no sessions and no streams.
 * Same-origin only: no CORS header on any reply, and a request a foreign web page made is refused. A client
 * that is not a browser sends no `Origin` and is accepted, as with the rest of the API. The action tools need
 * `Authorization: Bearer <VOST_MCP_TOKEN>` on top.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ApiError } from '../../shared/market.ts';
import { crossSiteReason } from '../alerts/route.ts';
import { readBody } from '../body.ts';
import { handleMessage, type Access, type McpContext } from './protocol.ts';

export const MAX_BODY_BYTES = 1024 * 1024;
export const MIN_TOKEN_LENGTH = 16;
const BASE = '/api/mcp';

export const isMcpPath = (pathname: string): boolean => pathname === BASE || pathname.startsWith(`${BASE}/`);

export type McpRouteDeps = Omit<McpContext, 'signal' | 'access'> & {
  /** `VOST_MCP_TOKEN`, a secret; absent: nobody may run the action tools. */
  token?: string;
};

/** `VOST_MCP_TOKEN` as the server uses it: trimmed, and ignored with a warning when too short to be a secret. */
export function readMcpToken(env: Record<string, string | undefined>, warn: (line: string) => void): string | undefined {
  const token = env.VOST_MCP_TOKEN?.trim();
  if (!token) return undefined;
  if (token.length >= MIN_TOKEN_LENGTH) return token;
  warn(`[mcp] VOST_MCP_TOKEN is shorter than ${MIN_TOKEN_LENGTH} characters: MCP actions stay off`);
  return undefined;
}

const digest = (value: string): Buffer => createHash('sha256').update(value).digest();

function accessOf(req: IncomingMessage, token: string | undefined): Access {
  if (!token) return 'off';
  const sent = /^Bearer +(.+)$/i.exec(req.headers.authorization ?? '')?.[1];
  // Digests, so both sides have one length and the comparison takes the same time whatever was sent.
  return sent !== undefined && timingSafeEqual(digest(sent), digest(token)) ? 'granted' : 'denied';
}

function reply(res: ServerResponse, status: number, body?: unknown): void {
  if (body === undefined) {
    res.writeHead(status, { 'cache-control': 'no-store' });
    res.end();
    return;
  }
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

export async function handleMcp(req: IncomingMessage, res: ServerResponse, url: URL, deps: McpRouteDeps): Promise<void> {
  const method = req.method ?? 'GET';
  const refuse = (status: number, reason: string): void => {
    req.resume();
    if (status === 403 || status === 413) deps.log(`[mcp] ${status} ${method} ${url.pathname}: ${reason}`);
    reply(res, status, { error: reason } satisfies ApiError);
  };

  const why = crossSiteReason(req);
  if (why) return refuse(403, `MCP is not open to other websites (${why})`);
  if (url.pathname !== BASE) return refuse(404, `The MCP endpoint is ${BASE}`);
  if (method !== 'POST') {
    res.setHeader('allow', 'POST');
    return refuse(405, 'Use POST');
  }

  // Stops the upstream calls when the client goes away before the answer.
  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableFinished) controller.abort();
  });
  try {
    const raw = await readBody(req, MAX_BODY_BYTES);
    if (raw === 'too-large') return refuse(413, `Body must be at most ${MAX_BODY_BYTES} bytes`);
    const header = req.headers['mcp-protocol-version'];
    const { token, ...context } = deps;
    const out = await handleMessage(raw, { ...context, access: accessOf(req, token), signal: controller.signal }, typeof header === 'string' ? header : undefined);
    if (controller.signal.aborted) return;
    return out.status === 202 ? reply(res, 202) : reply(res, out.status, out.reply);
  } catch (err) {
    if (controller.signal.aborted) return;
    deps.log(`[mcp] ${method} ${url.pathname}: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
    return reply(res, 500, { error: 'Internal server error' } satisfies ApiError);
  }
}
