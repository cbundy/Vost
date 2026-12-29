/** The value area of a price profile: the rows around its point of control holding a share of its volume. */

/**
 * The value area of `totals` (one row's volume each, lowest price first) around row `poc`, as the indices of its lowest
 * and highest rows. From the point of control, the larger neighbour joins until `pct` percent of the volume is in; on a
 * tie the lower one, as the point of control does. At 100 percent it is every row.
 */
export function valueAreaRows(totals: readonly number[], poc: number, pct: number): { low: number; high: number } {
  const n = totals.length;
  if (pct >= 100) return { low: 0, high: n - 1 };
  const total = totals.reduce((sum, v) => sum + v, 0);
  const target = (total * pct) / 100;
  let low = poc;
  let high = poc;
  let acc = totals[poc];
  while (acc < target - total * 1e-12 && (low > 0 || high < n - 1)) {
    const above = high < n - 1 ? totals[high + 1] : -1;
    const below = low > 0 ? totals[low - 1] : -1;
    if (below >= above) acc += totals[--low];
    else acc += totals[++high];
  }
  return { low, high };
}
