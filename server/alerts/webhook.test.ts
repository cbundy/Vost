import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Alert } from '../../shared/alerts.ts';
import { setTestUpstream } from '../testUpstream.ts';
import { webhookBody } from './deliver.ts';
import { checkWebhookUrl, createWebhook, webhookHost } from './webhook.ts';

let server: http.Server;
let base = '';
let requests: { method?: string; path?: string; type?: string; body: string }[] = [];
/** Statuses to answer with, in turn; the last one repeats. 0 never answers. */
let statuses: number[] = [];

beforeEach(async () => {
  requests = [];
  statuses = [200];
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      requests.push({ method: req.method, path: req.url, type: req.headers['content-type'], body });
      const status = statuses.length > 1 ? statuses.shift()! : statuses[0];
      if (status === 0) return;
      res.writeHead(status, status >= 300 && status < 400 ? { location: `${base}/elsewhere` } : {});
      res.end();
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
});

const webhook = createWebhook({ sleep: async () => undefined });
const SECRET = '/api/webhooks/SECRET-path?token=SECRET-query';

const alert = (over: Partial<Alert> = {}): Alert => ({
  id: 'a1', provider: 'binance', symbol: 'BTCUSDT', conditions: [{ kind: 'crosses-above', level: 65000 }], note: 'take profit', interval: '1m',
  check: 'instant', trigger: 'once', expiresAt: null, notify: { toast: true, email: false, webhook: null, sound: 'default' }, createdAt: 1,
  status: 'triggered', fireCount: 1, lastFiredAt: 2, lastPrice: 65012.5, lastBarTime: 0, lastFiredBar: 0, held: true, triggeredAt: 2,
  triggerPrice: 65012.5, ...over,
});

describe('webhook send', () => {
  it('posts a plain note wrapped, as JSON', async () => {
    expect(await webhook.send(`${base}${SECRET}`, webhookBody(alert()))).toEqual({ ok: true });
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ method: 'POST', path: SECRET, type: 'application/json' });
    expect(JSON.parse(requests[0].body)).toEqual({
      text: 'Vost alert: BTCUSDT (Binance) crossed up 65,000 - now 65,012.5. Note: take profit',
      alert: { id: 'a1', symbol: 'BTCUSDT', provider: 'binance', interval: '1m', conditions: [{ kind: 'crosses-above', level: 65000 }], price: 65012.5, firedAt: 2 },
    });
  });

  it('posts a JSON note as it is', async () => {
    for (const message of ['{"content": "up",  "n": 1.50}', '[1, 2]']) {
      await webhook.send(base, webhookBody(alert({ note: '{{close}}', message })));
    }
    expect(requests.map((r) => r.body)).toEqual(['{"content": "up",  "n": 1.50}', '[1, 2]']);
  });

  it('wraps a note that is a bare JSON value', () => {
    for (const note of ['42', 'null', '"x"', '']) expect(JSON.parse(webhookBody(alert({ note })))).toHaveProperty('alert.id', 'a1');
  });

  it('tries again after a 500', async () => {
    statuses = [500, 200];
    expect(await webhook.send(base, '{}')).toEqual({ ok: true });
    expect(requests).toHaveLength(2);
  });

  it('gives up after three 5xx', async () => {
    statuses = [503];
    expect(await webhook.send(base, '{}')).toEqual({ ok: false, reason: 'HTTP 503' });
    expect(requests).toHaveLength(3);
  });

  it.each([
    [400, 'HTTP 400'],
    [302, 'redirect not followed'],
    [307, 'redirect not followed'],
  ])('sends once on %i and fails', async (status, reason) => {
    statuses = [status];
    expect(await webhook.send(base, '{}')).toEqual({ ok: false, reason });
    expect(requests).toHaveLength(1);
  });

  it('stops waiting after the timeout, without sending again', async () => {
    statuses = [0];
    expect(await createWebhook({ timeoutMs: 100, sleep: async () => undefined }).send(base, '{}')).toEqual({ ok: false, reason: 'timed out' });
    expect(requests).toHaveLength(1);
  });

  it('names a network error by its cause', async () => {
    await new Promise((r) => server.close(r));
    const result = await webhook.send(base, '{}');
    expect(result).toMatchObject({ ok: false, reason: expect.stringMatching(/^network error: .*ECONNREFUSED/) });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  });

  it('keeps the address out of a reason that quotes it, and clips it', async () => {
    const url = `https://hooks.example${SECRET}`;
    const quoting = createWebhook({
      fetch: async () => {
        throw new Error(`cannot reach ${url} (path /api/webhooks/SECRET-path, ?token=SECRET-query) ${'x'.repeat(400)}`);
      },
      sleep: async () => undefined,
    });
    const result = await quoting.send(url, '{}');
    expect(result.ok).toBe(false);
    const reason = result.ok ? '' : result.reason;
    expect(reason).toContain('network error: cannot reach <url>');
    expect(reason).not.toContain('SECRET');
    expect(reason).toHaveLength(200);
  });

  it('goes through the test upstream when one is set', async () => {
    setTestUpstream(base);
    try {
      await webhook.send('https://hooks.example/a', '{}');
      expect(requests[0].path).toBe('/https/hooks.example/a');
    } finally {
      setTestUpstream(null);
    }
  });
});

describe('checkWebhookUrl', () => {
  it('takes http and https', () => {
    expect(checkWebhookUrl('http://localhost:1/x', 'url')).toBe('http://localhost:1/x');
    expect(checkWebhookUrl('https://example.com/a?b=1', 'url')).toBe('https://example.com/a?b=1');
  });
  it.each(['ftp://x/y', 'https://user:pass@x/y', 'https://user@x/y', `https://x/${'y'.repeat(2000)}`, 'hook', '', 5, undefined])('refuses %s', (raw) => {
    expect(() => checkWebhookUrl(raw, 'url')).toThrow(/^url must be an http or https URL/);
  });
  it('the logged host has no path or credentials', () => {
    expect(webhookHost(`https://u:p@hooks.example:8443${SECRET}`)).toBe('hooks.example:8443');
    expect(webhookHost('nope')).toBe('unknown host');
  });
});
