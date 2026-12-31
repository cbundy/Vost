/** True for the strategy maker page: `/strategy-maker` and `/strategy-maker/` only (exact, case-sensitive). */
export function isStrategyMakerPath(pathname: string): boolean {
  return pathname === '/strategy-maker' || pathname === '/strategy-maker/';
}

/** The addresses that open the chart app on a chart engine of their own, besides `/`. */
export const ENGINE_PAGES = ['/webgl', '/webgl2', '/webgl3', '/webgl4', '/webgl5', '/webgl6', '/webgl7'] as const;
export type EnginePage = (typeof ENGINE_PAGES)[number];

/** The engine page at this path, with or without one trailing slash (exact, case-sensitive); undefined otherwise. */
export function enginePageFor(pathname: string): EnginePage | undefined {
  return ENGINE_PAGES.find((page) => pathname === page || pathname === `${page}/`);
}
