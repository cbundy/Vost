/**
 * The charts of the layout tabs that are not on screen, kept for the session so that a tab comes back as it was left:
 * the same chart stores with their bars, parked (no stream, no Pine runs). Never persisted.
 */
import * as sl from '../lib/savedLayouts';
import type { LayoutRecord } from '../lib/layouts';
import type { ChartStore } from './chart';
import type { AppState } from './store';

/** At most this many tabs stay parked; leaving one more drops the least recently shown. */
export const PARKED_LAYOUTS_MAX = 8;

/** The app state that belongs to the layout on screen. */
export type ParkedFields = Pick<AppState, 'charts' | 'chartOrder' | 'activeChartId' | 'arrangementId' | 'layoutSizes' | 'sync' | 'look'>;

export function createParkedLayouts() {
  /** By layout id, the least recently shown first. */
  const kept = new Map<string, { fields: ParkedFields; snapshot: LayoutRecord }>();

  const clear = (fields: ParkedFields) => {
    for (const chart of Object.values(fields.charts)) chart.getState().clearData();
  };

  function drop(id: string): void {
    const entry = kept.get(id);
    if (!entry) return;
    kept.delete(id);
    clear(entry.fields);
  }

  return {
    /** Parks the charts of the layout being left; `snapshot` is what they held. */
    park(id: string, fields: ParkedFields, snapshot: LayoutRecord): void {
      drop(id);
      for (const chart of Object.values(fields.charts)) chart.getState().park();
      kept.set(id, { fields, snapshot });
      while (kept.size > PARKED_LAYOUTS_MAX) drop(kept.keys().next().value!);
    },
    /** The parked charts of a saved layout, to put back on screen; null when there are none or the saved one differs. */
    take(saved: sl.SavedLayout): ParkedFields | null {
      const entry = kept.get(saved.id);
      if (!entry) return null;
      if (sl.isDirty(saved, entry.snapshot)) {
        drop(saved.id);
        return null;
      }
      kept.delete(saved.id);
      return entry.fields;
    },
    drop,
    clearAll(): void {
      for (const id of [...kept.keys()]) drop(id);
    },
    /** Every parked chart. */
    charts(): ChartStore[] {
      return [...kept.values()].flatMap((e) => Object.values(e.fields.charts));
    },
  };
}
