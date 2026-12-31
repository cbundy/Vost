/**
 * Owns every GPU resource of one canvas: the programs, the meshes' buffers, the textures and the layers. Each resource keeps what it
 * was made from, so a lost context is rebuilt here without the callers doing anything.
 */
import type { BufferHandle, GlDriver, ProgramHandle, Region, TextureHandle, TextureSource } from './driver';
import { QUAD, VERTEX_FLOATS } from './format';
import { FRAGMENT_SHADER, TEXTURE_FRAGMENT_SHADER, TEXTURE_VERTEX_SHADER, VERTEX_SHADER } from './shaders';

/** The canvas events the device listens to. */
export type ContextEventTarget = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;

/** A vertex buffer. Its contents are the caller's array, which must not be changed after it is handed over. */
export interface GlMesh {
  /** Vertices the buffer has room for. */
  readonly capacity: number;
  /** The vertices drawn. */
  readonly data: Float32Array;
  /** Allocates room for `capacity` vertices and uploads all of `data`. */
  allocate(data: Float32Array, capacity: number): void;
  /** Uploads only the floats `from` (inclusive) to `to` (exclusive) of `data`, which must fit the capacity. */
  patch(data: Float32Array, from: number, to: number): void;
  /** Takes a shorter or identical `data` without uploading. */
  keep(data: Float32Array): void;
  draw(region: Region): void;
  dispose(): void;
}

export interface GlTexture {
  dispose(): void;
}

/** A texture that takes a canvas' picture each time it is drawn. */
export interface GlLayer {
  /** Uploads the canvas as it is now and blends it over the region. */
  draw(source: TextureSource, region: Region): void;
  dispose(): void;
}

export interface GlDevice {
  readonly lost: boolean;
  createMesh(): GlMesh;
  createTexture(width: number, height: number, rgba: Uint8Array): GlTexture;
  createLayer(): GlLayer;
  /** Starts a frame on a transparent canvas. */
  clear(): void;
  dispose(): void;
}

interface Restorable {
  build(): void;
  forget(): void;
  dispose(): void;
}

/** `repaint` is called once the resources are rebuilt after a context loss. */
export function createGlDevice(canvas: ContextEventTarget, driver: GlDriver, repaint: () => void): GlDevice {
  const resources = new Set<Restorable>();
  let program: ProgramHandle | null = null;
  let lost = driver.isContextLost();
  let disposed = false;

  function link(vertexSource: string, fragmentSource: string): ProgramHandle {
    const vertex = driver.createShader('vertex', vertexSource);
    const fragment = driver.createShader('fragment', fragmentSource);
    const linked = driver.createProgram(vertex, fragment);
    // The linked program keeps what it needs.
    driver.deleteShader(vertex);
    driver.deleteShader(fragment);
    return linked;
  }

  function buildProgram(): void {
    program = link(VERTEX_SHADER, FRAGMENT_SHADER);
  }

  function onLost(event: Event): void {
    event.preventDefault(); // without this the context is never restored
    lost = true;
    program = null; // the handles died with the context
    for (const r of resources) r.forget();
  }

  function onRestored(): void {
    lost = false;
    buildProgram();
    for (const r of resources) r.build();
    repaint();
  }

  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);
  if (!lost) buildProgram();

  function createMesh(): GlMesh {
    let buffer: BufferHandle | null = null;
    let data: Float32Array = new Float32Array(0);
    let capacity = 0;
    let dead = false;

    const upload = () => {
      if (lost || !buffer || capacity === 0) return;
      const room = new Float32Array(capacity * VERTEX_FLOATS);
      room.set(data);
      driver.bufferData(buffer, room);
    };

    const resource: Restorable = {
      build() {
        buffer = driver.createBuffer();
        upload();
      },
      forget() {
        buffer = null;
      },
      dispose() {
        if (buffer) driver.deleteBuffer(buffer);
        buffer = null;
        dead = true;
        resources.delete(resource);
      },
    };
    resources.add(resource);
    if (!lost) resource.build();

    return {
      get capacity() {
        return capacity;
      },
      get data() {
        return data;
      },
      allocate(next, room) {
        if (dead) return;
        data = next;
        capacity = Math.max(room, next.length / VERTEX_FLOATS);
        upload();
      },
      patch(next, from, to) {
        if (dead) return;
        data = next;
        if (lost || !buffer) return; // the restore uploads the newest data
        driver.bufferSubData(buffer, from * Float32Array.BYTES_PER_ELEMENT, next.subarray(from, to));
      },
      keep(next) {
        if (!dead) data = next;
      },
      draw(region) {
        if (lost || !program || !buffer || data.length === 0 || region.width <= 0 || region.height <= 0) return;
        driver.drawTriangles(program, buffer, data.length / VERTEX_FLOATS, region);
      },
      dispose: () => resource.dispose(),
    };
  }

  function createTexture(width: number, height: number, rgba: Uint8Array): GlTexture {
    let texture: TextureHandle | null = null;
    const resource: Restorable = {
      build() {
        texture = driver.createTexture();
        driver.textureImage(texture, width, height, rgba);
      },
      forget() {
        texture = null;
      },
      dispose() {
        if (texture) driver.deleteTexture(texture);
        texture = null;
        resources.delete(resource);
      },
    };
    resources.add(resource);
    if (!lost) resource.build();
    return { dispose: () => resource.dispose() };
  }

  /** The program and the quad every layer is drawn with, made when the first one is. */
  let compositor: { program: ProgramHandle | null; quad: BufferHandle | null } | null = null;

  function createCompositor() {
    const shared: { program: ProgramHandle | null; quad: BufferHandle | null } = { program: null, quad: null };
    const resource: Restorable = {
      build() {
        shared.program = link(TEXTURE_VERTEX_SHADER, TEXTURE_FRAGMENT_SHADER);
        shared.quad = driver.createBuffer();
        driver.bufferData(shared.quad, QUAD);
      },
      forget() {
        shared.program = null;
        shared.quad = null;
      },
      dispose() {
        if (shared.quad) driver.deleteBuffer(shared.quad);
        if (shared.program) driver.deleteProgram(shared.program);
        resource.forget();
        resources.delete(resource);
      },
    };
    resources.add(resource);
    if (!lost) resource.build();
    return shared;
  }

  function createLayer(): GlLayer {
    const shared = (compositor ??= createCompositor());
    let texture: TextureHandle | null = null;
    const resource: Restorable = {
      build() {
        texture = driver.createTexture();
      },
      forget() {
        texture = null;
      },
      dispose() {
        if (texture) driver.deleteTexture(texture);
        texture = null;
        resources.delete(resource);
      },
    };
    resources.add(resource);
    if (!lost) resource.build();
    return {
      draw(source, region) {
        if (lost || !texture || !shared.program || !shared.quad || region.width <= 0 || region.height <= 0) return;
        driver.textureSource(texture, source);
        driver.drawTexture(shared.program, shared.quad, texture, region);
      },
      dispose: () => resource.dispose(),
    };
  }

  return {
    get lost() {
      return lost;
    },
    createMesh,
    createTexture,
    createLayer,
    clear() {
      if (!lost && !disposed) driver.clear();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      for (const r of resources) r.dispose();
      if (program) driver.deleteProgram(program);
      program = null;
    },
  };
}
