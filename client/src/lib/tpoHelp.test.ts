import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { anchorsOf } from '../../../scripts/guide-anchors.ts';
import { TPO_HELP, tpoHelpHref, type TpoHelp } from './tpoHelp';

const anchors = anchorsOf(readFileSync(new URL('../../../docs/guide/charts.md', import.meta.url), 'utf8'));
const dialog = readFileSync(new URL('../components/TpoSettingsDialog.tsx', import.meta.url), 'utf8');
const table: Record<string, TpoHelp> = TPO_HELP;

describe('TPO help table', () => {
  it('has text for every row the dialog shows, and no other', () => {
    const used = [...dialog.matchAll(/<Row help="(\w+)"/g)].map((m) => m[1]);
    expect(used).toHaveLength(49);
    expect(Object.keys(table)).toEqual(used);
    for (const [id, e] of Object.entries(table)) expect([id, e.title.length > 0, e.text.length > 0]).toEqual([id, true, true]);
  });

  it('links every Learn more to a heading of the charts guide page', () => {
    const missing = Object.entries(table).filter(([, e]) => !anchors.has(e.anchor));
    expect(missing.map(([id, e]) => `${id} -> #${e.anchor}`)).toEqual([]);
    expect(tpoHelpHref('tpo-sessions')).toBe('/docs/charts.html#tpo-sessions');
  });
});
