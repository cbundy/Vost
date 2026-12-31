import { describe, expect, it, vi } from 'vitest';
import { createGlDevice } from './device';
import { fakeGl } from './fakeGl';

const REGION = { x: 0, y: 0, width: 100, height: 50 };
const triangle = () => new Float32Array(18).fill(1);

function setup() {
  const gl = fakeGl();
  const repaint = vi.fn();
  const device = createGlDevice(gl.canvas, gl.driver, repaint);
  const mesh = device.createMesh();
  mesh.allocate(triangle(), 6);
  device.createTexture(1, 1, new Uint8Array(4));
  return { gl, repaint, device, mesh };
}

const names = (calls: { name: string }[]) => calls.map((c) => c.name);

describe('the device', () => {
  it('draws nothing while the context is lost and keeps it restorable', () => {
    const { gl, device, mesh } = setup();
    expect(gl.lose()).toBe(true);
    gl.take();
    expect(device.lost).toBe(true);
    device.clear();
    mesh.draw(REGION);
    mesh.patch(triangle().fill(2), 0, 6);
    mesh.allocate(triangle().fill(3), 12);
    expect(gl.calls).toEqual([]);
  });

  it('rebuilds everything from the newest data on restore and asks for one repaint', () => {
    const { gl, repaint, mesh } = setup();
    gl.lose();
    mesh.allocate(triangle().fill(3), 12);
    gl.take();
    gl.restore();
    expect(names(gl.take())).toEqual([
      'createShader', 'createShader', 'createProgram', 'deleteShader', 'deleteShader',
      'createBuffer', 'bufferData', 'createTexture', 'textureImage',
    ]);
    expect(repaint).toHaveBeenCalledTimes(1);
    mesh.draw(REGION);
    const [draw] = gl.take();
    expect(draw).toMatchObject({ name: 'draw', vertexCount: 3, region: REGION });
    expect(Array.from(gl.contents(draw.id!).subarray(0, 18))).toEqual(Array(18).fill(3));
  });

  it('deletes everything it created and stops listening', () => {
    const { gl, repaint, device } = setup();
    const remove = vi.spyOn(gl.canvas, 'removeEventListener');
    device.dispose();
    device.dispose();
    const created = gl.calls.filter((c) => c.name.startsWith('create'));
    for (const call of created) {
      expect(gl.calls).toContainEqual({ name: call.name.replace('create', 'delete'), id: call.id });
    }
    expect(created.length).toBeGreaterThanOrEqual(5);
    expect(gl.live()).toEqual([]);
    expect(remove.mock.calls.map((c) => c[0])).toEqual(['webglcontextlost', 'webglcontextrestored']);
    gl.take();
    expect(gl.lose()).toBe(false);
    gl.restore();
    expect(gl.calls).toEqual([]);
    expect(repaint).not.toHaveBeenCalled();
  });

  it('frees what a restore rebuilt', () => {
    const { gl, device } = setup();
    gl.lose();
    gl.restore();
    device.dispose();
    expect(gl.live()).toEqual([]);
  });

  it('waits for the restore when made on a lost context', () => {
    const gl = fakeGl();
    gl.lose();
    gl.take();
    const device = createGlDevice(gl.canvas, gl.driver, () => {});
    const mesh = device.createMesh();
    mesh.allocate(triangle(), 3);
    expect(gl.calls).toEqual([]);
    gl.restore();
    mesh.draw(REGION);
    expect(names(gl.calls)).toContain('draw');
  });
});

describe('a layer', () => {
  const canvas = { width: 100, height: 50 } as HTMLCanvasElement;

  it('uploads the canvas each time it is drawn, with one program for every layer', () => {
    const { gl, device } = setup();
    gl.take();
    const [a, b] = [device.createLayer(), device.createLayer()];
    expect(names(gl.take()).filter((n) => n === 'createProgram')).toHaveLength(1);
    a.draw(canvas, REGION);
    b.draw(canvas, REGION);
    expect(names(gl.take())).toEqual(['textureSource', 'drawTexture', 'textureSource', 'drawTexture']);
    a.dispose();
    expect(names(gl.take())).toEqual(['deleteTexture']);
  });

  it('draws nothing while the context is lost, is rebuilt on restore and freed with the device', () => {
    const { gl, device } = setup();
    const layer = device.createLayer();
    gl.lose();
    gl.take();
    layer.draw(canvas, REGION);
    expect(gl.calls).toEqual([]);
    gl.restore();
    gl.take();
    layer.draw(canvas, REGION);
    expect(names(gl.take())).toEqual(['textureSource', 'drawTexture']);
    device.dispose();
    expect(gl.live()).toEqual([]);
  });
});
