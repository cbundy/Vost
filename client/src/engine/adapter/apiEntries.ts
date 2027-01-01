/** The chart inventory, `webgl/API.md`: every row of its `| Entry |` tables. */
import { readFileSync } from 'node:fs';
import path from 'node:path';

export interface ApiEntry {
  /** The `##` heading above the table. */
  section: string;
  entry: string;
  owner: string;
}

export function parseApiEntries(markdown: string): ApiEntry[] {
  const entries: ApiEntry[] = [];
  let section = '';
  let inEntryTable = false;
  for (const line of markdown.split('\n')) {
    if (line.startsWith('## ')) section = line.slice(3).trim();
    if (!line.startsWith('|')) {
      inEntryTable = false;
      continue;
    }
    const [entry, owner = ''] = line.split('|').slice(1, -1).map((cell) => cell.trim());
    if (entry === 'Entry') inEntryTable = true;
    else if (inEntryTable && !/^-+$/.test(entry)) entries.push({ section, entry, owner });
  }
  return entries;
}

/**
 * What names each entry in `provides`, in the suite's probes and in its test titles: the entry's own text, with its
 * section before it (`Series: \`applyOptions\``) where several sections have a row of that text.
 */
export function entryKeys(entries: readonly ApiEntry[]): string[] {
  const shared = new Set(entries.filter((a, i) => entries.findIndex((b) => b.entry === a.entry) !== i).map((a) => a.entry));
  return entries.map(({ section, entry }) => (shared.has(entry) ? `${section}: ${entry}` : entry));
}

export function readApiInventory(): ApiEntry[] {
  return parseApiEntries(readFileSync(path.join(import.meta.dirname, '..', 'webgl', 'API.md'), 'utf8'));
}
