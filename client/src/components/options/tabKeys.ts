/** The tab a key of a tab list moves to from tab `i` of `n` (arrows wrap), or undefined for any other key. */
export function tabTarget(key: string, i: number, n: number): number | undefined {
  const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: n - 1 }[key];
  return next === undefined ? undefined : (next + n) % n;
}
