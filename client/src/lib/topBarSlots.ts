import type { LookId } from '../../../shared/themes.ts';
import { topbarTier } from './paneSizes';

/** What the top bar shows where, from the viewport width and the look. */
export interface TopBarOmSlots {
  /** Controls on the chart toolbar row (the rest are in More). `undo` (with Redo) and `range` are set in Flat only. */
  toolbar: { provider: boolean; chartType: boolean; live: boolean; replay: boolean; undo?: boolean; range?: boolean };
  /** The More menu's rows, in order. Import CSV never folds: it is in the profile menu. */
  more: { version: boolean; provider: boolean; chartType: boolean; live: boolean; replay: boolean; undo?: boolean; range?: boolean };
  /** More renders only when it has at least one row. */
  showMore: boolean;
}

/**
 * The fold rules, on the breakpoints of `topbarTier`. Controls in the nav row never fold. Undo, Redo and Range are the
 * top bar's in the Flat look only: OpenMarket has them in its footer.
 */
export function topBarOmSlots(viewportW: number, look: LookId = 'openmarket'): TopBarOmSlots {
  const tier = topbarTier(viewportW);
  const phone = tier === 'tiny';
  const narrow = tier === 'narrow' || phone;
  const flat = look === 'flat';
  const more = {
    version: phone,
    provider: narrow,
    // A phone's row is too short to show it without scrolling.
    chartType: phone,
    live: narrow,
    replay: narrow,
    ...(flat ? { undo: phone, range: phone } : {}),
  };
  return {
    toolbar: { provider: !narrow, chartType: !more.chartType, live: !narrow, replay: !narrow, ...(flat ? { undo: !phone, range: !phone } : {}) },
    more,
    showMore: Object.values(more).some(Boolean),
  };
}
