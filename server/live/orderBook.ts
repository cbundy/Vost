/** A price-level order book: pure data, no I/O. */
import type { BookLevel } from '../../shared/orderFlow.ts';

export interface OrderBook {
  /** Replaces the whole book. */
  snapshot(bids: readonly BookLevel[], asks: readonly BookLevel[]): void;
  /** Sets the size of each level; size 0 removes it. */
  apply(bids: readonly BookLevel[], asks: readonly BookLevel[]): void;
  clear(): void;
  /** At most `n` levels per side, best first. */
  top(n: number): { bids: BookLevel[]; asks: BookLevel[] };
}

export function createOrderBook(): OrderBook {
  const bids = new Map<number, number>();
  const asks = new Map<number, number>();

  const set = (side: Map<number, number>, levels: readonly BookLevel[]): void => {
    for (const [price, size] of levels) {
      if (size > 0) side.set(price, size);
      else side.delete(price);
    }
  };
  const best = (side: Map<number, number>, direction: 1 | -1, n: number): BookLevel[] =>
    [...side.keys()]
      .sort((a, b) => (a - b) * direction)
      .slice(0, n)
      .map((price) => [price, side.get(price)!]);

  const clear = (): void => {
    bids.clear();
    asks.clear();
  };

  return {
    snapshot(b, a) {
      clear();
      set(bids, b);
      set(asks, a);
    },
    apply(b, a) {
      set(bids, b);
      set(asks, a);
    },
    clear,
    top: (n) => ({ bids: best(bids, -1, n), asks: best(asks, 1, n) }),
  };
}
