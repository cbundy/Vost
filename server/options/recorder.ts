/**
 * The options recorder: on every 5-minute boundary it writes each currency's
 * gamma exposure by strike, 30-day ATM IV and 25 delta risk reversal to the options history store, and prunes what is
 * too old. It reads through the cache `/api/options` answers from, so a tick
 * and a panel's poll share one set of Deribit calls. Deribit has no history:
 * a time the server was down or a tick failed stays a gap. Nothing here
 * throws into the server.
 */
import { OPTIONS_CURRENCIES, type OptionsCurrency, type OptionsSnapshot } from '../../shared/options.ts';
import { atmIv30, riskReversal30 } from '../../shared/optionsVol.ts';
import { realTimers, type Timers } from '../live/socket.ts';
import type { FetchFn, UpstreamContext } from '../providers/upstream.ts';
import type { OptionsCache } from './cache.ts';
import type { OptionsHistoryStore } from './historyStore.ts';
import type { OptionsRecordConfig } from './recordConfig.ts';
import { loadOptionsSnapshot } from './snapshot.ts';
import type { TradeWindow } from './tradeWindow.ts';

export const OPTIONS_RECORD_MS = 300_000;

export interface OptionsRecorderDeps {
  config: OptionsRecordConfig;
  store: OptionsHistoryStore;
  /** The cache of `/api/options`. */
  options: OptionsCache;
  /** The trade window of `/api/options`. */
  tradeWindow: TradeWindow;
  /** The fetch of user traffic. */
  fetch?: FetchFn;
  load?: (currency: OptionsCurrency, ctx: UpstreamContext, tradeWindow: TradeWindow) => Promise<OptionsSnapshot>;
  timers?: Pick<Timers, 'setTimeout' | 'clearTimeout'>;
  now?: () => number;
  log?: (line: string) => void;
}

export interface OptionsRecorder {
  /** Waits for the next boundary. Does nothing when recording or the store is off. */
  start(): void;
  stop(): void;
}

export function createOptionsRecorder(deps: OptionsRecorderDeps): OptionsRecorder {
  const { config, store, options } = deps;
  const load = deps.load ?? loadOptionsSnapshot;
  const timers = deps.timers ?? realTimers;
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((line: string) => console.log(line));
  let timer: unknown;
  let running = false;

  const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err));

  async function record(currency: OptionsCurrency, time: number): Promise<void> {
    try {
      const { spot, summary, instruments, asOf } = await options.get(currency, () => load(currency, { fetch: deps.fetch }, deps.tradeWindow));
      if (!running) return;
      store.upsert(currency, {
        time,
        spot,
        total: summary.totalGex,
        above: summary.aboveSpot,
        below: summary.belowSpot,
        strikes: summary.gexByStrike.map((r): [number, number] => [r.strike, r.net]),
        atmIv: atmIv30(instruments, asOf),
        rr25: riskReversal30(instruments, asOf),
      });
    } catch (err) {
      log(`[options-recorder] ${currency} skipped: ${reason(err)}`);
    }
  }

  /** `time` is the boundary (unix seconds) the tick records. */
  function tick(time: number): void {
    try {
      store.prune(time - config.days * 86_400);
    } catch (err) {
      log(`[options-recorder] prune failed: ${reason(err)}`);
    }
    for (const currency of OPTIONS_CURRENCIES) void record(currency, time);
  }

  function schedule(at: number): void {
    timer = timers.setTimeout(() => {
      // A timer may fire a little early by the clock: wait out the rest, or the row would get the time before.
      if (now() < at) return schedule(at);
      const boundary = Math.floor(now() / OPTIONS_RECORD_MS) * OPTIONS_RECORD_MS;
      schedule(boundary + OPTIONS_RECORD_MS);
      tick(boundary / 1000);
    }, at - now());
  }

  return {
    start() {
      if (running || !config.on || !store.on) return;
      running = true;
      schedule((Math.floor(now() / OPTIONS_RECORD_MS) + 1) * OPTIONS_RECORD_MS);
    },
    stop() {
      running = false;
      timers.clearTimeout(timer);
    },
  };
}
