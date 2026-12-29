/** The liquidations of the Volume Footprint, kept per chart bar. The footprint's trade filter does not touch them. */
import type { OrderFlowLiquidation } from '../../../shared/orderFlow.ts';
import { barOpen, gridKey, type FootprintGrid } from './footprint';

/** Most liquidations kept; the oldest are dropped. */
export const MAX_FOOTPRINT_LIQUIDATIONS = 5000;

export interface FootprintLiquidations {
  add(liquidations: readonly OrderFlowLiquidation[]): void;
  /** Buckets the kept ones again when the grid puts them in other bars. */
  setGrid(grid: FootprintGrid): void;
  /** The liquidations of the bar opening at `barTime`, in the order they arrived. */
  bar(barTime: number): readonly OrderFlowLiquidation[];
}

const NONE: readonly OrderFlowLiquidation[] = [];

export function createFootprintLiquidations(first: FootprintGrid, max = MAX_FOOTPRINT_LIQUIDATIONS): FootprintLiquidations {
  let grid = first;
  /** All of them, oldest arrival first. */
  const kept: OrderFlowLiquidation[] = [];
  const bars = new Map<number, OrderFlowLiquidation[]>();

  const barOf = (l: OrderFlowLiquidation): number => barOpen(Math.floor(l.time / 1000), grid);
  const file = (l: OrderFlowLiquidation): void => {
    const time = barOf(l);
    const bar = bars.get(time);
    if (bar) bar.push(l);
    else bars.set(time, [l]);
  };
  /** The oldest kept one is the first of its bar. */
  const dropOldest = (): void => {
    const time = barOf(kept.shift()!);
    const bar = bars.get(time)!;
    bar.shift();
    if (bar.length === 0) bars.delete(time);
  };

  return {
    add(liquidations) {
      for (const l of liquidations) {
        kept.push(l);
        file(l);
        if (kept.length > max) dropOldest();
      }
    },
    setGrid(next) {
      const same = gridKey(next) === gridKey(grid);
      grid = next;
      if (same) return;
      bars.clear();
      kept.forEach(file);
    },
    bar: (barTime) => bars.get(barTime) ?? NONE,
  };
}
