/** A short id that is unique enough for things a user or a tab makes: letters and digits, after the prefix. */
export function uid(prefix = ''): string {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}
