import { describe, expect, it } from 'vitest';
import { SIDE_SECTIONS } from '../components/sideSections';
import { panelGroups } from './panelGroups';

const ids = SIDE_SECTIONS.map((s) => s.id);
const shape = (input: typeof ids) => panelGroups(input).map((column) => column.map((g) => [g.label, g.sections]));

describe('panelGroups', () => {
  it("puts the side panel's sections under the headings in the reference's order", () => {
    expect(shape(ids)).toEqual([
      [
        ['Lists', ['watchlist', 'options']],
        ['Order flow', ['orderbook']],
        ['Stats', ['data']],
      ],
      [
        ['News & chat', ['assistant']],
        ['Yours', ['indicators', 'objects', 'alerts']],
      ],
    ]);
  });
  it('places every section exactly once', () => {
    const placed = panelGroups(ids).flat().flatMap((g) => g.sections);
    expect([...placed].sort()).toEqual([...ids].sort());
  });
  it('drops a heading with no section', () => {
    expect(shape(['watchlist', 'alerts'])).toEqual([[['Lists', ['watchlist']]], [['Yours', ['alerts']]]]);
  });
});
