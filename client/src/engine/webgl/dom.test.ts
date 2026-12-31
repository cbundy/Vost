import { describe, expect, it } from 'vitest';
import { createDom } from './dom';
import { fakeHost, type FakeElement } from './testing/fakeHost';

describe('the chart’s elements', () => {
  it('stacks the text canvas above the WebGL one and the crosshair’s above that in a root, and removes it', () => {
    const t = fakeHost();
    const dom = createDom(t.host, t.element);
    const root = t.container.children[0];
    expect(root.children).toEqual([dom.glCanvas, dom.textCanvas, dom.overlayCanvas]);
    expect(root.children.map((c) => c.tagName)).toEqual(['canvas', 'canvas', 'canvas']);
    dom.size({ width: 101, height: 51 }, 1.5);
    expect(dom.glCanvas).toMatchObject({ width: 152, height: 77 });
    expect((dom.textCanvas as unknown as FakeElement).style).toMatchObject({ width: '101px', position: 'absolute' });
    dom.remove();
    expect(t.container.children).toEqual([]);
  });

  it('keeps one element per pane', () => {
    const t = fakeHost();
    const dom = createDom(t.host, t.element);
    const [a, b] = [{}, {}];
    const first = dom.paneElement(a);
    const rect = { left: 1, top: 2, width: 3, height: 4 };
    dom.placePanes(new Map([[a, rect], [b, rect]]));
    expect(dom.paneElement(a)).toBe(first);
    expect(t.parts().panes).toHaveLength(2);
    expect(t.parts().panes[0].style).toMatchObject({ left: '1px', top: '2px', width: '3px', height: '4px' });
    dom.placePanes(new Map([[b, rect]]));
    expect(t.parts().panes).toHaveLength(1);
  });
});
