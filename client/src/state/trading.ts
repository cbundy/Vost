/**
 * Paper account store: one same-origin EventSource on `/api/trading/events`,
 * whose every `state` event replaces the snapshot whole. The event source and
 * timers are injectable so it runs in node tests.
 */
import { create } from 'zustand';
import type { TradingSnapshot } from '../../../shared/trading.ts';
import { RETRY_MAX_MS, RETRY_MIN_MS, type SourceLike } from './alerts';

export const TRADING_EVENTS_URL = '/api/trading/events';
export const UNAVAILABLE = 'Trading is unavailable: could not reach the Vost server';

export interface TradingDeps {
  eventSource?: (url: string) => SourceLike;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (handle: unknown) => void;
}

interface TradingStore {
  /** null until the first one arrives; kept while the stream is down. */
  snapshot: TradingSnapshot | null;
  /** The stream is open. */
  connected: boolean;
  /** Why the account cannot be followed, or null. */
  error: string | null;
  /** The size preset picked on the DOM ladder, kept for this page. */
  ladderPreset: number;
  setLadderPreset(index: number): void;
  start(deps?: TradingDeps): void;
  stop(): void;
  /** Puts a snapshot from an API reply in place; the next stream event replaces it. */
  replace(snapshot: TradingSnapshot): void;
}

const CLOSED = 2;
let stopFn: (() => void) | null = null;

export const useTrading = create<TradingStore>((set, get) => ({
  snapshot: null,
  connected: false,
  error: null,
  ladderPreset: 0,

  setLadderPreset(ladderPreset) {
    set({ ladderPreset });
  },

  start(deps = {}) {
    get().stop();
    const makeSource = deps.eventSource ?? ((url: string) => new EventSource(url) as unknown as SourceLike);
    const later = deps.setTimeout ?? ((fn, ms) => setTimeout(fn, ms));
    const cancel = deps.clearTimeout ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));

    let stopped = false;
    let source: SourceLike | null = null;
    let timer: unknown;
    let delay = RETRY_MIN_MS;

    const open = (): void => {
      timer = undefined;
      if (stopped) return;
      const src = makeSource(TRADING_EVENTS_URL);
      source = src;
      src.onopen = () => {
        if (stopped || source !== src) return;
        delay = RETRY_MIN_MS;
        set({ connected: true, error: null });
      };
      src.addEventListener('state', (ev) => {
        if (stopped || source !== src) return;
        let data: TradingSnapshot;
        try {
          data = JSON.parse(String((ev as MessageEvent).data)) as TradingSnapshot;
        } catch {
          return;
        }
        if (!data || !data.account || !Array.isArray(data.orders)) return;
        set({ snapshot: data });
      });
      src.onerror = () => {
        if (stopped || source !== src) return;
        set({ connected: false, error: UNAVAILABLE });
        if (src.readyState === CLOSED) {
          // The browser gave up: reopen with a growing pause. While CONNECTING it retries by itself.
          src.close();
          timer = later(open, delay);
          delay = Math.min(delay * 2, RETRY_MAX_MS);
        }
      };
    };

    open();
    stopFn = () => {
      stopped = true;
      if (timer !== undefined) cancel(timer);
      timer = undefined;
      source?.close();
      source = null;
      set({ connected: false, error: null });
    };
  },

  stop() {
    stopFn?.();
    stopFn = null;
  },

  replace(snapshot) {
    set({ snapshot });
  },
}));
