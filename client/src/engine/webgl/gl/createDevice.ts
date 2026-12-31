import { createGlDevice, type GlDevice } from './device';
import { webglDriver, type WebGlContext } from './webglDriver';

export type WebGlVersion = 'webgl' | 'webgl2';

/** The device drawing on `canvas`, or null when the browser gives no context of that version. */
export function createDevice(canvas: HTMLCanvasElement, version: WebGlVersion, repaint: () => void): GlDevice | null {
  const gl = canvas.getContext(version, { alpha: true, premultipliedAlpha: true, antialias: true }) as WebGlContext | null;
  return gl ? createGlDevice(canvas, webglDriver(gl), repaint) : null;
}
