import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseApiEntries } from '../adapter/apiEntries';

const OWNERS = ['#811', '#812', '#813', '#792', '#793'];

/** The entries of API.md's tables (the table of owners aside) whose owner is missing or unknown. */
function unowned(markdown: string): { entries: number; bad: string[] } {
  const entries = parseApiEntries(markdown);
  return { entries: entries.length, bad: entries.filter((e) => !OWNERS.includes(e.owner)).map((e) => e.entry) };
}

describe('API.md', () => {
  const inventory = readFileSync(new URL('./API.md', import.meta.url), 'utf8');

  it('gives every entry a known owner', () => {
    const { entries, bad } = unowned(inventory);
    expect(bad).toEqual([]);
    expect(entries).toBeGreaterThan(100);
  });

  it('has no table of entries the check would skip', () => {
    const headers = inventory.split('\n').filter((line, i, all) => line.startsWith('|') && !all[i - 1]?.startsWith('|'));
    expect(headers.filter((h) => !h.startsWith('| Entry |'))).toEqual(['| Owner | Piece of work |']);
  });

  it('catches a missing, unknown or doubled owner', () => {
    const table = ['| Entry | Owner | Note |', '|---|---|---|', '| `a` | #811 | |', '| `b` | | |', '| `c` | #999 | |', '| `d` | #811, #812 | |'];
    expect(unowned(table.join('\n'))).toEqual({ entries: 4, bad: ['`b`', '`c`', '`d`'] });
  });
});
