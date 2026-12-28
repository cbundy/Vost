/**
 * From this many bars on, loading and showing a set of bars takes long enough to notice: the page paints its progress
 * first, and the chart takes the bars in a task of its own.
 */
export const LARGE_DATA_BARS = 5000;

/** Resolves in a later task, so the work before and after it does not add up in one. */
export const nextTask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** How long to wait for a frame that does not come (a tab hidden meanwhile) before carrying on. */
const NO_FRAME_MS = 100;

/**
 * Resolves once the page has had a chance to paint what changed just before, so work that holds the page starts after
 * its progress is on screen. Resolves at once where nothing paints (a hidden tab, no DOM).
 */
export function afterPaint(): Promise<void> {
  if (typeof requestAnimationFrame !== 'function' || typeof document === 'undefined' || document.hidden) return Promise.resolve();
  return new Promise((resolve) => {
    const fallback = setTimeout(resolve, NO_FRAME_MS);
    // The frame callback runs before the paint; a timer set in it runs after.
    requestAnimationFrame(() => {
      clearTimeout(fallback);
      setTimeout(resolve, 0);
    });
  });
}
