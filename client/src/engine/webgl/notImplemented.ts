/** How the chart object fails: loudly for what the engine does not do yet, and for anything after it was removed. */

/** Who a missing member waits on. */
export type Owner = '#792' | '#793' | 'not used by the app';

export const notImplemented =
  (member: string, owner: Owner) =>
  (..._args: unknown[]): never => {
    throw new Error(`${member} is not implemented yet in the WebGL engine (${owner})`);
  };

/** Every method of `api` runs `check` first. */
export function guarded<T extends object>(api: T, check: () => void): T {
  const members = api as Record<string, unknown>;
  for (const [name, member] of Object.entries(members)) {
    if (typeof member !== 'function') continue;
    members[name] = (...args: unknown[]) => {
      check();
      return (member as (...a: unknown[]) => unknown)(...args);
    };
  }
  return api;
}
