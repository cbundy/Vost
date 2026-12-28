/**
 * One-click trading's armed state, for this browser only (never sent to the server). Armed, it stays so
 *
 * - for up to 180 days across visits when "Keep the trading key on this browser" is on, else for this page only;
 * - until "Pause one-click after" minutes pass with no activity in any tab, time with Vost closed included.
 *
 * Tabs share their activity through localStorage. Its record holds when the current unbroken run of activity
 * began, so that any tab's first input after a pause ends what was armed before it. The keys are not `vost.*`,
 * which the one-time migration of `storage.ts` moves to the server.
 */
import type { TradeSettings } from '../../../shared/trading.ts';
import { useTrading } from '../state/trading';

export const ARMED_KEY = 'vost-oneclick:armed';
export const ACTIVITY_KEY = 'vost-oneclick:activity';
export const KEEP_MS = 180 * 24 * 60 * 60 * 1000;
/** Input more often than this is not written again. */
export const ACTIVITY_STEP_MS = 1000;
const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const;

export type OneClickSettings = Pick<TradeSettings, 'keepTradingKey' | 'pauseOneClickMinutes'>;

export interface OneClickDeps {
  /** The saved settings; null until they are known, and nothing counts as armed till then. */
  settings: () => OneClickSettings | null;
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  /** Where input and other tabs' `storage` events arrive: the window. */
  events: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  now?: () => number;
}

export interface OneClick {
  arm(): void;
  disarm(): void;
  isArmed(): boolean;
  /** Looks again after the settings changed. */
  refresh(): void;
  /** Told whenever the armed state turns. */
  subscribe(listener: (armed: boolean) => void): () => void;
  stop(): void;
}

interface Activity {
  /** The latest input in any tab. */
  at: number;
  /** When the run of input without a pause began. */
  since: number;
}

export function createOneClick({ settings, storage, events, now = Date.now }: OneClickDeps): OneClick {
  /** When this page armed; all there is when the key is not kept. */
  let here: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let told = false;
  const listeners = new Set<(armed: boolean) => void>();

  const read = <T>(key: string): T | null => {
    try {
      return JSON.parse(storage.getItem(key) ?? 'null') as T | null;
    } catch {
      return null;
    }
  };
  const write = (key: string, value: unknown): void => {
    try {
      if (value === null) storage.removeItem(key);
      else storage.setItem(key, JSON.stringify(value));
    } catch {
      // Storage refused (private mode, full): armed for this page only.
    }
  };

  /** When the armed state would be lost without input, or null when it is not armed. */
  const armedUntil = (): number | null => {
    const known = settings();
    if (!known) return null;
    const keep = known.keepTradingKey;
    if (!keep && read(ARMED_KEY) !== null) write(ARMED_KEY, null);
    const armedAt = keep ? read<number>(ARMED_KEY) : here;
    const activity = read<Activity>(ACTIVITY_KEY);
    if (armedAt === null || !activity || armedAt < activity.since) return null;
    const until = Math.min(activity.at + known.pauseOneClickMinutes * 60_000, keep ? armedAt + KEEP_MS : Infinity);
    return now() < until ? until : null;
  };
  const isArmed = (): boolean => armedUntil() !== null;

  /** Tells the listeners of a turn, and wakes when the pause would be reached. */
  const check = (): void => {
    clearTimeout(timer);
    const until = armedUntil();
    const armed = until !== null;
    // A timer holds at most 2^31 ms; a longer wait just looks again on the way.
    if (until !== null) timer = setTimeout(check, Math.min(until - now(), 2 ** 31 - 1));
    if (armed !== told) {
      told = armed;
      for (const l of [...listeners]) l(armed);
    }
  };

  const touch = (): void => {
    const known = settings();
    if (!known) return;
    const t = now();
    const last = read<Activity>(ACTIVITY_KEY);
    if (last && t - last.at < ACTIVITY_STEP_MS && t >= last.at) return;
    const paused = !last || t - last.at >= known.pauseOneClickMinutes * 60_000;
    write(ACTIVITY_KEY, { at: t, since: paused ? t : last.since } satisfies Activity);
    check();
  };

  const onStorage = (e: Event): void => {
    const { key } = e as StorageEvent;
    if (key === null || key === ARMED_KEY || key === ACTIVITY_KEY) check();
  };

  for (const type of ACTIVITY_EVENTS) events.addEventListener(type, touch, { capture: true, passive: true });
  events.addEventListener('storage', onStorage);
  check();

  return {
    arm() {
      const known = settings();
      if (!known) return;
      touch();
      here = now();
      write(ARMED_KEY, known.keepTradingKey ? here : null);
      check();
    },
    disarm() {
      here = null;
      write(ARMED_KEY, null);
      check();
    },
    isArmed,
    refresh: check,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    stop() {
      clearTimeout(timer);
      for (const type of ACTIVITY_EVENTS) events.removeEventListener(type, touch, { capture: true });
      events.removeEventListener('storage', onStorage);
      listeners.clear();
    },
  };
}

let page: OneClick | null = null;

/** This page's one-click state, following the saved trade settings. The app creates it at start, so that input in every tab counts. */
export function oneClick(): OneClick {
  if (!page) {
    const made = createOneClick({
      settings: () => useTrading.getState().snapshot?.settings ?? null,
      storage: window.localStorage,
      events: window,
    });
    useTrading.subscribe((state, before) => {
      if (state.snapshot?.settings !== before.snapshot?.settings) made.refresh();
    });
    page = made;
  }
  return page;
}
