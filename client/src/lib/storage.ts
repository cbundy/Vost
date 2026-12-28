/**
 * Everything the app keeps (preferences, layouts, drawings, watchlists, datasets, ...) lives on the
 * Vost server as one JSON document per name (`/api/settings`). This module keeps an in-memory copy of
 * those documents so reads stay synchronous: `hydrate()` fills it once at start-up, `saveJson` and
 * `removeKey` update it at once and queue the matching request. Writes to one key are coalesced
 * (latest value wins), sent one at a time and retried until they succeed, so nothing is lost while
 * the server is away; `onStorageOutage` tells the app when that happens.
 *
 * Another tab or an AI app (MCP) can change a document too: the server's `/api/settings/events` stream
 * says which, and a name someone listens to (`onSettingChanged`) is read again. A name with a write
 * still pending here is read only once that write is done, so the last save wins.
 *
 * The only code that keeps app data in `localStorage` (apart from `oneClick.ts`, state of this browser alone) is
 * `migrateBrowserData` below: it moves the
 * `vost.*` keys of an older version to the server once and removes them from the browser.
 */

import { uid } from '../../../shared/uid.ts';

const API = '/api/settings';
/** This tab's id: sent with every write, so the tab knows the echo of its own change. */
const WRITER = uid('tab-');
const JSON_HEADERS = { 'content-type': 'application/json' };
const WRITE_HEADERS = { ...JSON_HEADERS, 'x-vost-writer': WRITER };
/** `EventSource.CLOSED`: the browser gave up on the stream. */
const STREAM_CLOSED = 2;
/** Pending bodies that may go out as `keepalive` requests on page hide (the browser caps them at 64 KB together). */
export const KEEPALIVE_LIMIT = 64 * 1024;
/** A write still pending after this long counts as an outage. */
export const OUTAGE_GRACE_MS = 3000;
const RETRY_FIRST_MS = 1000;
const RETRY_MAX_MS = 30000;
export const UNREACHABLE = 'Settings are not saved: the Vost server cannot be reached';

export interface StorageResponse {
  status: number;
  json: () => Promise<unknown>;
}
/** `fetch`, narrowed to what this module needs; tests inject their own. */
export type StorageTransport = (url: string, init: RequestInit) => Promise<StorageResponse>;

export type StorageOutageEvent =
  | { kind: 'down'; message: string }
  | { kind: 'up' }
  /** A write the server refused for good (a 4xx): logged and reported once, never retried. */
  | { kind: 'rejected'; message: string };

export interface MigrationNotice {
  adopted: number;
  archived: number;
  file: string | null;
}

type TestGlobal = { __vostStorageCache?: Map<string, string> };
const testCache = (): Map<string, string> | undefined => (globalThis as TestGlobal).__vostStorageCache;

/** JSON text per name. */
let cache: Map<string, string> = testCache() ?? new Map();
let transport: StorageTransport = testCache() ? async () => ({ status: 204, json: async () => null }) : (url, init) => fetch(url, init);

interface Entry {
  /** `null` is a delete. */
  body: string | null;
  version: number;
  sending: boolean;
  failures: number;
  retry?: ReturnType<typeof setTimeout>;
}
const queue = new Map<string, Entry>();
const listeners = new Set<(e: StorageOutageEvent) => void>();
let outage = false;
let graceTimer: ReturnType<typeof setTimeout> | undefined;
let scheduled = false;
let migrationNotice: MigrationNotice | null = null;
let guardsInstalled = false;

const emit = (e: StorageOutageEvent) => {
  for (const l of [...listeners]) l(e);
};

/** Subscribe to outages (`down` once per outage, `up` when the queue drains) and refused writes. */
export function onStorageOutage(listener: (e: StorageOutageEvent) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = cache.get(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/** A stored JSON value read without a fallback: `ok` is false when the value is not valid JSON; a missing key gives `value: null`. */
export function peekJson(key: string): { ok: true; value: unknown } | { ok: false } {
  try {
    const raw = cache.get(key);
    return { ok: true, value: raw === undefined || raw === '' ? null : JSON.parse(raw) };
  } catch {
    return { ok: false };
  }
}

/**
 * Subscribe to changes of one document made elsewhere (another tab, an AI app). `fn` runs after the stored
 * copy has the new value (or lost the name).
 */
export function onSettingChanged(name: string, fn: () => void): () => void {
  let set = changeListeners.get(name);
  if (!set) changeListeners.set(name, (set = new Set()));
  set.add(fn);
  return () => {
    set.delete(fn);
    if (set.size === 0 && changeListeners.get(name) === set) changeListeners.delete(name);
  };
}

export function saveJson(key: string, value: unknown): { ok: boolean; error?: string } {
  let body: string;
  try {
    body = JSON.stringify(value) ?? 'null';
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  cache.set(key, body);
  enqueue(key, body);
  return { ok: true };
}

export function removeKey(key: string): void {
  if (!cache.delete(key)) return;
  enqueue(key, null);
}

/** Debounce helper used for autosaving preferences. `flush()` runs a pending call now; `cancel()` drops it. */
export function debounce<A extends unknown[]>(fn: (...args: A) => void, wait = 400) {
  let t: ReturnType<typeof setTimeout> | undefined;
  let pending: A | undefined;
  const debounced = (...args: A) => {
    if (t) clearTimeout(t);
    pending = args;
    t = setTimeout(() => {
      t = undefined;
      const a = pending!;
      pending = undefined;
      fn(...a);
    }, wait);
  };
  /** Whether a call is waiting to run. */
  debounced.pending = (): boolean => t !== undefined;
  debounced.cancel = () => {
    if (t) clearTimeout(t);
    t = undefined;
    pending = undefined;
  };
  debounced.flush = () => {
    if (!t) return;
    const a = pending!;
    debounced.cancel();
    fn(...a);
  };
  return debounced;
}

// ---- the write queue ----

function enqueue(key: string, body: string | null): void {
  writes.set(key, (writes.get(key) ?? 0) + 1);
  const entry = queue.get(key);
  if (entry) {
    entry.body = body;
    entry.version += 1;
  } else {
    queue.set(key, { body, version: 1, sending: false, failures: 0 });
  }
  if (!graceTimer && !outage) graceTimer = setTimeout(onGrace, OUTAGE_GRACE_MS);
  if (!scheduled) {
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      for (const k of [...queue.keys()]) {
        const e = queue.get(k)!;
        if (!e.sending && !e.retry) send(k, false);
      }
    });
  }
}

function onGrace(): void {
  graceTimer = undefined;
  if (queue.size > 0 && !outage) startOutage(UNREACHABLE);
}

function startOutage(message: string): void {
  if (outage) return;
  outage = true;
  if (graceTimer) clearTimeout(graceTimer);
  graceTimer = undefined;
  emit({ kind: 'down', message });
}

function settleIfDrained(): void {
  if (queue.size > 0) return;
  if (graceTimer) clearTimeout(graceTimer);
  graceTimer = undefined;
  if (outage) {
    outage = false;
    emit({ kind: 'up' });
  }
}

function send(key: string, keepalive: boolean): void {
  const entry = queue.get(key);
  if (!entry || entry.sending) return;
  if (entry.retry) clearTimeout(entry.retry);
  entry.retry = undefined;
  entry.sending = true;
  const sent = entry.version;
  const url = `${API}/${encodeURIComponent(key)}`;
  const isDelete = entry.body === null;
  const init: RequestInit = isDelete ? { method: 'DELETE', headers: WRITE_HEADERS } : { method: 'PUT', headers: WRITE_HEADERS, body: entry.body! };
  if (keepalive) init.keepalive = true;
  const done = (): void => {
    entry.sending = false;
    if (entry.version !== sent) return send(key, false);
    queue.delete(key);
    settleIfDrained();
    if (stale.delete(key)) reread(key);
  };
  const fail = (message: string): void => {
    entry.sending = false;
    entry.failures += 1;
    startOutage(message);
    const wait = Math.min(RETRY_MAX_MS, RETRY_FIRST_MS * 2 ** (entry.failures - 1));
    entry.retry = setTimeout(() => {
      entry.retry = undefined;
      send(key, false);
    }, wait);
  };
  void (async () => {
    try {
      const res = await transport(url, init);
      if ((res.status >= 200 && res.status < 300) || (isDelete && res.status === 404)) return done();
      if (res.status >= 400 && res.status < 500 && res.status !== 503) {
        const message = `Setting ${key} was refused by the server (${res.status})`;
        console.error(`[storage] ${message}`);
        emit({ kind: 'rejected', message });
        return done();
      }
      let reason = UNREACHABLE;
      if (res.status === 503) {
        try {
          const b = (await res.json()) as { error?: unknown };
          if (typeof b?.error === 'string' && b.error) reason = b.error;
        } catch {
          /* keep the default */
        }
      }
      fail(reason);
    } catch {
      fail(UNREACHABLE);
    }
  })();
}

/**
 * Page hide: send everything still pending now. Bodies that together fit {@link KEEPALIVE_LIMIT} go out
 * as `keepalive` requests (they survive the page); bigger ones go as normal requests.
 */
export function flushStorage(): void {
  let bytes = 0;
  for (const e of queue.values()) bytes += e.body?.length ?? 0;
  const keepalive = bytes <= KEEPALIVE_LIMIT;
  for (const k of [...queue.keys()]) send(k, keepalive);
}

/** True while a write is queued or in flight. */
export function storageHasPending(): boolean {
  return queue.size > 0;
}

function installPageGuards(): void {
  if (guardsInstalled || typeof window === 'undefined') return;
  guardsInstalled = true;
  window.addEventListener('pagehide', flushStorage);
  window.addEventListener('beforeunload', (e) => {
    if (!outage) return;
    e.preventDefault();
    e.returnValue = '';
  });
}

// ---- changes made elsewhere ----

const changeListeners = new Map<string, Set<() => void>>();
/** Local writes per name, to tell that one happened while the name was being read. */
const writes = new Map<string, number>();
/** Names changed elsewhere while a write of theirs was pending: read once it is done. */
const stale = new Set<string>();
/** Names being read now; `again` when they changed meanwhile. */
const reading = new Map<string, { again: boolean }>();
let eventSourceOverride: typeof EventSource | undefined;
let stream: EventSource | null = null;
let streamRetry: ReturnType<typeof setTimeout> | undefined;
let streamFailures = 0;
let watchingVisibility = false;

/** Brings the stored copy of a listened name up to the server's, or waits for the pending write first. */
function reread(name: string): void {
  if (!changeListeners.has(name)) return;
  if (queue.has(name)) return void stale.add(name);
  const active = reading.get(name);
  if (active) return void (active.again = true);
  const state = { again: false };
  reading.set(name, state);
  void (async () => {
    try {
      do {
        state.again = false;
        const seen = writes.get(name);
        const res = await transport(`${API}/${encodeURIComponent(name)}`, { method: 'GET' });
        const next = res.status === 200 ? JSON.stringify(await res.json()) : undefined;
        if (queue.has(name)) {
          stale.add(name);
          break;
        }
        // Written and saved while the answer was on its way: the answer may be the older one.
        if (writes.get(name) !== seen) {
          state.again = true;
          continue;
        }
        if ((res.status !== 200 && res.status !== 404) || cache.get(name) === next) continue;
        if (next === undefined) cache.delete(name);
        else cache.set(name, next);
        for (const fn of [...(changeListeners.get(name) ?? [])]) fn();
      } while (state.again);
    } catch {
      /* the server is away: read again when the stream reopens */
    } finally {
      if (reading.get(name) === state) reading.delete(name);
    }
  })();
}

function onChanged(data: string): void {
  let change: { name?: unknown; writer?: unknown };
  try {
    change = JSON.parse(data) as typeof change;
  } catch {
    return;
  }
  if (typeof change?.name === 'string' && change.writer !== WRITER) reread(change.name);
}

function closeStream(): void {
  if (streamRetry) clearTimeout(streamRetry);
  streamRetry = undefined;
  stream?.close();
  stream = null;
}

/**
 * One stream per tab, and none while the tab is hidden: a browser allows only a few connections to a server
 * over HTTP/1.1, shared by all tabs. Every (re)open reads the listened names again, for what was missed.
 */
function openStream(): void {
  if (stream || streamRetry) return;
  const ES = eventSourceOverride ?? (typeof EventSource === 'undefined' ? undefined : EventSource);
  if (!ES) return;
  if (typeof document !== 'undefined' && !watchingVisibility) {
    watchingVisibility = true;
    document.addEventListener('visibilitychange', onVisibility);
  }
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  const es = new ES(`${API}/events`);
  stream = es;
  es.addEventListener('open', () => {
    streamFailures = 0;
    for (const name of [...changeListeners.keys()]) reread(name);
  });
  es.addEventListener('changed', (ev) => onChanged((ev as MessageEvent<string>).data));
  es.addEventListener('error', () => {
    // The browser reconnects by itself, except after an answer such as a proxy's 502.
    if (es !== stream || es.readyState !== STREAM_CLOSED) return;
    closeStream();
    streamFailures += 1;
    streamRetry = setTimeout(() => {
      streamRetry = undefined;
      openStream();
    }, Math.min(RETRY_MAX_MS, RETRY_FIRST_MS * 2 ** (streamFailures - 1)));
  });
}

function onVisibility(): void {
  if (document.visibilityState === 'hidden') closeStream();
  else openStream();
}

// ---- start-up ----

/** The one-time import notice from this start-up, if any (read once). */
export function takeMigrationNotice(): MigrationNotice | null {
  const n = migrationNotice;
  migrationNotice = null;
  return n;
}

/**
 * Moves the `vost.*` keys an older version kept in this browser to the server, then removes from the
 * browser only the keys the server took. Never throws: a failed import leaves the browser data alone and is tried again next start.
 */
async function migrateBrowserData(): Promise<void> {
  try {
    if (typeof localStorage === 'undefined') return;
    const values: Record<string, unknown> = {};
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const full = localStorage.key(i);
      if (!full || !full.startsWith('vost.')) continue;
      try {
        const raw = localStorage.getItem(full);
        if (raw === null) continue;
        values[full.slice(5)] = JSON.parse(raw);
        keys.push(full);
      } catch {
        /* not JSON: skipped and left in place */
      }
    }
    if (keys.length === 0) return;
    const res = await transport(`${API}/import`, { method: 'POST', headers: WRITE_HEADERS, body: JSON.stringify({ values }) });
    if (res.status !== 200) return;
    const result = (await res.json()) as { adopted?: unknown; archived?: unknown; file?: unknown };
    const adopted = Array.isArray(result.adopted) ? result.adopted.map(String) : [];
    const archived = Array.isArray(result.archived) ? result.archived.map(String) : [];
    for (const name of [...adopted, ...archived]) localStorage.removeItem(`vost.${name}`);
    migrationNotice = { adopted: adopted.length, archived: archived.length, file: typeof result.file === 'string' ? result.file : null };
  } catch {
    /* leave the browser data for the next start */
  }
}

/** Start-up: migrate old browser data, then load every document from the server. Rejects when the server cannot be reached. */
export function hydrate(): Promise<void> {
  starting ??= load().finally(() => {
    starting = undefined;
  });
  return starting;
}
let starting: Promise<void> | undefined;

async function load(): Promise<void> {
  await migrateBrowserData();
  const res = await transport(API, { method: 'GET' });
  if (res.status !== 200) throw new Error(`The Vost server answered ${res.status}`);
  const body = (await res.json()) as { values?: Record<string, unknown> };
  const next = new Map<string, string>();
  for (const [name, value] of Object.entries(body.values ?? {})) next.set(name, JSON.stringify(value));
  cache = next;
  const t = testCache();
  if (t) {
    t.clear();
    for (const [k, v] of next) t.set(k, v);
    cache = t;
  }
  installPageGuards();
  openStream();
}

// ---- test seams ----

/**
 * Tests: replace the stored documents (and share them across `vi.resetModules()`, which re-imports this
 * module). Without a transport of its own the test cache takes every write as saved.
 */
export function seedStorageForTest(values: Record<string, unknown> = {}): void {
  const next = new Map<string, string>();
  for (const [k, v] of Object.entries(values)) next.set(k, JSON.stringify(v));
  (globalThis as TestGlobal).__vostStorageCache = next;
  resetStorageForTest();
  cache = next;
  transport = async () => ({ status: 204, json: async () => null });
}

/** Tests: use this transport for every request. */
export function setStorageTransportForTest(t: StorageTransport): void {
  transport = t;
}

/** Tests: open the change stream with this EventSource. */
export function setEventSourceForTest(es: typeof EventSource): void {
  eventSourceOverride = es;
}

/** Tests: drop the queue, timers, listeners and outage state (the cache is left as it is). */
export function resetStorageForTest(): void {
  for (const e of queue.values()) if (e.retry) clearTimeout(e.retry);
  queue.clear();
  listeners.clear();
  closeStream();
  eventSourceOverride = undefined;
  streamFailures = 0;
  if (watchingVisibility) document.removeEventListener('visibilitychange', onVisibility);
  watchingVisibility = false;
  changeListeners.clear();
  writes.clear();
  stale.clear();
  reading.clear();
  if (graceTimer) clearTimeout(graceTimer);
  graceTimer = undefined;
  outage = false;
  scheduled = false;
  migrationNotice = null;
}
