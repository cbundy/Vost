import { describe, expect, it } from 'vitest';
import { addItem, createList, emptyState, parseWatchlistState, removeItem, seedWatchlists } from './watchlist.ts';

const item = { providerId: 'binance', symbol: 'BTCUSDT' };

describe('the watchlist document', () => {
  it('creates a list, adds a symbol once and removes it, and parses what it made', () => {
    let state = createList(emptyState(), 'Mine');
    const id = state.activeListId;
    state = addItem(state, id, item, undefined, 5);
    expect(addItem(state, id, item)).toBe(state);
    expect(state.lists[1]!.sections[0]!.items).toEqual([{ ...item, label: 'BTCUSDT', tags: [], note: '', addedAt: 5 }]);
    expect(parseWatchlistState(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(removeItem(state, id, 'binance', 'BTCUSDT').lists[1]!.sections[0]!.items).toEqual([]);
  });

  it('refuses a document that is not one', () => {
    for (const bad of [null, [], {}, { version: 2, lists: [], tags: [] }, { version: 1, lists: [], tags: [] }]) expect(parseWatchlistState(bad)).toBeNull();
  });

  it('seeds one Default list with a section per provider', () => {
    const state = seedWatchlists([{ id: 'x', name: 'X', popularSymbols: [{ symbol: 'A' }, { symbol: 'B', label: 'Bee' }] }]);
    expect(state.lists.map((l) => l.name)).toEqual(['Default']);
    expect(state.lists[0]!.sections.map((s) => [s.name, s.items.map((i) => i.label)])).toEqual([['X', ['A', 'Bee']]]);
    expect(seedWatchlists([]).lists[0]!.sections).toHaveLength(1);
  });
});
