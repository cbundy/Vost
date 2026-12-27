/** The text of the perpetual futures line under a chart's legend. */

/** A funding rate (a fraction) as a percentage with 4 decimals: 0.000047 is "0.0047%". */
export function fmtFunding(rate: number): string {
  const text = (rate * 100).toFixed(4);
  return `${Number(text) === 0 ? '0.0000' : text}%`;
}

/** The colour of a rate as shown: positive, negative, or none for one that reads zero. */
export function fundingClass(rate: number): '' | 'pos' | 'neg' {
  const shown = Number((rate * 100).toFixed(4));
  return shown > 0 ? 'pos' : shown < 0 ? 'neg' : '';
}

/** Time left until `nextMs`: "2h 14m" from one hour up, "59m 59s" below, "now" once it has passed. */
export function fmtFundingCountdown(nextMs: number, nowMs: number): string {
  const left = Math.ceil((nextMs - nowMs) / 1000);
  if (left <= 0) return 'now';
  const minutes = Math.floor(left / 60);
  return left >= 3600 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m ${left % 60}s`;
}
