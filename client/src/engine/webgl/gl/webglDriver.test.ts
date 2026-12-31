import { describe, expect, it, vi } from 'vitest';
import { createDevice } from './createDevice';
import { webglDriver, type WebGlContext } from './webglDriver';

/** Stands in for a context: constants are their own names, and every call is recorded. */
function stubContext(over: Record<string, unknown> = {}) {
  const calls: unknown[][] = [];
  const gl = new Proxy({ drawingBufferHeight: 200, ...over } as Record<string, unknown>, {
    get(target, name: string) {
      if (name in target) return target[name];
      if (/^[A-Z_0-9]+$/.test(name)) return name;
      return (...args: unknown[]) => {
        calls.push([name, ...args]);
        if (name === 'isContextLost') return false;
        return name.startsWith('get') || name.startsWith('create') ? { from: name } : undefined;
      };
    },
  });
  return { gl: gl as unknown as WebGlContext, calls };
}

describe('the WebGL driver', () => {
  it('draws into a region measured from the top of the canvas', () => {
    const { gl, calls } = stubContext();
    const driver = webglDriver(gl);
    const program = driver.createProgram(driver.createShader('vertex', 'v'), driver.createShader('fragment', 'f'));
    driver.drawTriangles(program, driver.createBuffer(), 3, { x: 10, y: 20, width: 100, height: 50 });
    expect(calls).toContainEqual(['viewport', 10, 130, 100, 50]);
    expect(calls).toContainEqual(['scissor', 10, 130, 100, 50]);
    expect(calls).toContainEqual(['blendFunc', 'ONE', 'ONE_MINUS_SRC_ALPHA']);
    expect(calls.at(-1)).toEqual(['drawArrays', 'TRIANGLES', 0, 3]);
  });

  it('uploads a canvas premultiplied and draws it texel for pixel', () => {
    const { gl, calls } = stubContext();
    const driver = webglDriver(gl);
    const source = {} as HTMLCanvasElement;
    driver.textureSource({}, source);
    expect(calls).toContainEqual(['pixelStorei', 'UNPACK_PREMULTIPLY_ALPHA_WEBGL', true]);
    expect(calls).toContainEqual(['texImage2D', 'TEXTURE_2D', 0, 'RGBA', 'RGBA', 'UNSIGNED_BYTE', source]);
    expect(calls).toContainEqual(['texParameteri', 'TEXTURE_2D', 'TEXTURE_MAG_FILTER', 'NEAREST']);
    // Left as it was for the textures made of plain arrays.
    expect(calls.filter((c) => c[0] === 'pixelStorei').at(-1)).toEqual(['pixelStorei', 'UNPACK_PREMULTIPLY_ALPHA_WEBGL', false]);
    const program = driver.createProgram(driver.createShader('vertex', 'v'), driver.createShader('fragment', 'f'));
    driver.drawTexture(program, driver.createBuffer(), {}, { x: 10, y: 20, width: 100, height: 50 });
    expect(calls).toContainEqual(['viewport', 10, 130, 100, 50]);
    expect(calls).toContainEqual(['blendFunc', 'ONE', 'ONE_MINUS_SRC_ALPHA']);
    expect(calls.at(-1)).toEqual(['drawArrays', 'TRIANGLES', 0, 6]);
  });

  it('uploads a part at its byte offset', () => {
    const { gl, calls } = stubContext();
    const data = new Float32Array(2);
    webglDriver(gl).bufferSubData({}, 24, data);
    expect(calls.at(-1)).toEqual(['bufferSubData', 'ARRAY_BUFFER', 24, data]);
  });

  it('says why a shader did not compile', () => {
    const { gl } = stubContext({ getShaderParameter: () => false, getShaderInfoLog: () => 'bad line 3' });
    expect(() => webglDriver(gl).createShader('vertex', 'v')).toThrow('bad line 3');
  });

  it.each(['webgl', 'webgl2'] as const)('opens a %s context for the device', (version) => {
    const { gl } = stubContext();
    const getContext = vi.fn(() => gl);
    const canvas = Object.assign(new EventTarget(), { getContext }) as unknown as HTMLCanvasElement;
    expect(createDevice(canvas, version, () => {})).not.toBeNull();
    expect(getContext).toHaveBeenCalledWith(version, expect.objectContaining({ premultipliedAlpha: true }));
  });

  it('is null where the browser has no such context', () => {
    const canvas = { getContext: () => null } as unknown as HTMLCanvasElement;
    expect(createDevice(canvas, 'webgl2', () => {})).toBeNull();
  });
});
