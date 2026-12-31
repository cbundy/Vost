/**
 * A GPU for tests: a driver that records every call and keeps each buffer's contents, and a canvas that can lose and
 * restore its context. Like the real one it refuses a deleted or foreign handle, a write past a buffer's end and a
 * draw of more vertices than the buffer holds.
 */
import type { GlDriver, Region } from './driver';
import { VERTEX_FLOATS } from './format';

type Kind = 'shader' | 'program' | 'buffer' | 'texture';

interface Handle {
  kind: Kind;
  id: number;
  generation: number;
  deleted: boolean;
  data?: Float32Array;
  /** A texture has a picture to draw. */
  filled?: boolean;
}

export interface Call {
  name: string;
  id?: number;
  byteOffset?: number;
  floats?: number;
  vertexCount?: number;
  region?: Region;
  texture?: number;
  source?: unknown;
  width?: number;
  height?: number;
}

export function fakeGl() {
  const calls: Call[] = [];
  const handles: Handle[] = [];
  const canvas = new EventTarget();
  let generation = 0;
  let isLost = false;

  const create = (kind: Kind): Handle => {
    const h: Handle = { kind, id: handles.length + 1, generation, deleted: false };
    handles.push(h);
    calls.push({ name: `create${kind[0].toUpperCase()}${kind.slice(1)}`, id: h.id });
    return h;
  };
  const use = (handle: object, kind: Kind): Handle => {
    const h = handle as Handle;
    if (h.kind !== kind) throw new Error(`expected a ${kind}, got a ${h.kind}`);
    if (h.deleted) throw new Error(`${kind} ${h.id} is deleted`);
    if (h.generation !== generation) throw new Error(`${kind} ${h.id} belongs to a lost context`);
    return h;
  };
  const remove = (handle: object, kind: Kind) => {
    const h = use(handle, kind);
    h.deleted = true;
    calls.push({ name: `delete${kind[0].toUpperCase()}${kind.slice(1)}`, id: h.id });
  };

  const driver: GlDriver = {
    isContextLost: () => isLost,
    createShader: () => create('shader'),
    deleteShader: (s) => remove(s, 'shader'),
    createProgram(vertex, fragment) {
      use(vertex, 'shader');
      use(fragment, 'shader');
      return create('program');
    },
    deleteProgram: (p) => remove(p, 'program'),
    createBuffer: () => create('buffer'),
    deleteBuffer: (b) => remove(b, 'buffer'),
    bufferData(buffer, data) {
      const h = use(buffer, 'buffer');
      h.data = data.slice();
      calls.push({ name: 'bufferData', id: h.id, floats: data.length });
    },
    bufferSubData(buffer, byteOffset, data) {
      const h = use(buffer, 'buffer');
      const at = byteOffset / Float32Array.BYTES_PER_ELEMENT;
      if (!h.data || at + data.length > h.data.length) throw new Error(`bufferSubData past the end of buffer ${h.id}`);
      h.data.set(data, at);
      calls.push({ name: 'bufferSubData', id: h.id, byteOffset, floats: data.length });
    },
    createTexture: () => create('texture'),
    deleteTexture: (t) => remove(t, 'texture'),
    textureImage(texture) {
      const h = use(texture, 'texture');
      h.filled = true;
      calls.push({ name: 'textureImage', id: h.id });
    },
    textureSource(texture, source) {
      const h = use(texture, 'texture');
      const { width, height } = source;
      if (!width || !height) throw new Error(`texture ${h.id} from an empty canvas`);
      h.filled = true;
      calls.push({ name: 'textureSource', id: h.id, source, width, height });
    },
    drawTexture(program, quad, texture, region) {
      use(program, 'program');
      use(quad, 'buffer');
      const h = use(texture, 'texture');
      if (!h.filled) throw new Error(`draw of texture ${h.id} with no picture`);
      calls.push({ name: 'drawTexture', texture: h.id, region });
    },
    clear: () => void calls.push({ name: 'clear' }),
    drawTriangles(program, buffer, vertexCount, region) {
      use(program, 'program');
      const h = use(buffer, 'buffer');
      if (vertexCount * VERTEX_FLOATS > (h.data?.length ?? 0)) throw new Error(`draw past the end of buffer ${h.id}`);
      calls.push({ name: 'draw', id: h.id, vertexCount, region });
    },
  };

  return {
    driver,
    canvas,
    calls,
    /** The calls since the last `take()`. */
    take: (): Call[] => calls.splice(0),
    /** What a live buffer holds. */
    contents(id: number): Float32Array {
      return handles[id - 1].data!;
    },
    /** Handles of this context generation that were never deleted. */
    live: (): { kind: Kind; id: number }[] =>
      handles.filter((h) => !h.deleted && h.generation === generation).map(({ kind, id }) => ({ kind, id })),
    /** Loses the context; true when the listener kept it restorable. */
    lose(): boolean {
      isLost = true;
      generation++;
      const event = new Event('webglcontextlost', { cancelable: true });
      canvas.dispatchEvent(event);
      return event.defaultPrevented;
    },
    restore(): void {
      isLost = false;
      canvas.dispatchEvent(new Event('webglcontextrestored'));
    },
  };
}
