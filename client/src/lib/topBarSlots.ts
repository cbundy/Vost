import { topbarTier } from './paneSizes';

/** What the top bar shows where, from the viewport width alone. */
export interface TopBarOmSlots {
  /** Controls on the chart toolbar row (the rest are in More). */
  toolbar: { provider: boolean; chartType: boolean; live: boolean; replay: boolean };
  /** The More menu's rows, in order. Import CSV never folds: it is in the profile menu. */
  more: { version: boolean; provider: boolean; chartType: boolean; live: boolean; replay: boolean };
  /** More renders only when it has at least one row. */
  showMore: boolean;
}

/** The fold rules, on the breakpoints of `topbarTier`. Controls in the nav row or the footer never fold. */
export function topBarOmSlots(viewportW: number): TopBarOmSlots {
  const tier = topbarTier(viewportW);
  const narrow = tier === 'narrow' || tier === 'tiny';
  const more = {
    version: tier === 'tiny',
    provider: narrow,
    // A phone's row is too short to show it without scrolling.
    chartType: tier === 'tiny',
    live: narrow,
    replay: narrow,
  };
  return {
    toolbar: { provider: !narrow, chartType: !more.chartType, live: !narrow, replay: !narrow },
    more,
    showMore: Object.values(more).some(Boolean),
  };
}
