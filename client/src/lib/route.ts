/** True for the strategy maker page: `/strategy-maker` and `/strategy-maker/` only (exact, case-sensitive). */
export function isStrategyMakerPath(pathname: string): boolean {
  return pathname === '/strategy-maker' || pathname === '/strategy-maker/';
}

/** True for `/webgl` and `/webgl/` only (exact, case-sensitive): the chart app on the WebGL chart engine. */
export function isWebglPath(pathname: string): boolean {
  return pathname === '/webgl' || pathname === '/webgl/';
}

/** True for `/webgl2` and `/webgl2/` only (exact, case-sensitive): the chart app on the second WebGL chart engine. */
export function isWebgl2Path(pathname: string): boolean {
  return pathname === '/webgl2' || pathname === '/webgl2/';
}
