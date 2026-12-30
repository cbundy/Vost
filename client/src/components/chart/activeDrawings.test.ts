import { describe, expect, it, vi } from 'vitest';
import { getSnapshot, publish, publishedLists, subscribe, unpublish, type ActiveDrawings } from './activeDrawings';

const actions = {} as ActiveDrawings['actions'];
const none: ActiveDrawings['drawings'] = [];
const entry = (owner: object, extra: Partial<ActiveDrawings> = {}): ActiveDrawings => ({ owner, drawings: none, selected: [], hidden: false, offTimeframe: [], canUndo: false, canRedo: false, actions, ...extra });

describe('activeDrawings registry', () => {
  it('publish is seen by a subscriber and unpublish by the owner clears it', () => {
    const a = {};
    const seen = vi.fn();
    const off = subscribe(seen);
    const e = entry(a);
    publish(e);
    expect(getSnapshot()).toBe(e);
    expect(seen).toHaveBeenCalledTimes(1);
    unpublish(a);
    expect(getSnapshot()).toBeNull();
    expect(seen).toHaveBeenCalledTimes(2);
    off();
  });

  it('a stale owner cannot clear the new owner, and the new owner replaces the old', () => {
    const a = {};
    const b = {};
    publish(entry(a));
    const eb = entry(b);
    publish(eb);
    unpublish(a);
    expect(getSnapshot()).toBe(eb);
    unpublish(b);
    expect(getSnapshot()).toBeNull();
  });

  it('the snapshot is the same object when republished without a change, and new when something changed', () => {
    const a = {};
    const first = entry(a, { selected: ['x'] });
    publish(first);
    publish(entry(a, { selected: ['x'] }));
    expect(getSnapshot()).toBe(first);
    const next = entry(a, { selected: ['y'] });
    publish(next);
    expect(getSnapshot()).toBe(next);
    unpublish(a);
  });

  it('a change only in canUndo or canRedo notifies and replaces the snapshot', () => {
    const a = {};
    const first = entry(a);
    publish(first);
    const seen = vi.fn();
    const off = subscribe(seen);
    publish(entry(a));
    expect(seen).not.toHaveBeenCalled();
    const u = entry(a, { canUndo: true });
    publish(u);
    expect(getSnapshot()).toBe(u);
    const r = entry(a, { canUndo: true, canRedo: true });
    publish(r);
    expect(getSnapshot()).toBe(r);
    expect(seen).toHaveBeenCalledTimes(2);
    off();
    unpublish(a);
  });
});

describe('publishedLists', () => {
  const here = { layout: 'l1', chart: 'chart-1' };
  const d = (id: string, scope?: { layout: string; chart?: string }) => ({ id, tool: 'trendLine', anchors: [], ...(scope ? { scope } : {}) });
  /** Like the primitive: off for another timeframe (`late`) and for a drawing that shows elsewhere. */
  const prim = { shown: (x: { id?: string; scope?: { chart?: string } }) => x.id !== 'late' && x.scope?.chart !== 'chart-2' };

  it('neither publishes another chart\'s drawings nor calls them off-timeframe', () => {
    const list = [d('all'), d('mine', { layout: 'l1', chart: 'chart-1' }), d('theirs', { layout: 'l1', chart: 'chart-2' }), d('other', { layout: 'l2' }), d('late', { layout: 'l1' })];
    const out = publishedLists(list, here, prim);
    expect(out.drawings.map((x) => x.id)).toEqual(['all', 'mine', 'late']);
    expect(out.offTimeframe).toEqual(['late']);
  });

  it('gives the same list while nothing changed, so a republish notifies no one', () => {
    const list = [d('all'), d('theirs', { layout: 'l1', chart: 'chart-2' })];
    expect(publishedLists(list, here, prim).drawings).toBe(publishedLists(list, { ...here }, prim).drawings);
    expect(publishedLists(list, { ...here, chart: 'chart-2' }, prim).drawings.map((x) => x.id)).toEqual(['all', 'theirs']);
  });
});
