/**
 * Price alerts: the stored list, the price watch over its active alerts and
 * the HTTP route. `createAlerts` loads the file, starts watching and returns
 * the handler `server/main.ts` mounts at `/api/alerts`.
 */
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { MAX_MOVING_BARS, conditionText, type Alert } from '../../shared/alerts.ts';
import type { Candle } from '../../shared/market.ts';
import { catalogEntry } from '../../shared/providerCatalog.ts';
import { createPriceWatch, keyOf } from '../live/priceWatch.ts';
import type { Relay } from '../live/relay.ts';
import { realTimers, type Timers } from '../live/socket.ts';
import { adapters as defaultAdapters } from '../providers/index.ts';
import { createSymbolCache } from '../providers/symbolCache.ts';
import type { AdapterContext, ProviderAdapter } from '../providers/types.ts';
import { createCandleWindows } from './candles.ts';
import { evaluate, expire } from './evaluate.ts';
import { editAlert, newAlert, parseAlertEdit, parseAlertInput } from './model.ts';
import { handleAlerts } from './route.ts';
import { createAlertStore, type AlertStore } from './store.ts';
import { alertMessage, createTelegram, type Telegram } from './telegram.ts';

export { isAlertsPath } from './route.ts';

export const EXPIRY_CHECK_MS = 60_000;
/** A failed load of a moving condition's candles is tried again no sooner than this. */
const SEED_RETRY_MS = 60_000;

/** The candles the alert's longest moving condition looks back on; 0 without one. */
const windowOf = (a: Alert): number => Math.max(0, ...a.conditions.map((c) => ('bars' in c ? c.bars : 0)));
const marketKey = (a: Alert): string => keyOf(a.provider, a.symbol, a.interval);
const isLive = (provider: string): boolean => catalogEntry(provider)?.supportsLive === true;

export interface AlertSubscriber {
  onAlerts(alerts: Alert[]): void;
  onTriggered(alert: Alert): void;
  onEnd(): void;
}

export interface AlertsService {
  list(): Alert[];
  readonly writable: boolean;
  create(body: unknown): Promise<Alert>;
  edit(id: string, body: unknown): Promise<Alert | null>;
  remove(id: string): Promise<boolean>;
  /** Stream listener; returns the function that removes it. */
  subscribe(sub: AlertSubscriber): () => void;
  /** Whether fired alerts are sent to Telegram. */
  readonly telegram: Telegram;
  /**
   * Records how the Telegram message of a firing went. Saves and announces but
   * never re-arms, and does nothing when the alert was deleted or edited since.
   */
  recordDelivery(id: string, triggeredAt: number | null, patch: Pick<Alert, 'telegram' | 'telegramError'>): Promise<void>;
}

export interface AlertsDeps {
  dataDir: string;
  /** Seconds between polls of providers without a live feed. */
  pollSeconds?: number;
  relay: Relay;
  adapters?: ReadonlyMap<string, ProviderAdapter>;
  ctx?: () => AdapterContext;
  timers?: Timers;
  now?: () => number;
  log?: (line: string) => void;
  store?: AlertStore;
  /** The Telegram sender; default: off. */
  telegram?: Telegram;
  /** Called once per firing, after the trigger is persisted. */
  onTriggered?: (alert: Alert) => void;
  heartbeatMs?: number;
}

export interface Alerts {
  handle(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void>;
  service: AlertsService;
  /** Adds a firing listener (the Telegram notifier is registered through `AlertsDeps.telegram`). */
  onTriggered(listener: (alert: Alert) => void): void;
  /** Stops watching, ends the streams and writes held price changes. */
  stop(): Promise<void>;
}

class StoreError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause));
    this.name = 'StoreError';
  }
}

export async function createAlerts(deps: AlertsDeps): Promise<Alerts> {
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((line: string) => console.log(line));
  const store = deps.store ?? createAlertStore({ dir: deps.dataDir, now, log });
  const listeners: ((alert: Alert) => void)[] = deps.onTriggered ? [deps.onTriggered] : [];
  const subscribers = new Set<AlertSubscriber>();
  const telegram = deps.telegram ?? createTelegram({ config: null });

  const symbols = createSymbolCache();
  let alerts: Alert[] = await store.load();
  if (!store.writable) log(`[alerts] data dir ${deps.dataDir} is not writable: alerts can be read but not changed (check VOST_DATA_DIR)`);

  const each = <T>(set: Iterable<T>, fn: (item: T) => void): void => {
    for (const item of [...set]) {
      try {
        fn(item);
      } catch (err) {
        log(`[alerts] listener failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  };
  const announce = (): void => each(subscribers, (s) => s.onAlerts([...alerts]));

  const persist = (): Promise<void> => store.save([...alerts]);

  const adapters = deps.adapters ?? defaultAdapters;
  const ctx = deps.ctx ?? ((): AdapterContext => ({ symbols }));
  const timers = deps.timers ?? realTimers;
  const windows = createCandleWindows();
  /** Candle loads by market: `loading`, `done`, or the time a failed one may be tried again. */
  const seeds = new Map<string, 'loading' | 'done' | number>();
  let expiryTimer: unknown = null;
  let stopped = false;

  /** Saves and announces what the evaluator or the clock did to alerts. */
  const publish = (fired: Alert[], expired: Alert[]): void => {
    void (async () => {
      try {
        await persist();
      } catch (err) {
        log(`[alerts] could not save the ${fired.length > 0 ? 'trigger' : 'expiry'}: ${err instanceof Error ? err.message : String(err)}`);
      }
      for (const a of expired) log(`[alerts] expired ${a.id}`);
      for (const a of fired) {
        const what = a.conditions.map((c) => ('level' in c ? `${c.kind} ${c.level}` : conditionText(c, String))).join(' and ');
        log(`[alerts] fired ${a.id} ${a.provider} ${a.symbol} ${what} at ${a.triggerPrice} (trigger ${a.trigger}, fireCount ${a.fireCount})`);
        each(listeners, (l) => l(a));
        each(subscribers, (s) => s.onTriggered(a));
      }
      announce();
    })();
  };

  /**
   * Loads the closed candles a live market's moving conditions look back on,
   * once while it is watched. A polled market needs none: each poll answers
   * with its window (`onHistory`).
   */
  const seed = (a: Alert): void => {
    const key = marketKey(a);
    const state = seeds.get(key);
    if (!isLive(a.provider) || windowOf(a) === 0 || state === 'loading' || state === 'done' || (state !== undefined && now() < state)) return;
    const adapter = adapters.get(a.provider);
    if (!adapter) return;
    seeds.set(key, 'loading');
    void (async () => {
      try {
        const candles = await adapter.history(ctx(), { symbol: a.symbol, timeframe: a.interval, bars: MAX_MOVING_BARS + 1 });
        if (seeds.get(key) !== 'loading') return; // no longer watched
        // The last one is still forming.
        windows.add(key, candles.slice(0, -1));
        seeds.set(key, 'done');
      } catch (err) {
        if (seeds.get(key) !== 'loading') return;
        seeds.set(key, now() + SEED_RETRY_MS);
        log(`[alerts] ${a.provider} ${a.symbol} ${a.interval} candles not loaded: ${err instanceof Error ? err.message : String(err)}`);
      }
    })();
  };

  /** Makes the candle loads, the price watch and the expiry clock match the alerts. */
  const update = (): void => {
    if (stopped) return;
    const active = alerts.filter((a) => a.status === 'active');
    const watched = new Set(active.map(marketKey));
    windows.retain(watched);
    for (const key of [...seeds.keys()]) if (!watched.has(key)) seeds.delete(key);
    // Before the watch: a new subscription may report at once.
    for (const a of active) seed(a);
    watch.sync();
    const expiring = active.some((a) => a.expiresAt !== null);
    if (expiring && expiryTimer === null) expiryTimer = timers.setInterval(sweep, EXPIRY_CHECK_MS);
    if (!expiring && expiryTimer !== null) {
      timers.clearInterval(expiryTimer);
      expiryTimer = null;
    }
  };

  /** Expires what is due, watched or not heard from. */
  const sweep = (): void => {
    const time = now();
    const expired: Alert[] = [];
    alerts = alerts.map((a) => {
      const next = expire(a, time);
      if (next !== a) expired.push(next);
      return next;
    });
    if (expired.length === 0) return;
    publish([], expired);
    update();
  };

  const onCandle = (provider: string, symbol: string, interval: string, candle: Candle, closed: boolean): void => {
    const key = keyOf(provider, symbol, interval as Alert['interval']);
    const window = windows.before(key, candle.time);
    if (closed) windows.add(key, [candle]);
    const fired: Alert[] = [];
    const expired: Alert[] = [];
    let changed = false;
    alerts = alerts.map((a) => {
      if (a.status !== 'active' || marketKey(a) !== key) return a;
      seed(a);
      // Until the candles are loaded, a moving condition would read as not holding.
      if (seeds.get(key) === 'loading' && windowOf(a) > 0) return a;
      // A poll also reports the bar before the current one: to an instant alert that has seen nothing yet it is the past.
      if (closed && a.check === 'instant' && a.lastBarTime === null && !isLive(provider)) return a;
      const next = evaluate(a, candle, closed, window, now());
      if (next !== a) changed = true;
      if (next.fireCount > a.fireCount) fired.push(next);
      else if (next.status === 'expired') expired.push(next);
      return next;
    });
    if (!changed) return;
    if (fired.length === 0 && expired.length === 0) return store.saveLazy([...alerts]);
    publish(fired, expired);
    update();
  };

  const watch = createPriceWatch({
    relay: deps.relay,
    adapters,
    ctx,
    timers: deps.timers,
    pollSeconds: deps.pollSeconds,
    log,
    tag: 'alerts',
    targets: () => alerts.filter((a) => a.status === 'active').map((a) => ({ provider: a.provider, symbol: a.symbol, interval: a.interval, window: windowOf(a) })),
    onHistory: (provider, symbol, interval, closed) => windows.add(keyOf(provider, symbol, interval), closed),
    onCandle,
  });

  /** Runs a change in memory, saves it, and undoes it when the save fails. */
  const change = async <T>(apply: () => { value: T; undo: () => void }): Promise<T> => {
    const { value, undo } = apply();
    try {
      await persist();
    } catch (err) {
      undo();
      throw new StoreError(err);
    }
    announce();
    update();
    return value;
  };

  const service: AlertsService = {
    list: () => [...alerts],
    get writable() {
      return store.writable;
    },
    create: (body) =>
      change(() => {
        const alert = newAlert(parseAlertInput(body, alerts.length), randomUUID(), now());
        alerts = [...alerts, alert];
        return { value: alert, undo: () => void (alerts = alerts.filter((a) => a.id !== alert.id)) };
      }),
    async edit(id, body) {
      const edit = parseAlertEdit(body);
      const before = alerts.find((a) => a.id === id);
      if (!before) return null;
      return change(() => {
        const after = editAlert(before, edit, now());
        alerts = alerts.map((a) => (a.id === id ? after : a));
        return { value: after, undo: () => void (alerts = alerts.map((a) => (a.id === id ? before : a))) };
      });
    },
    async remove(id) {
      const index = alerts.findIndex((a) => a.id === id);
      if (index < 0) return false;
      const gone = alerts[index];
      return change(() => {
        alerts = alerts.filter((a) => a.id !== id);
        return { value: true, undo: () => void (alerts = [...alerts.slice(0, index), gone, ...alerts.slice(index)]) };
      });
    },
    subscribe(sub) {
      subscribers.add(sub);
      sub.onAlerts([...alerts]);
      return () => void subscribers.delete(sub);
    },
    telegram,
    async recordDelivery(id, triggeredAt, patch) {
      const before = alerts.find((a) => a.id === id);
      // A later firing or a re-arm changes `triggeredAt`.
      if (!before || before.triggeredAt !== triggeredAt) return;
      const after: Alert = { ...before, telegram: patch.telegram };
      if (patch.telegramError) after.telegramError = patch.telegramError;
      else delete after.telegramError;
      await change(() => {
        alerts = alerts.map((a) => (a.id === id ? after : a));
        return { value: undefined, undo: () => void (alerts = alerts.map((a) => (a.id === id ? before : a))) };
      });
    },
  };

  /** One message per firing, sent after the trigger is saved and announced; never throws. */
  const notify = async (a: Alert): Promise<void> => {
    try {
      let patch: Pick<Alert, 'telegram' | 'telegramError'>;
      if (!telegram.configured) patch = { telegram: 'off' };
      else {
        const result = await telegram.send(alertMessage(a));
        if (result.ok) {
          log(`[alerts] ${a.id} telegram sent`);
          patch = { telegram: 'sent' };
        } else {
          log(`[alerts] ${a.id} telegram failed: ${result.reason}`);
          patch = { telegram: 'failed', telegramError: result.reason };
        }
      }
      await service.recordDelivery(a.id, a.triggeredAt, patch);
    } catch (err) {
      log(`[alerts] ${a.id} telegram result not saved: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  listeners.push((a) => void notify(a));

  sweep(); // alerts that ran out while the server was down
  update();

  return {
    handle: (req, res, url) => handleAlerts(req, res, url, service, log, deps.heartbeatMs),
    service,
    onTriggered: (listener) => void listeners.push(listener),
    async stop() {
      stopped = true;
      if (expiryTimer !== null) timers.clearInterval(expiryTimer);
      expiryTimer = null;
      watch.stop();
      each(subscribers, (s) => s.onEnd());
      subscribers.clear();
      await store.flush();
    },
  };
}
