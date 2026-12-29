/**
 * The Paper account service: the stored account, the price watch over the
 * markets of its open orders and positions, and the HTTP route.
 * `createTrading` loads the file, starts watching and returns the handler
 * `server/main.ts` mounts at `/api/trading`. Nothing is sent to any exchange.
 */
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { OrderOrigin, PaperOrder, TradeSettings, TradingSnapshot, TradingState } from '../../shared/trading.ts';
import { createPriceWatch, type Market } from '../live/priceWatch.ts';
import type { Relay } from '../live/relay.ts';
import { realTimers, type Timers } from '../live/socket.ts';
import { adapters as defaultAdapters } from '../providers/index.ts';
import { createSymbolCache } from '../providers/symbolCache.ts';
import type { AdapterContext, ProviderAdapter } from '../providers/types.ts';
import * as model from './model.ts';
import { handleTrading } from './route.ts';
import { createTradingStore, type TradingStore } from './store.ts';

export { isTradingPath } from './route.ts';

/** Price-only changes reach the streams at most this often. */
export const PRICE_EVENT_MS = 1000;

export interface TradingSubscriber {
  onState(state: TradingSnapshot): void;
  onEnd(): void;
}

/** Every action takes a raw request body and validates it. `origin` is for agents only: the REST route never passes it. */
export interface TradingService {
  state(): TradingSnapshot;
  readonly writable: boolean;
  /** The daily agent limit and what is used of it today. */
  agentLimit(): ReturnType<typeof model.agentLimit>;
  /** A refused order is returned (and kept) with status `rejected` and its reason. */
  place(body: unknown, origin?: OrderOrigin): Promise<PaperOrder>;
  modify(id: string, body: unknown, origin?: OrderOrigin): Promise<PaperOrder>;
  cancel(id: string): Promise<PaperOrder>;
  /** Returns how many orders were cancelled. */
  cancelAll(body: unknown): Promise<number>;
  flatten(body: unknown, origin?: OrderOrigin): Promise<PaperOrder>;
  reverse(body: unknown): Promise<PaperOrder>;
  reset(body: unknown): Promise<TradingSnapshot>;
  saveSettings(body: unknown): Promise<TradeSettings>;
  /** Stream listener, told the state at once; returns the function that removes it. */
  subscribe(sub: TradingSubscriber): () => void;
}

export interface TradingDeps {
  dataDir: string;
  /** Seconds between polls of providers without a live feed. */
  pollSeconds?: number;
  relay: Relay;
  adapters?: ReadonlyMap<string, ProviderAdapter>;
  ctx?: () => AdapterContext;
  timers?: Timers;
  now?: () => number;
  log?: (line: string) => void;
  store?: TradingStore;
  heartbeatMs?: number;
}

export interface Trading {
  handle(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void>;
  service: TradingService;
  /** Stops watching, ends the streams and writes held price changes. */
  stop(): Promise<void>;
}

export class StoreError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause));
    this.name = 'StoreError';
  }
}

const keyOf = (m: Market): string => `${m.provider}|${m.symbol}`;

export async function createTrading(deps: TradingDeps): Promise<Trading> {
  const store = deps.store ?? createTradingStore({ dir: deps.dataDir, now: deps.now, log: deps.log });
  return tradingOver(deps, store, await store.load());
}

/** The service over an account that is already loaded from `store`. */
export function tradingOver(deps: Omit<TradingDeps, 'store'>, store: TradingStore, loaded: TradingState): Trading {
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((line: string) => console.log(line));
  const timers = deps.timers ?? realTimers;
  const adapters = deps.adapters ?? defaultAdapters;
  const subscribers = new Set<TradingSubscriber>();
  /** The latest price of each market seen since start. */
  const quotes = new Map<string, model.Quote>();
  const symbols = createSymbolCache();

  let state = loaded;
  if (!store.writable) log(`[trading] data dir ${deps.dataDir} is not writable: the Paper account can be read but not changed (check VOST_DATA_DIR)`);

  const env = (): model.Env => ({ now: now(), newId: randomUUID });
  const snapshot = (): TradingSnapshot => ({ ...state, writable: store.writable });

  let priceTimer: unknown = null;
  const announce = (): void => {
    if (priceTimer !== null) timers.clearTimeout(priceTimer);
    priceTimer = null;
    for (const s of [...subscribers]) {
      try {
        s.onState(snapshot());
      } catch (err) {
        log(`[trading] listener failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  };
  const announceSoon = (): void => {
    if (priceTimer === null && subscribers.size > 0) priceTimer = timers.setTimeout(announce, PRICE_EVENT_MS);
  };

  const targets = (): Market[] =>
    [...state.orders.filter((o) => o.status === 'open'), ...state.positions.filter((p) => p.quantity !== 0)].filter((m) => adapters.has(m.provider));

  /** While an action is being saved, prices wait here so that neither overwrites the other. */
  let saving = false;
  let waiting: Array<[Market, number]> = [];

  const applyPrice = (market: Market, price: number): void => {
    const result = store.writable ? model.onPrice(state, market, price, env()) : model.markPrice(state, market, price, now());
    state = result.state;
    if (result.changed === 'price') {
      store.saveLazy(state);
      announceSoon();
    } else if (result.changed === 'orders') {
      void store.save(state).catch((err) => log(`[trading] could not save a fill: ${(err as Error).message}`));
      announce();
      watch.sync();
    }
  };

  const seePrice = (market: Market, price: number): void => {
    if (!Number.isFinite(price) || price <= 0) return;
    quotes.set(keyOf(market), { price, time: now() });
    if (saving) waiting.push([market, price]);
    else applyPrice(market, price);
  };

  const watch = createPriceWatch({
    relay: deps.relay,
    adapters,
    ctx: deps.ctx ?? (() => ({ symbols })),
    timers,
    pollSeconds: deps.pollSeconds,
    log,
    tag: 'trading',
    targets,
    onPrice: (provider, symbol, price) => seePrice({ provider, symbol }, price),
  });

  /** One on-demand fetch when the market has no fresh price. */
  const freshen = async (market: Market): Promise<void> => {
    const quote = quotes.get(keyOf(market));
    if (!adapters.has(market.provider) || (quote && now() - quote.time <= model.FRESH_MS)) return;
    const price = await watch.refresh(market.provider, market.symbol);
    if (price !== null) seePrice(market, price);
  };

  const orderEnv = (market: Market, origin?: OrderOrigin): model.OrderEnv => ({ ...env(), quote: quotes.get(keyOf(market)) ?? null, ...(origin ? { origin } : {}) });

  const assertWritable = (): void => {
    if (!store.writable) throw new StoreError('the data folder is not writable');
  };

  let queue: Promise<unknown> = Promise.resolve();
  /** Runs changes one at a time; the account only changes once the file holds the change. */
  const change = <T>(apply: () => { state: model.OrderResult['state']; value: T }): Promise<T> => {
    const run = async (): Promise<T> => {
      assertWritable();
      const next = apply();
      if (next.state === state) return next.value;
      saving = true;
      try {
        await store.save(next.state);
        state = next.state;
      } catch (err) {
        throw new StoreError(err);
      } finally {
        saving = false;
        const held = waiting;
        waiting = [];
        for (const [market, price] of held) applyPrice(market, price);
      }
      announce();
      watch.sync();
      return next.value;
    };
    const result = queue.then(run);
    queue = result.catch(() => undefined);
    return result;
  };

  const ordered = (result: model.OrderResult): { state: model.OrderResult['state']; value: PaperOrder } => ({ state: result.state, value: result.order });

  /** Flatten and reverse. */
  const onPosition = async (body: unknown, action: typeof model.flatten, origin?: OrderOrigin): Promise<PaperOrder> => {
    const request = model.parsePositionRequest(body);
    assertWritable();
    await freshen(request);
    return change(() => ordered(action(state, request, orderEnv(request, origin))));
  };

  const service: TradingService = {
    state: snapshot,
    get writable() {
      return store.writable;
    },
    agentLimit: () => model.agentLimit(state, now()),
    async place(body, origin) {
      const input = model.parseOrderInput(body);
      assertWritable();
      await freshen(input);
      return change(() => ordered(model.placeOrder(state, input, adapters.has(input.provider), orderEnv(input, origin))));
    },
    async modify(id, body, origin) {
      const edit = model.parseOrderEdit(body);
      assertWritable();
      await freshen(model.openOrder(state, id));
      return change(() => ordered(model.modifyOrder(state, id, edit, orderEnv(model.openOrder(state, id), origin))));
    },
    cancel: (id) => change(() => ordered(model.cancelOrder(state, id, env()))),
    async cancelAll(body) {
      const { provider, symbol } = model.record(body);
      const filter = {
        provider: typeof provider === 'string' ? provider : undefined,
        symbol: typeof symbol === 'string' ? symbol.trim().toUpperCase() : undefined,
      };
      // A filter that was sent but cannot be read must not widen to "everything".
      if ((provider !== undefined && !filter.provider) || (symbol !== undefined && !filter.symbol)) throw new model.InputError('provider and symbol must be non-empty strings');
      return change(() => {
        const result = model.cancelAll(state, filter, env());
        return { state: result.state, value: result.cancelled };
      });
    },
    flatten: (body, origin) => onPosition(body, model.flatten, origin),
    reverse: (body) => onPosition(body, model.reverse),
    async reset(body) {
      const balance = model.parseStartingBalance(body);
      await change(() => ({ state: model.reset(state, balance), value: undefined }));
      return snapshot();
    },
    saveSettings: (body) =>
      change(() => {
        const settings = model.parseSettings(body, state.settings);
        return { state: { ...state, settings }, value: settings };
      }),
    subscribe(sub) {
      subscribers.add(sub);
      sub.onState(snapshot());
      return () => void subscribers.delete(sub);
    },
  };

  watch.sync();

  return {
    handle: (req, res, url) => handleTrading(req, res, url, service, log, deps.heartbeatMs),
    service,
    async stop() {
      watch.stop();
      if (priceTimer !== null) timers.clearTimeout(priceTimer);
      priceTimer = null;
      for (const s of [...subscribers]) s.onEnd();
      subscribers.clear();
      await queue;
      await store.flush();
    },
  };
}
