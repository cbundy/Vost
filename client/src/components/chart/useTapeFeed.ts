/** The Tape view's trade feed: one market's trades and the one-second bars folded from them. */
import { useEffect, useRef, useState } from 'react';
import type { OrderFlowTrade } from '../../../../shared/orderFlow.ts';
import { MAX_TRADES, subscribeOrderFlow } from '../../lib/orderFlow';
import type { LiveStatus } from '../../lib/providers/http';
import { TapeBars } from '../../lib/tapeBars';

/** How often the clock is looked at, for the seconds without a trade. */
const CLOCK_MS = 200;
export const WAITING = 'Waiting for trades';

export interface TapeFeed {
  bars: TapeBars;
  /** Ascending by time; none older than the first bar. */
  trades: OrderFlowTrade[];
  /** Changes whenever `trades` does. */
  version: number;
  stop(): void;
}

/**
 * Keeps one market's tape until stopped. `onNote` is told what stands in the way whenever that changes, `onData`
 * whenever the bars or trades do.
 */
export function openTapeFeed(
  providerId: string,
  symbol: string,
  on: { onNote(note: string | null): void; onData(): void },
  subscribe: typeof subscribeOrderFlow = subscribeOrderFlow,
): TapeFeed {
  const bars = new TapeBars();
  let status: { status: LiveStatus; detail?: string } | null = null;
  let stopped = false;
  let said: string | null | undefined;
  /** How far the exchange's clock is from this one, judged by the newest trade that arrived soonest. */
  let offset = -Infinity;

  const interrupted = () => status?.status === 'reconnecting' || status?.status === 'error';
  const say = (): void => {
    const note = interrupted() ? (status!.detail ?? 'Reconnecting') : bars.bars.length ? null : WAITING;
    if (note === said) return;
    said = note;
    on.onNote(note);
  };

  const feed: TapeFeed = {
    bars,
    trades: [],
    version: 0,
    stop() {
      stopped = true;
      clearInterval(clock);
      handle.stop();
    },
  };

  const add = (batch: readonly OrderFlowTrade[]): void => {
    const { trades } = feed;
    let newest = -Infinity;
    for (const trade of batch) {
      if (!bars.add(trade)) continue;
      newest = Math.max(newest, trade.time);
      let at = trades.length;
      while (at > 0 && trades[at - 1].time > trade.time) at--;
      if (at === trades.length) trades.push(trade);
      else trades.splice(at, 0, trade);
    }
    if (newest === -Infinity) return;
    offset = Math.max(offset, newest - Date.now());
    const from = bars.bars[0].time * 1000;
    let drop = Math.max(0, trades.length - MAX_TRADES);
    while (drop < trades.length && trades[drop].time < from) drop++;
    if (drop > 0) trades.splice(0, drop);
    feed.version++;
    on.onData();
    say();
  };

  const handle = subscribe(providerId, symbol, {
    onStatus: (next, detail) => {
      if (stopped) return;
      status = { status: next, detail };
      say();
    },
    onTrades: (batch) => {
      if (!stopped) add(batch);
    },
  });
  say();
  const clock = setInterval(() => {
    // While the feed is interrupted nothing is known about the seconds that pass.
    if (interrupted()) return;
    const length = bars.bars.length;
    const last = bars.bars.at(-1)?.time;
    bars.advance(Math.floor((Date.now() + offset) / 1000));
    if (bars.bars.length !== length || bars.bars.at(-1)?.time !== last) on.onData();
  }, CLOCK_MS);
  return feed;
}

/** The feed of the market for as long as the component is mounted on it, and its note. */
export function useTapeFeed(providerId: string, symbol: string, onData: () => void) {
  const feed = useRef<TapeFeed | null>(null);
  const [note, setNote] = useState<string | null>(WAITING);
  const data = useRef(onData);
  data.current = onData;
  useEffect(() => {
    setNote(WAITING);
    const opened = openTapeFeed(providerId, symbol, { onNote: setNote, onData: () => data.current() });
    feed.current = opened;
    data.current();
    return () => {
      opened.stop();
      feed.current = null;
    };
  }, [providerId, symbol]);
  return { feed, note };
}
