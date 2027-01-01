import type { IChartApi } from 'lightweight-charts';
import { describe, expect, it, vi } from 'vitest';
import { createPrimitiveHost, type Primitive } from './host';

const hit = (externalId: string, zOrder: 'bottom' | 'normal' | 'top', extra: object = {}): Primitive => ({
  hitTest: () => ({ externalId, zOrder, ...extra }),
});

function setup() {
  return createPrimitiveHost(() => ({}) as IChartApi, vi.fn());
}

const series = {};
const under = {};
const pane = {};
/** Topmost first: two series and the pane, with the engine's own hit of each series as given. */
const sources = (top: number | null = null, bottom: number | null = null) => [
  { owner: series, isSeries: true, builtin: () => (top === null ? null : { distance: top, priority: 1, type: 'series-line' }) },
  { owner: under, isSeries: true, builtin: () => (bottom === null ? null : { distance: bottom, priority: 1, type: 'series-line' }) },
  { owner: pane, isSeries: false },
];

const found = (host: ReturnType<typeof setup>, ...built: [number | null, number | null]) => {
  const hovered = host.hitTest(sources(...built), 1, 1);
  return hovered && [hovered.externalId ?? hovered.itemType, hovered.owner];
};

describe('hit arbitration, as the library’s hitTestPane', () => {
  it('lets a top-layer hit beat every series and every other primitive', () => {
    const host = setup();
    host.attach(series, hit('near', 'normal', { distance: 0 }));
    host.attach(pane, hit('top', 'top', { distance: 9 }));
    expect(found(host, 0, 0)).toEqual(['top', pane]);
  });

  it('lets a normal hit block the sources under its own, not those above', () => {
    const host = setup();
    host.attach(under, hit('middle', 'normal'));
    expect(found(host, null, 0)).toEqual(['middle', under]);
    expect(found(host, 3, 0)).toEqual(['series-line', series]);
    const lowest = setup();
    lowest.attach(pane, hit('pane', 'normal'));
    expect(found(lowest, null, 2)).toEqual(['series-line', under]);
  });

  it('counts a bottom hit only when nothing else is hit', () => {
    const host = setup();
    host.attach(series, hit('behind', 'bottom'));
    expect(found(host, null, 4)).toEqual(['series-line', under]);
    expect(found(host, null, null)).toEqual(['behind', series]);
  });

  it('lets a background hit lose to its own source’s shape', () => {
    const host = setup();
    host.attach(under, hit('background', 'normal', { isBackground: true }));
    expect(found(host, null, 1)).toEqual(['series-line', under]);
    expect(found(host, null, null)).toEqual(['background', under]);
  });

  it('ranks hits of one layer by priority, then distance, a tie going to the topmost', () => {
    const host = setup();
    host.attach(series, hit('far', 'top', { distance: 5 }));
    host.attach(under, hit('near', 'top', { distance: 1 }));
    expect(found(host, null, null)).toEqual(['near', under]);
    host.attach(pane, hit('point', 'top', { distance: 8, itemType: 'marker' }));
    expect(found(host, null, null)).toEqual(['point', pane]);
    const tie = setup();
    tie.attach(series, hit('upper', 'top'));
    tie.attach(under, hit('lower', 'top'));
    expect(found(tie, null, null)).toEqual(['upper', series]);
  });
});

describe('the primitives’ lifecycle and views', () => {
  it('detaches once, and nothing that was not attached', () => {
    const host = setup();
    const primitive = { detached: vi.fn() };
    expect(host.detach(series, primitive)).toBe(false);
    host.attach(series, primitive);
    expect(host.detach(under, primitive)).toBe(false);
    host.release(series);
    expect(host.detach(series, primitive)).toBe(false);
    expect(primitive.detached).toHaveBeenCalledTimes(1);
    expect(host.owners()).toEqual([]);
  });

  it('paints the views of one layer and pass, a view without a z-order being normal', () => {
    const host = setup();
    const calls: unknown[][] = [];
    const view = (name: string, zOrder?: 'top') => ({
      ...(zOrder ? { zOrder: () => zOrder } : {}),
      renderer: () => ({
        draw: (...args: unknown[]) => void calls.push([name, ...args]),
        ...(name === 'plain' ? { drawBackground: () => void calls.push(['plain background']) } : {}),
      }),
    });
    host.attach(series, { paneViews: () => [view('plain'), view('over', 'top'), { renderer: () => null }] });
    const data = { externalId: 'a', zOrder: 'top' as const };
    const hovered = { owner: series, isSeries: true, itemType: 'primitive', data };
    for (const paint of host.paneViews(series, 'normal', 'drawBackground', null)) paint('target' as never);
    for (const paint of host.paneViews(series, 'normal', 'draw', hovered)) paint('target' as never);
    for (const paint of host.paneViews(series, 'top', 'draw', { ...hovered, owner: under })) paint('target' as never);
    expect(calls).toEqual([['plain background'], ['plain', 'target', true, data], ['over', 'target', false, undefined]]);
  });

  it('merges autoscale ranges and takes the last margins', () => {
    const host = setup();
    const asks = (info: object | null): Primitive => ({ autoscaleInfo: () => info as never });
    expect(host.autoscaleInfo(series, 0, 1)).toBeNull();
    host.attach(series, asks({ priceRange: { minValue: 5, maxValue: 9 }, margins: { above: 1, below: 2 } }));
    host.attach(series, asks(null));
    host.attach(series, asks({ priceRange: { minValue: 1, maxValue: 6 } }));
    host.attach(series, asks({ priceRange: null, margins: { above: 3, below: 4 } }));
    expect(host.autoscaleInfo(series, 0, 1)).toEqual({ priceRange: { minValue: 1, maxValue: 9 }, margins: { above: 3, below: 4 } });
  });
});
