/**
 * The time range each chart shows, for readers outside the chart (the assistant's context). The chart panel
 * registers how to read its own; it is read when asked, so scrolling re-renders nothing and a range is never stale.
 */
export interface UnixRange {
  from: number;
  to: number;
}

type Read = () => { from: unknown; to: unknown } | null;

const charts = new Map<string, Read>();

/** Returns the call that drops the entry, unless another panel has since taken the chart. */
export function registerVisibleRange(chartId: string, read: Read): () => void {
  charts.set(chartId, read);
  return () => {
    if (charts.get(chartId) === read) charts.delete(chartId);
  };
}

/** Whole unix seconds; undefined when the chart is not on screen or holds no bars. */
export function visibleRange(chartId: string): UnixRange | undefined {
  const range = charts.get(chartId)?.();
  if (!range || typeof range.from !== 'number' || typeof range.to !== 'number') return undefined;
  const from = Math.floor(range.from);
  const to = Math.ceil(range.to);
  return Number.isSafeInteger(from) && Number.isSafeInteger(to) && from >= 0 ? { from, to } : undefined;
}
