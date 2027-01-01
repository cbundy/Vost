/** How the adapter fails for what it does not do yet. Every such member says so, and none answers with a guess. */
export const notImplemented =
  (member: string) =>
  (..._args: unknown[]): never => {
    throw new Error(`${member} is not implemented yet in the Vela adapter`);
  };
