import { useCallback, useEffect, type RefObject } from 'react';
import type { IChartApi } from 'lightweight-charts';
import { followsPriceRange, priceScaleChanged, publishPriceRange, type PriceRangeSync, type PriceScaleState } from '../../lib/layoutSync';
import { setPriceRange } from '../../lib/priceScaleMode';
import type { ChartStore } from '../../state/chart';
import { useStore } from '../../state/store';
import type { PriceScaleControl } from './usePriceScale';

export interface PriceScaleSync {
  /** The price scale control, with auto fit also carried to the other charts. */
  control: PriceScaleControl;
  /** Takes another chart's price scale state. */
  apply(range: PriceRangeSync): void;
  /** Sends this chart's price scale state, after the person changed it. */
  publish(): void;
}

/**
 * "Sync in layout: Price scale" for the main pane's price range. The library reports no price range changes, so the
 * chart the person works on reads its scale around each gesture and sends it when it moved. Receivers only apply, so
 * nothing echoes.
 */
export function usePriceScaleSync(
  chartApi: IChartApi | null,
  containerRef: RefObject<HTMLDivElement | null>,
  chartStore: ChartStore,
  priceScale: PriceScaleControl,
): PriceScaleSync {
  const { setAuto, refresh } = priceScale;

  const read = useCallback((): PriceScaleState | null => {
    if (!chartApi) return null;
    try {
      const scale = chartApi.priceScale('right', 0);
      const auto = scale.options().autoScale;
      const range = scale.getVisibleRange();
      return auto || range ? { auto, from: range?.from ?? 0, to: range?.to ?? 0 } : null;
    } catch {
      return null; // the chart is gone
    }
  }, [chartApi]);

  const publish = useCallback(() => {
    if (!useStore.getState().sync.priceScale) return;
    const state = read();
    if (!state) return;
    const { id, providerId, symbol, priceScaleMode } = chartStore.getState();
    publishPriceRange(id, { providerId, symbol, mode: priceScaleMode, ...state });
  }, [read, chartStore]);

  const apply = useCallback(
    (range: PriceRangeSync) => {
      if (!chartApi || !useStore.getState().sync.priceScale || !followsPriceRange(range, chartStore.getState())) return;
      try {
        const scale = chartApi.priceScale('right', 0);
        if (range.auto) scale.setAutoScale(true);
        else setPriceRange(scale, range.from, range.to);
      } catch {
        return; // no data to place the range on yet
      }
      refresh();
    },
    [chartApi, chartStore, refresh],
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!chartApi || !el) return;
    const frames = new Set<number>();
    let held: PriceScaleState | null = null;
    /** Compares the scale once the chart has handled the event. */
    const publishIfChanged = (before: PriceScaleState | null) => {
      if (!before) return;
      const frame = requestAnimationFrame(() => {
        frames.delete(frame);
        const after = read();
        if (after && priceScaleChanged(before, after)) publish();
      });
      frames.add(frame);
    };
    const onDown = () => {
      held = read();
    };
    // On the window: a drag of the scale may end outside the chart.
    const onUp = () => {
      publishIfChanged(held);
      held = null;
    };
    const onWheel = () => publishIfChanged(read());
    // Capture: before the chart acts on the event.
    el.addEventListener('pointerdown', onDown, true);
    el.addEventListener('wheel', onWheel, { capture: true, passive: true });
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
    return () => {
      el.removeEventListener('pointerdown', onDown, true);
      el.removeEventListener('wheel', onWheel, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onUp, true);
      for (const f of frames) cancelAnimationFrame(f);
    };
  }, [chartApi, containerRef, read, publish]);

  const setAutoAndPublish = useCallback(
    (on: boolean) => {
      setAuto(on);
      publish();
    },
    [setAuto, publish],
  );

  return { control: { ...priceScale, setAuto: setAutoAndPublish }, apply, publish };
}
