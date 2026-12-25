import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  KEEPALIVE_LIMIT,
  OUTAGE_GRACE_MS,
  UNREACHABLE,
  debounce,
  flushStorage,
  hydrate,
  loadJson,
  onSettingChanged,
  onStorageOutage,
  peekJson,
  removeKey,
  resetStorageForTest,
  saveJson,
  seedStorageForTest,
  setEventSourceForTest,
  setStorageTransportForTest,
  storageHasPending,
  takeMigrationNotice,
  type StorageOutageEvent,
  type StorageTransport,
} from './storage';

interface Call {
  method: string;
  url: string;
  body?: string;
  contentType?: string;
  keepalive?: boolean;
}
/** A server double that records requests and answers from a script (default: 204 for writes, the given values for the list). */
function fakeServer(answer: (c: Call) => { status: number; body?: unknown } | 'network' = () => ({ status: 204 })) {
  const calls: Call[] = [];
  const transport: StorageTransport = async (url, init) => {
    const headers = init.headers as Record<string, string> | undefined;
    const call: Call = { method: init.method ?? 'GET', url, body: init.body as string | undefined, contentType: headers?.['content-type'], keepalive: init.keepalive };
    calls.push(call);
    const r = answer(call);
    if (r === 'network') throw new TypeError('Failed to fetch');
    return { status: r.status, json: async () => r.body };
  };
  setStorageTransportForTest(transport);
  return calls;
}
const flushMicrotasks = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

beforeEach(() => seedStorageForTest());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resetStorageForTest();
});

describe('hydrate', () => {
  it('fills the cache from GET /api/settings', async () => {
    const calls = fakeServer((c) => (c.method === 'GET' ? { status: 200, body: { values: { 'prefs.v1': { a: 1 }, flag: true } } } : { status: 204 }));
    await hydrate();
    expect(calls).toMatchObject([{ method: 'GET', url: '/api/settings' }]);
    expect(loadJson('prefs.v1', null)).toEqual({ a: 1 });
    expect(loadJson('flag', false)).toBe(true);
    expect(loadJson('missing', 'fb')).toBe('fb');
    expect(peekJson('missing')).toEqual({ ok: true, value: null });
    expect(peekJson('flag')).toEqual({ ok: true, value: true });
  });

  it('rejects when the server cannot be reached or answers an error', async () => {
    fakeServer(() => 'network');
    await expect(hydrate()).rejects.toThrow();
    fakeServer(() => ({ status: 500 }));
    await expect(hydrate()).rejects.toThrow(/500/);
  });

  it('runs again after a failure (Retry)', async () => {
    let up = false;
    const calls = fakeServer(() => (up ? { status: 200, body: { values: { x: 1 } } } : { status: 502 }));
    await expect(hydrate()).rejects.toThrow();
    up = true;
    await hydrate();
    expect(calls).toHaveLength(2);
    expect(loadJson('x', 0)).toBe(1);
  });
});

describe('writes', () => {
  it('coalesces quick saves of one key into one PUT with the last value, JSON content type', async () => {
    const calls = fakeServer();
    saveJson('prefs.v1', { n: 1 });
    saveJson('prefs.v1', { n: 2 });
    saveJson('prefs.v1', { n: 3 });
    expect(loadJson('prefs.v1', null)).toEqual({ n: 3 });
    await flushMicrotasks();
    expect(calls).toEqual([{ method: 'PUT', url: '/api/settings/prefs.v1', body: '{"n":3}', contentType: 'application/json', keepalive: undefined }]);
    expect(storageHasPending()).toBe(false);
  });

  it('keeps the order of different keys', async () => {
    const calls = fakeServer();
    saveJson('b', 1);
    saveJson('a', 2);
    saveJson('b', 3);
    await flushMicrotasks();
    expect(calls.map((c) => c.url)).toEqual(['/api/settings/b', '/api/settings/a']);
    expect(calls.every((c) => c.contentType === 'application/json')).toBe(true);
  });

  it('sends one request at a time per key, then the newest value', async () => {
    let release: (() => void) | undefined;
    const calls: Call[] = [];
    setStorageTransportForTest(async (url, init) => {
      calls.push({ method: init.method!, url, body: init.body as string | undefined });
      if (calls.length === 1) await new Promise<void>((r) => (release = r));
      return { status: 204, json: async () => null };
    });
    saveJson('k', 1);
    await flushMicrotasks();
    saveJson('k', 2);
    saveJson('k', 3);
    await flushMicrotasks();
    expect(calls.map((c) => c.body)).toEqual(['1']);
    release!();
    await flushMicrotasks();
    expect(calls.map((c) => c.body)).toEqual(['1', '3']);
  });

  it('removeKey sends DELETE (with the JSON content type) only for a cached key, and a 404 counts as done', async () => {
    seedStorageForTest({ here: 1 });
    const calls = fakeServer((c) => ({ status: c.method === 'DELETE' ? 404 : 204 }));
    removeKey('never');
    removeKey('here');
    await flushMicrotasks();
    expect(calls).toEqual([{ method: 'DELETE', url: '/api/settings/here', body: undefined, contentType: 'application/json', keepalive: undefined }]);
    expect(loadJson('here', 'gone')).toBe('gone');
    expect(storageHasPending()).toBe(false);
  });

  it('saveJson reports ok even though the write is queued', () => {
    fakeServer();
    expect(saveJson('k', { a: 1 })).toEqual({ ok: true });
  });
});

describe('outage', () => {
  const events: StorageOutageEvent[] = [];
  beforeEach(() => {
    vi.useFakeTimers();
    events.length = 0;
    onStorageOutage((e) => events.push(e));
  });

  it('retries a failing PUT with backoff, reports one outage and clears it when the queue drains', async () => {
    let fails = 3;
    const calls = fakeServer(() => (fails-- > 0 ? 'network' : { status: 204 }));
    saveJson('k', 1);
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(1);
    expect(events).toEqual([{ kind: 'down', message: UNREACHABLE }]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(2000);
    expect(calls).toHaveLength(3);
    expect(events).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(4000);
    expect(calls).toHaveLength(4);
    expect(events).toEqual([{ kind: 'down', message: UNREACHABLE }, { kind: 'up' }]);
    expect(storageHasPending()).toBe(false);
  });

  it('retries a 5xx but passes a 503 reason on', async () => {
    let n = 0;
    fakeServer(() => (n++ === 0 ? { status: 503, body: { error: 'Settings cannot be saved: the data folder is not writable.' } } : { status: 204 }));
    saveJson('k', 1);
    await vi.advanceTimersByTimeAsync(0);
    expect(events).toEqual([{ kind: 'down', message: 'Settings cannot be saved: the data folder is not writable.' }]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(events.at(-1)).toEqual({ kind: 'up' });
  });

  it('caps the backoff', async () => {
    const calls = fakeServer(() => 'network');
    saveJson('k', 1);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    // 1+2+4+8+16 s, then every 30 s
    expect(calls.length).toBeGreaterThan(20);
    expect(events).toHaveLength(1);
  });

  it('does not retry a 4xx: it is logged and reported once, and the queue moves on', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const calls = fakeServer(() => ({ status: 415 }));
    saveJson('k', 1);
    await vi.advanceTimersByTimeAsync(60000);
    expect(calls).toHaveLength(1);
    expect(events).toEqual([{ kind: 'rejected', message: 'Setting k was refused by the server (415)' }]);
    expect(err).toHaveBeenCalledTimes(1);
    expect(storageHasPending()).toBe(false);
    err.mockRestore();
  });

  it('a write pending past the grace period counts as an outage', async () => {
    setStorageTransportForTest(() => new Promise(() => {}));
    saveJson('k', 1);
    await vi.advanceTimersByTimeAsync(OUTAGE_GRACE_MS - 1);
    expect(events).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(events).toEqual([{ kind: 'down', message: UNREACHABLE }]);
  });
});

describe('page-hide flush', () => {
  it('uses keepalive while the pending bodies fit 64 KB together', async () => {
    const calls = fakeServer();
    saveJson('a', 'x'.repeat(1000));
    saveJson('b', 'y'.repeat(1000));
    flushStorage();
    await flushMicrotasks();
    expect(calls.map((c) => c.keepalive)).toEqual([true, true]);
  });

  it('sends normal requests when the bodies together are over the limit', async () => {
    const calls = fakeServer();
    saveJson('a', 'x'.repeat(KEEPALIVE_LIMIT / 2 + 10));
    saveJson('b', 'y'.repeat(KEEPALIVE_LIMIT / 2 + 10));
    flushStorage();
    await flushMicrotasks();
    expect(calls).toHaveLength(2);
    expect(calls.map((c) => c.keepalive)).toEqual([undefined, undefined]);
  });

  it('sends a write that is waiting for a retry now', async () => {
    vi.useFakeTimers();
    let up = false;
    const calls = fakeServer(() => (up ? { status: 204 } : 'network'));
    saveJson('a', 1);
    await vi.advanceTimersByTimeAsync(0);
    up = true;
    flushStorage();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(2);
    expect(calls[1].keepalive).toBe(true);
    expect(storageHasPending()).toBe(false);
  });
});

describe('migration of old browser data', () => {
  function fakeBrowser(initial: Record<string, string>) {
    const store = new Map(Object.entries(initial));
    vi.stubGlobal('localStorage', {
      get length() {
        return store.size;
      },
      key: (i: number) => [...store.keys()][i] ?? null,
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
    return store;
  }
  const answers = (import_: (c: Call) => { status: number; body?: unknown } | 'network') => (c: Call) =>
    c.method === 'POST' ? import_(c) : { status: 200, body: { values: { 'prefs.v1': { fromServer: true } } } };

  it('posts every vost.* key without the prefix, skips unparsable ones, removes only what the server took', async () => {
    const store = fakeBrowser({ 'vost.prefs.v1': '{"a":1}', 'vost.watchlists.v1': '[1]', 'vost.broken': '{nope', other: '"keep"' });
    const calls = fakeServer(answers(() => ({ status: 200, body: { adopted: ['prefs.v1'], archived: ['watchlists.v1'], file: 'settings-imported-1.json' } })));
    await hydrate();
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(['POST /api/settings/import', 'GET /api/settings']);
    expect(calls[0].contentType).toBe('application/json');
    expect(JSON.parse(calls[0].body!)).toEqual({ values: { 'prefs.v1': { a: 1 }, 'watchlists.v1': [1] } });
    expect([...store.keys()].sort()).toEqual(['other', 'vost.broken']);
    expect(takeMigrationNotice()).toEqual({ adopted: 1, archived: 1, file: 'settings-imported-1.json' });
    expect(takeMigrationNotice()).toBeNull();
    expect(loadJson('prefs.v1', null)).toEqual({ fromServer: true });
  });

  it('keeps every key when the import fails, is retried next start, and does not block start-up', async () => {
    for (const failure of [{ status: 500 }, { status: 400, body: { error: 'x' } }, 'network' as const]) {
      const store = fakeBrowser({ 'vost.prefs.v1': '{"a":1}', 'vost.layout.v1': '{}' });
      fakeServer(answers(() => failure));
      await hydrate();
      expect([...store.keys()].sort()).toEqual(['vost.layout.v1', 'vost.prefs.v1']);
      expect(takeMigrationNotice()).toBeNull();
      expect(loadJson('prefs.v1', null)).toEqual({ fromServer: true });
    }
  });

  it('sends nothing when no vost.* key is left', async () => {
    fakeBrowser({ other: '1' });
    const calls = fakeServer(answers(() => ({ status: 500 })));
    await hydrate();
    expect(calls.map((c) => c.method)).toEqual(['GET']);
  });

  it('a start with the server down leaves the browser data and rejects', async () => {
    const store = fakeBrowser({ 'vost.prefs.v1': '{"a":1}' });
    fakeServer(() => 'network');
    await expect(hydrate()).rejects.toThrow();
    expect([...store.keys()]).toEqual(['vost.prefs.v1']);
  });
});

describe('debounce', () => {
  afterEach(() => vi.useRealTimers());

  it('fires after wait with the last args', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const d = debounce(fn, 100);
    d(1);
    d(2);
    vi.advanceTimersByTime(99);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith(2);
  });

  it('flush runs the pending call once, now', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const d = debounce(fn, 100);
    d(1);
    d(2);
    d.flush();
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith(2);
    d.flush();
    vi.advanceTimersByTime(500);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('cancel drops the pending call', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const d = debounce(fn, 100);
    d(1);
    d.cancel();
    d.flush();
    vi.advanceTimersByTime(500);
    expect(fn).not.toHaveBeenCalled();
  });
});

/** An EventSource double: the test fires the events. A closed one delivers nothing, as in a browser. */
class FakeEventSource {
  static all: FakeEventSource[] = [];
  url: string;
  readyState = 0;
  private handlers = new Map<string, Array<(ev: unknown) => void>>();
  constructor(url: string) {
    this.url = url;
    FakeEventSource.all.push(this);
  }
  addEventListener(type: string, fn: (ev: unknown) => void): void {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), fn]);
  }
  close(): void {
    this.readyState = 2;
  }
  fire(type: string, data?: unknown): void {
    if (this.readyState === 2 && type !== 'error') return;
    for (const fn of this.handlers.get(type) ?? []) fn({ data: JSON.stringify(data) });
  }
}

describe('changes made elsewhere', () => {
  interface Server {
    calls: Array<{ method: string; url: string; writer?: string }>;
    docs: Record<string, unknown>;
    /** While set, writes wait for `release()`. */
    hold: boolean;
    /** While set, reads answer what they found only on `release()`. */
    holdReads: boolean;
    release(): void;
    stream(): FakeEventSource;
    reads(): string[];
  }

  /** A server that keeps documents: writes change them, reads answer them. */
  async function connect(docs: Record<string, unknown> = { 'watchlists.v1': { v: 1 } }): Promise<Server> {
    const waiting: Array<() => void> = [];
    const server: Server = {
      calls: [],
      docs,
      hold: false,
      holdReads: false,
      release: () => {
        server.hold = false;
        server.holdReads = false;
        waiting.splice(0).forEach((go) => go());
      },
      stream: () => FakeEventSource.all.at(-1)!,
      reads: () => server.calls.filter((c) => c.method === 'GET' && c.url !== '/api/settings').map((c) => c.url),
    };
    setStorageTransportForTest(async (url, init) => {
      const method = init.method ?? 'GET';
      server.calls.push({ method, url, writer: (init.headers as Record<string, string> | undefined)?.['x-vost-writer'] });
      const name = url.slice('/api/settings/'.length);
      if (method === 'GET') {
        if (url === '/api/settings') return { status: 200, json: async () => ({ values: server.docs }) };
        const found = name in server.docs;
        const value = structuredClone(server.docs[name]);
        if (server.holdReads) await new Promise<void>((r) => waiting.push(r));
        return { status: found ? 200 : 404, json: async () => value };
      }
      // The write lands on arrival; `hold` delays only the answer.
      if (method === 'PUT') server.docs[name] = JSON.parse(init.body as string);
      else delete server.docs[name];
      if (server.hold) await new Promise<void>((r) => waiting.push(r));
      return { status: 204, json: async () => null };
    });
    FakeEventSource.all = [];
    setEventSourceForTest(FakeEventSource as unknown as typeof EventSource);
    await hydrate();
    return server;
  }
  const changed = (server: Server, name = 'watchlists.v1', writer: string | null = null) => server.stream().fire('changed', { name, writer });
  const listen = (name = 'watchlists.v1') => {
    const seen: unknown[] = [];
    onSettingChanged(name, () => seen.push(loadJson(name, 'gone')));
    return seen;
  };

  it('opens one stream per tab after the load, and none when the load fails', async () => {
    FakeEventSource.all = [];
    setEventSourceForTest(FakeEventSource as unknown as typeof EventSource);
    fakeServer(() => ({ status: 500 }));
    await expect(hydrate()).rejects.toThrow();
    expect(FakeEventSource.all).toHaveLength(0);
    const server = await connect();
    await hydrate();
    expect(FakeEventSource.all.map((s) => s.url)).toEqual(['/api/settings/events']);
    expect(server.stream().readyState).toBe(0);
  });

  it('reads a changed name again, updates the stored copy and tells the listeners', async () => {
    const server = await connect();
    const seen = listen();
    server.docs['watchlists.v1'] = { v: 2 };
    changed(server);
    await flushMicrotasks();
    expect(server.reads()).toEqual(['/api/settings/watchlists.v1']);
    expect(seen).toEqual([{ v: 2 }]);
  });

  it('says nothing when the value is the same, and takes a 404 as removed', async () => {
    const server = await connect();
    const seen = listen();
    changed(server);
    await flushMicrotasks();
    expect(seen).toEqual([]);
    delete server.docs['watchlists.v1'];
    changed(server);
    await flushMicrotasks();
    expect(seen).toEqual(['gone']);
    expect(peekJson('watchlists.v1')).toEqual({ ok: true, value: null });
  });

  it('ignores a name nobody listens to', async () => {
    const server = await connect({ other: 1 });
    listen();
    server.docs.other = 2;
    changed(server, 'other');
    await flushMicrotasks();
    expect(server.reads()).toEqual([]);
    expect(loadJson('other', 0)).toBe(1);
  });

  it('ignores the echo of its own write, which it knows by the id it sends', async () => {
    const server = await connect();
    const seen = listen();
    saveJson('watchlists.v1', { v: 2 });
    await flushMicrotasks();
    const writer = server.calls.find((c) => c.method === 'PUT')!.writer!;
    expect(writer).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    changed(server, 'watchlists.v1', writer);
    await flushMicrotasks();
    expect(server.reads()).toEqual([]);
    expect(seen).toEqual([]);
  });

  it('sends the id on a delete and on the import of old browser data too', async () => {
    vi.stubGlobal('localStorage', { length: 1, key: () => 'vost.old', getItem: () => '1', removeItem: () => undefined });
    const calls: Array<[string, string | undefined]> = [];
    setStorageTransportForTest(async (url, init) => {
      calls.push([init.method ?? 'GET', (init.headers as Record<string, string> | undefined)?.['x-vost-writer']]);
      return { status: url.endsWith('/import') || url === '/api/settings' ? 200 : 204, json: async () => ({ values: { a: 1 }, adopted: [], archived: [] }) };
    });
    await hydrate();
    removeKey('a');
    await flushMicrotasks();
    const ids = calls.filter(([method]) => method !== 'GET').map(([, writer]) => writer);
    expect(ids).toEqual([expect.stringMatching(/^tab-/), ids[0]]);
  });

  it('fetches nothing while a write is queued or in flight, then reads once when it is done', async () => {
    const server = await connect();
    const seen = listen();
    server.hold = true;
    saveJson('watchlists.v1', { v: 'mine' });
    changed(server); // queued
    await flushMicrotasks();
    changed(server); // in flight
    changed(server);
    await flushMicrotasks();
    expect(server.reads()).toEqual([]);
    expect(loadJson('watchlists.v1', null)).toEqual({ v: 'mine' });
    server.release();
    await flushMicrotasks();
    expect(server.reads()).toEqual(['/api/settings/watchlists.v1']);
    // The page's save landed last: the server has it, so there is nothing to tell.
    expect(seen).toEqual([]);
  });

  it('shows the server value after the drain when the other write landed last', async () => {
    const server = await connect();
    const seen = listen();
    server.hold = true;
    saveJson('watchlists.v1', { v: 'mine' });
    await flushMicrotasks();
    changed(server);
    server.docs['watchlists.v1'] = { v: 'theirs' };
    server.release();
    await flushMicrotasks();
    expect(seen).toEqual([{ v: 'theirs' }]);
  });

  it('does not put back an older answer over a write saved while it was on its way', async () => {
    const server = await connect();
    const seen = listen();
    server.docs['watchlists.v1'] = { v: 'theirs' };
    server.holdReads = true;
    changed(server); // the GET has read "theirs" and its answer is late
    saveJson('watchlists.v1', { v: 'mine' });
    await flushMicrotasks();
    expect(storageHasPending()).toBe(false);
    server.release();
    await flushMicrotasks();
    expect(server.reads()).toHaveLength(2);
    expect(loadJson('watchlists.v1', null)).toEqual({ v: 'mine' });
    expect(seen).toEqual([]);
  });

  it('reads again when a change arrives while it is reading', async () => {
    const server = await connect();
    const seen = listen();
    server.docs['watchlists.v1'] = { v: 2 };
    changed(server);
    server.docs['watchlists.v1'] = { v: 3 };
    changed(server);
    await flushMicrotasks();
    expect(server.reads()).toHaveLength(2);
    expect(seen.at(-1)).toEqual({ v: 3 });
  });

  it('reads the listened names again when the stream reopens', async () => {
    const server = await connect({ 'watchlists.v1': 1, other: 1 });
    const seen = listen();
    server.stream().fire('error');
    server.docs['watchlists.v1'] = 2;
    server.docs.other = 2;
    server.stream().fire('open');
    await flushMicrotasks();
    expect(server.reads()).toEqual(['/api/settings/watchlists.v1']);
    expect(seen).toEqual([2]);
  });

  it('opens a new stream when the browser gave up on one', async () => {
    vi.useFakeTimers();
    const server = await connect();
    server.stream().fire('error'); // still reconnecting by itself
    await vi.advanceTimersByTimeAsync(60_000);
    expect(FakeEventSource.all).toHaveLength(1);
    server.stream().readyState = 2;
    server.stream().fire('error');
    await vi.advanceTimersByTimeAsync(1000);
    expect(FakeEventSource.all).toHaveLength(2);
  });

  it('holds no stream while the tab is hidden, and reads what it missed when shown again', async () => {
    const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    vi.stubGlobal('document', doc);
    const show = (state: string) => {
      doc.visibilityState = state;
      doc.dispatchEvent(new Event('visibilitychange'));
    };
    const server = await connect();
    const seen = listen();
    show('hidden');
    expect(server.stream().readyState).toBe(2);
    server.docs['watchlists.v1'] = { v: 2 };
    show('visible');
    expect(FakeEventSource.all).toHaveLength(2);
    server.stream().fire('open');
    await flushMicrotasks();
    expect(seen).toEqual([{ v: 2 }]);
    resetStorageForTest(); // before the fake document goes
  });
});

describe('debounce.pending', () => {
  it('is true only while a call waits', () => {
    vi.useFakeTimers();
    const d = debounce(() => undefined, 100);
    expect(d.pending()).toBe(false);
    d();
    expect(d.pending()).toBe(true);
    vi.advanceTimersByTime(100);
    expect(d.pending()).toBe(false);
    d();
    d.cancel();
    expect(d.pending()).toBe(false);
    d();
    d.flush();
    expect(d.pending()).toBe(false);
  });
});
