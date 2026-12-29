/**
 * The webhook of a fired alert: checks the address a user gave and posts to it.
 * Discord and Slack keep their secret in the address's path, so no reason this
 * file returns carries any part of the address but the host.
 */
import { MAX_WEBHOOK } from '../../shared/alerts.ts';
import { InputError } from '../providers/errors.ts';
import { RETRY_DELAYS_MS, TIMEOUT_MS, type FetchFn } from '../providers/upstream.ts';
import { upstreamUrl } from '../testUpstream.ts';
import type { SendResult } from './telegram.ts';

const MAX_REASON = 200;

/** `raw` as an address the server may post to, or an `InputError` naming the field. */
export function checkWebhookUrl(raw: unknown, name: string): string {
  const url = typeof raw === 'string' && raw.length <= MAX_WEBHOOK ? URL.parse(raw) : null;
  if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) {
    throw new InputError(`${name} must be an http or https URL of at most ${MAX_WEBHOOK} characters, without a user or password`);
  }
  return raw as string;
}

/** The host of an address, the only part of it that may be logged. */
export const webhookHost = (url: string): string => URL.parse(url)?.host || 'unknown host';

/** Takes every form of the address, and of its secret parts, out of a text. */
function scrub(text: string, url: string): string {
  const forms = new Set<string>();
  for (const whole of [url, upstreamUrl(url)]) {
    forms.add(whole);
    const parsed = URL.parse(whole);
    if (!parsed) continue;
    for (const part of [parsed.href, parsed.pathname + parsed.search, parsed.pathname, parsed.search, parsed.username, parsed.password]) forms.add(part);
  }
  let out = text;
  // Longest first, so a part does not break up the whole; a bare "/" is no secret.
  for (const form of [...forms].filter((f) => f.length > 1).sort((a, b) => b.length - a.length)) out = out.split(form).join('<url>');
  return out;
}

export interface Webhook {
  /** Posts `body`, a JSON text. Never throws. */
  send(url: string, body: string): Promise<SendResult>;
}

export interface WebhookDeps {
  fetch?: FetchFn;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
}

export function createWebhook(deps: WebhookDeps = {}): Webhook {
  const doFetch = deps.fetch ?? globalThis.fetch;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const timeoutMs = deps.timeoutMs ?? TIMEOUT_MS;

  type Attempt = { done: SendResult } | { retry: string };

  async function attempt(url: string, body: string): Promise<Attempt> {
    const fail = (reason: string): SendResult => ({ ok: false, reason: scrub(reason, url).slice(0, MAX_REASON) });
    let res: Response;
    try {
      res = await doFetch(upstreamUrl(url), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      const e = err as Error & { cause?: { message?: string; code?: string } };
      // Not retried: the receiver may have the message already, and may act on each one.
      if (e.name === 'TimeoutError' || e.name === 'AbortError') return { done: fail('timed out') };
      // fetch says only "fetch failed"; the cause says what did.
      return { retry: `network error: ${e.cause?.message || e.cause?.code || e.message || String(err)}` };
    }
    await res.body?.cancel().catch(() => undefined);
    if (res.status >= 200 && res.status < 300) return { done: { ok: true } };
    if (res.status >= 300 && res.status < 400) return { done: fail('redirect not followed') };
    if (res.status >= 500) return { retry: `HTTP ${res.status}` };
    return { done: fail(`HTTP ${res.status}`) };
  }

  return {
    async send(url, body) {
      let last = 'failed';
      for (const delay of RETRY_DELAYS_MS) {
        if (delay > 0) await sleep(delay);
        const r = await attempt(url, body);
        if ('done' in r) return r.done;
        last = r.retry;
      }
      return { ok: false, reason: scrub(last, url).slice(0, MAX_REASON) };
    },
  };
}
