/**
 * The primitive GPU calls the device is built on. `webglDriver.ts` makes them on a real context; `fakeGl.ts` records
 * them for tests. Handles are opaque: only the driver that made one can use it.
 */
export type ShaderHandle = object;
export type ProgramHandle = object;
export type BufferHandle = object;
export type TextureHandle = object;

export type ShaderKind = 'vertex' | 'fragment';

/** A rectangle of the canvas in device pixels, measured from its top left. */
export interface Region {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A 2D canvas whose picture becomes a texture. */
export type TextureSource = HTMLCanvasElement;

export interface GlDriver {
  isContextLost(): boolean;
  createShader(kind: ShaderKind, source: string): ShaderHandle;
  deleteShader(shader: ShaderHandle): void;
  createProgram(vertex: ShaderHandle, fragment: ShaderHandle): ProgramHandle;
  deleteProgram(program: ProgramHandle): void;
  createBuffer(): BufferHandle;
  deleteBuffer(buffer: BufferHandle): void;
  /** Allocates the buffer's storage anew and fills it. */
  bufferData(buffer: BufferHandle, data: Float32Array): void;
  /** Overwrites part of the storage, starting `byteOffset` bytes in. */
  bufferSubData(buffer: BufferHandle, byteOffset: number, data: Float32Array): void;
  createTexture(): TextureHandle;
  deleteTexture(texture: TextureHandle): void;
  textureImage(texture: TextureHandle, width: number, height: number, rgba: Uint8Array): void;
  /** Uploads a canvas' picture, premultiplied by its alpha as the frame is blended. */
  textureSource(texture: TextureHandle, source: TextureSource): void;
  /** Makes the whole canvas transparent. */
  clear(): void;
  /** Draws `vertexCount` vertices of the buffer as triangles, placed in and clipped to the region. */
  drawTriangles(program: ProgramHandle, buffer: BufferHandle, vertexCount: number, region: Region): void;
  /** Blends the texture over the region, one texel to a pixel when their sizes agree. `quad` holds `QUAD`. */
  drawTexture(program: ProgramHandle, quad: BufferHandle, texture: TextureHandle, region: Region): void;
}
