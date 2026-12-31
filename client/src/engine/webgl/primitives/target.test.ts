import { describe, expect, it, vi } from 'vitest';
import { fakeHost, type FakeContext } from '../testing/fakeHost';
import { createTarget } from './target';

function setup() {
  // The fake declares its accessor properties on the object at run time only.
  const context = fakeHost().contextOf({}) as FakeContext & { fillStyle: string };
  const used = vi.fn();
  const target = createTarget({
    context: context as unknown as CanvasRenderingContext2D,
    x: 10,
    y: 20,
    bitmapSize: { width: 300, height: 150 },
    mediaSize: { width: 200, height: 100 },
    used,
  });
  const names = () => context.log.map((c) => c.name);
  return { context, target, used, names };
}

describe('the rendering target', () => {
  it('gives the bitmap space with the pixel ratios, its transform at the rectangle’s top left', () => {
    const { target, context, names } = setup();
    const scope = target.useBitmapCoordinateSpace((s) => {
      expect(names()).toEqual(['save', 'setTransform', 'rect', 'clip']);
      return s;
    });
    expect(scope).toMatchObject({
      mediaSize: { width: 200, height: 100 },
      bitmapSize: { width: 300, height: 150 },
      horizontalPixelRatio: 1.5,
      verticalPixelRatio: 1.5,
    });
    expect(scope.context).toBe(context);
    expect(context.log[1].args).toEqual([1, 0, 0, 1, 10, 20]);
    expect(context.log[2].args).toEqual([0, 0, 300, 150]);
    expect(names().at(-1)).toBe('restore');
  });

  it('gives the media space scaled to CSS pixels and clipped to the rectangle', () => {
    const { target, context } = setup();
    const scope = target.useMediaCoordinateSpace((s) => s);
    expect(scope).toEqual({ context, mediaSize: { width: 200, height: 100 } });
    expect(context.log[1].args).toEqual([1.5, 0, 0, 1.5, 10, 20]);
    expect(context.log[2].args).toEqual([0, 0, 200, 100]);
  });

  it('restores after each use, even one that throws, and leaves the clip’s rectangle out of the path', () => {
    const { target, context, names, used } = setup();
    context.fillStyle = '#111111';
    expect(() =>
      target.useMediaCoordinateSpace(() => {
        context.fillStyle = '#222222';
        context.moveTo(1, 2);
        context.stroke();
        throw new Error('renderer');
      }),
    ).toThrow('renderer');
    expect(context.fillStyle).toBe('#111111');
    expect(context.draws.at(-1)!.path).toEqual([[1, 2]]);
    expect(names().filter((n) => n === 'save')).toHaveLength(1);
    expect(names().filter((n) => n === 'restore')).toHaveLength(1);
    expect(used).toHaveBeenCalledTimes(1);
  });
});
