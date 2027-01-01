import { describe, expect, it } from 'vitest';
import type { Paint } from '../../adapter/primitives/host';
import { fakeHost, FakeElement } from '../testing/fakeHost';
import { createLayers, type Surface } from './layers';

const REGION = { x: 4, y: 0, width: 200, height: 100 };
const MEDIA = { width: 100, height: 50 };

const fill: Paint = (target) => target.useMediaCoordinateSpace(({ context }) => context.fillRect(0, 0, 1, 1));
const idle: Paint = () => {};

function setup() {
  const fake = fakeHost();
  const device = fake.host.createDevice({} as HTMLCanvasElement, () => {})!;
  const layers = createLayers(fake.host as Surface, device);
  const key = {};
  fake.gl.take();
  /** One frame of a pane: each run is a list of paints, with WebGL drawing between two. */
  const frame = (runs: Paint[][], region = REGION) => {
    const pane = layers.pane(key, region, MEDIA);
    for (const run of runs) {
      for (const paint of run) pane.draw(paint);
      pane.flush();
    }
    pane.end();
    return fake.gl.take();
  };
  const textures = () => fake.gl.live().filter((h) => h.kind === 'texture').length;
  return { ...fake, layers, frame, textures };
}

const canvases = (calls: { name: string; source?: unknown }[]) => calls.filter((c) => c.name === 'textureSource').map((c) => c.source as FakeElement);

describe('a pane’s layers', () => {
  it('keeps one canvas of the pane’s device size for each run, and reuses them', () => {
    const t = setup();
    const first = canvases(t.frame([[fill, fill], [fill]]));
    expect(first).toHaveLength(2);
    expect(first[0]).not.toBe(first[1]);
    expect(first[0]).toMatchObject({ width: 200, height: 100 });
    const second = canvases(t.frame([[fill], [fill]]));
    expect(second).toEqual(first);
    expect(t.contextOf(second[0]).draws.map((d) => d.op)).toEqual(['fillRect', 'fillRect', 'clearRect', 'fillRect']);
  });

  it('lets go of the canvases a frame no longer needs, and of a pane that is gone', () => {
    const t = setup();
    const [, spare] = canvases(t.frame([[fill], [fill]]));
    t.frame([[fill]]);
    expect(spare).toMatchObject({ width: 0, height: 0 });
    expect(t.textures()).toBe(1);
    t.layers.prune([]);
    expect(t.textures()).toBe(0);
  });

  it('uploads nothing for a run that drew nothing, or a pane without room', () => {
    const t = setup();
    expect(t.frame([[idle], []]).filter((c) => c.name === 'textureSource')).toEqual([]);
    expect(t.frame([[fill]], { ...REGION, height: 0 })).toEqual([]);
  });
});
