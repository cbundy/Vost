/** True for the strategy maker page: `/strategy-maker` and `/strategy-maker/` only (exact, case-sensitive). */
export function isStrategyMakerPath(pathname: string): boolean {
  return pathname === '/strategy-maker' || pathname === '/strategy-maker/';
}
