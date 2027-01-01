/** How a label matches a search: the command palette's ranking, shared with the drawing tool search. */

/** 0 the label starts with the text, 1 a word of it does, 2 it contains it; null otherwise. Case-insensitive. */
export function labelScore(label: string, query: string): number | null {
  const l = label.toLowerCase();
  const q = query.toLowerCase();
  if (l.startsWith(q)) return 0;
  for (let i = l.indexOf(q); i > 0; i = l.indexOf(q, i + 1)) {
    if (!/[\p{L}\p{N}]/u.test(l[i - 1])) return 1;
  }
  return l.includes(q) ? 2 : null;
}

/** The items whose label matches, best first and then in list order; all of them with nothing typed. */
export function rankByLabel<T>(query: string, items: readonly T[], label: (item: T) => string): T[] {
  const q = query.trim();
  if (!q) return [...items];
  return items
    .flatMap((item) => {
      const s = labelScore(label(item), q);
      return s === null ? [] : [{ item, s }];
    })
    .sort((a, b) => a.s - b.s)
    .map((x) => x.item);
}
