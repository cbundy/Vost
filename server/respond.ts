import type { ServerResponse } from 'node:http';
import type { ApiError } from '../shared/market.ts';
import { InputError, NotFoundError, UpstreamError } from './providers/errors.ts';

/** `compact` leaves out the indentation, for answers made of long number arrays. */
export function sendJson(res: ServerResponse, status: number, body: unknown, compact = false): void {
  const payload = JSON.stringify(body, null, compact ? undefined : 2);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
    'cache-control': 'no-store',
  });
  res.end(payload);
}

/** Answers a failed API request: 400, 404, 502 (the upstream) or 500. */
export function sendApiError(res: ServerResponse, url: URL, err: unknown): void {
  const where = `${url.pathname}${url.search}`;
  if (err instanceof InputError) return sendJson(res, 400, { error: err.message } satisfies ApiError);
  if (err instanceof NotFoundError) return sendJson(res, 404, { error: err.message } satisfies ApiError);
  if (err instanceof UpstreamError) {
    console.warn(`[api] 502 ${where}: ${err.message}`);
    return sendJson(res, 502, { error: err.message } satisfies ApiError);
  }
  console.error(`[api] 500 ${where}:`, err);
  return sendJson(res, 500, { error: 'Internal server error' } satisfies ApiError);
}
