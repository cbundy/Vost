import { afterEach, describe, expect, it, vi } from 'vitest';
import { settingsClient } from './scenario.ts';

/** What `put` sends to the server for a document. */
async function sent(name: string, value: unknown): Promise<unknown> {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetch);
  await settingsClient('http://vost.test').put(name, value);
  const [url, init] = fetch.mock.calls[0];
  expect([url, init.method]).toEqual([`http://vost.test/api/settings/${name}`, 'PUT']);
  return JSON.parse(init.body as string);
}

describe('the capture harness settings', () => {
  afterEach(() => void vi.unstubAllGlobals());

  it('turns the Draw by holding box off in prefs that do not say', async () => {
    expect(await sent('prefs.v1', { symbol: 'DEMO' })).toEqual({ symbol: 'DEMO', drawByHoldingIntro: false });
  });

  it.each([true, false])('keeps an explicit %j', async (on) => {
    expect(await sent('prefs.v1', { drawByHoldingIntro: on })).toEqual({ drawByHoldingIntro: on });
  });

  it('leaves other documents as given', async () => {
    expect(await sent('layout.v2', { symbol: 'DEMO' })).toEqual({ symbol: 'DEMO' });
  });
});
