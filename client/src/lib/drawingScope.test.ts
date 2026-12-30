import { describe, expect, it } from 'vitest';
import {
  add,
  emptyState,
  inScope,
  keepElsewhere,
  moveTo,
  parseStore,
  redo,
  removeAll,
  reorderMany,
  scopeFor,
  scopeKind,
  setScope,
  shownIn,
  undo,
  SCOPE_ID_MAX,
  STORAGE_VERSION,
  type ChartPlace,
  type Drawing,
  type ScopeKind,
} from './drawings';

const here: ChartPlace = { layout: 'lay-a', chart: 'chart-1' };
const sibling: ChartPlace = { layout: 'lay-a', chart: 'chart-2' };
/** Another layout's first chart: the same chart id as `here`. */
const elsewhere: ChartPlace = { layout: 'lay-b', chart: 'chart-1' };
const places = [here, sibling, elsewhere];

const d = (id: string, scope?: Drawing['scope']): Drawing => ({ id, tool: 'trendLine', anchors: [{ time: 1, price: 2 }, { time: 3, price: 4 }], ...(scope ? { scope } : {}) });
const ids = (list: readonly Drawing[]) => list.map((x) => x.id);
const counts = { trendLine: 2 };
const parse = (drawings: unknown[]) => parseStore({ version: STORAGE_VERSION, sources: { k: drawings } }, counts).sources.k;

describe('drawing scope', () => {
  it('shows a drawing without a scope on every chart of every layout', () => {
    for (const p of places) expect(inScope(d('a'), p)).toBe(true);
  });

  it('shows a chart scope only on that chart of that layout, also against the same chart id elsewhere', () => {
    const x = d('a', scopeFor('chart', here));
    expect(places.map((p) => inScope(x, p))).toEqual([true, false, false]);
  });

  it('shows a layout scope on every chart of that layout only', () => {
    const x = d('a', scopeFor('layout', here));
    expect(places.map((p) => inScope(x, p))).toEqual([true, true, false]);
  });

  it('names each choice as scopeFor built it', () => {
    for (const k of ['chart', 'layout', 'all'] as ScopeKind[]) expect(scopeKind(d('a', scopeFor(k, here)))).toBe(k);
  });

  it('keeps stored drawings with a valid scope or none unchanged', () => {
    const stored = [d('a'), d('b', { layout: 'lay-a' }), d('c', { layout: 'lay-a', chart: 'chart-1' }), d('e', { layout: 'x'.repeat(SCOPE_ID_MAX) })];
    expect(parse(stored)).toEqual(stored);
    expect(parse(parse(stored))).toEqual(stored);
  });

  it('drops an invalid scope and keeps the drawing', () => {
    const long = 'x'.repeat(SCOPE_ID_MAX + 1);
    const bad = [null, 'all', [], {}, { layout: '' }, { layout: 7 }, { layout: long }, { layout: 'a', chart: '' }, { layout: 'a', chart: long }, { layout: 'a', chart: 3 }];
    const out = parse(bad.map((scope, i) => ({ ...d(`d${i}`), scope })));
    expect(ids(out)).toEqual(bad.map((_, i) => `d${i}`));
    for (const x of out) expect(x).not.toHaveProperty('scope');
  });

  it('changes a scope as one undo step, and not at all when unchanged', () => {
    const s = emptyState([d('a', scopeFor('chart', here))]);
    expect(setScope(s, 'a', scopeFor('chart', here))).toBe(s);
    const wide = setScope(s, 'a', scopeFor('all', here));
    expect(wide.drawings[0]).not.toHaveProperty('scope');
    expect(wide.past).toHaveLength(1);
    expect(undo(wide, here).drawings).toEqual(s.drawings);
  });

  it('lists a chart\'s drawings, as the same array while nothing changes', () => {
    const all = [d('a'), d('b', scopeFor('chart', sibling))];
    expect(ids(shownIn(all, here))).toEqual(['a']);
    expect(shownIn(all, here)).toBe(shownIn(all, { ...here }));
    expect(shownIn(all, sibling)).toBe(all);
  });
});

describe('editing on one chart leaves the drawings of others alone', () => {
  const theirs = d('theirs', scopeFor('chart', sibling));
  const mine = d('mine', scopeFor('chart', here));

  it('Remove all', () => {
    const s = removeAll(emptyState([theirs, mine, d('every')]), here);
    expect(ids(s.drawings)).toEqual(['theirs']);
    expect(removeAll(s, here)).toBe(s);
  });

  it('undo does not remove a drawing another chart made since, and redo does not bring back one it removed', () => {
    const drawn = add(emptyState(), mine);
    // The other chart adds its own; this chart's list follows it and keeps its own history.
    const followed = { ...drawn, drawings: [mine, theirs] };
    const back = undo(followed, here);
    expect(ids(back.drawings)).toEqual(['theirs']);
    const gone = { ...back, drawings: [] };
    expect(ids(redo(gone, here).drawings)).toEqual(['mine']);
  });

  it('undo does not restore an old scope over one another chart has since narrowed', () => {
    const shared = d('shared', scopeFor('layout', here));
    const drawn = add(emptyState([shared]), mine);
    const narrowed = d('shared', scopeFor('chart', sibling));
    expect(undo({ ...drawn, drawings: [narrowed, mine] }, here).drawings).toEqual([narrowed]);
  });

  it('a cancelled dialog restores only what the chart shows', () => {
    const moved = { ...mine, anchors: [{ time: 9, price: 9 }, { time: 9, price: 9 }] };
    expect(keepElsewhere([mine], [moved, theirs], here)).toEqual([mine, theirs]);
  });

  it('Bring forward and Send backward step past what the chart shows, not past hidden-away drawings', () => {
    const s = emptyState([d('a'), theirs, d('b')]);
    expect(ids(reorderMany(s, ['a'], 'forward', here).drawings)).toEqual(['b', 'theirs', 'a']);
    expect(ids(reorderMany(s, ['b'], 'back', here).drawings)).toEqual(['b', 'theirs', 'a']);
  });

  it('a move to an index counts only what the chart shows', () => {
    const s = emptyState([theirs, d('a'), d('b'), d('c')]);
    expect(ids(moveTo(s, 'c', 0, here).drawings)).toEqual(['theirs', 'c', 'a', 'b']);
  });
});
