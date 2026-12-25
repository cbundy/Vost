/**
 * `/api/mcp`: the MCP Streamable HTTP endpoint. POST only, plain JSON replies, no sessions and no streams.
 * Same-origin only: no CORS header on any reply, and a request a foreign web page made is refused. A client
 * that is not a browser sends no `Origin` and is accepted, as with the rest of the API.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ApiError } from '../../shared/market.ts';
import { crossSiteReason } from '../alerts/route.ts';
import { readBody } from '../body.ts';
import { handleMessage, type McpContext } from './protocol.ts';

export const MAX_BODY_BYTES = 1024 * 1024;
const BASE = '/api/mcp';

export const isMcpPath = (pathname: string): boolean => pathname === BASE || pathname.startsWith(`${BASE}/`);

export type McpRouteDeps = Omit<McpContext, 'signal'>;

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
    const out = await handleMessage(raw, { ...deps, signal: controller.signal }, typeof header === 'string' ? header : undefined);
    if (controller.signal.aborted) return;
    return out.status === 202 ? reply(res, 202) : reply(res, out.status, out.reply);
  } catch (err) {
    if (controller.signal.aborted) return;
    deps.log(`[mcp] ${method} ${url.pathname}: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
    return reply(res, 500, { error: 'Internal server error' } satisfies ApiError);
  }
}
