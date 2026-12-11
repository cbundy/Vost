import { topbarTier } from './paneSizes';

/** At this viewport width and below Undo and Redo move into the More menu (a tablet and below). */
export const UNDO_IN_MORE_MAX = 768;

/** What the OpenMarket top bar shows where, from the viewport width alone. */
export interface TopBarOmSlots {
  /** Controls on the chart toolbar row (the rest are in More). */
  toolbar: { provider: boolean; live: boolean; replay: boolean };
  /** The footer-bound group at the end of the toolbar row: what stays in the row (the connection light always does). */
  footerBound: { undo: boolean; github: boolean; help: boolean };
  /** The More menu's rows, in order. Import CSV never folds: it is in the profile menu. */
  more: { version: boolean; provider: boolean; range: boolean; live: boolean; replay: boolean; undo: boolean; github: boolean; help: boolean };
  /** More renders only when it has at least one row. */
  showMore: boolean;
}

/** The OpenMarket fold rules: the same breakpoints as Classic (`topbarTier`, `UNDO_IN_MORE_MAX`), minus the rows that moved to the nav row. */
export function topBarOmSlots(viewportW: number): TopBarOmSlots {
  const tier = topbarTier(viewportW);
  const narrow = tier === 'narrow' || tier === 'tiny';
  const undoInMore = viewportW <= UNDO_IN_MORE_MAX;
  const githubInMore = tier !== 'full';
  const helpInMore = tier === 'tiny';
  const more = {
    version: tier === 'tiny',
    provider: narrow,
    range: narrow,
    live: narrow,
    replay: narrow,
    undo: undoInMore,
    github: githubInMore,
    help: helpInMore,
  };
  return {
    toolbar: { provider: !narrow, live: !narrow, replay: !narrow },
    footerBound: { undo: !undoInMore, github: !githubInMore, help: !helpInMore },
    more,
    showMore: Object.values(more).some(Boolean),
  };
}
