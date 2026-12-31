import { createGlDevice, type GlDevice } from './device';
import { webglDriver, type WebGlContext } from './webglDriver';

export type WebGlVersion = 'webgl' | 'webgl2';

/**
 * The device drawing on `canvas`, or null when the browser gives no context of that version. Disposing it gives the
 * context back at once: a page holds only about 16, fewer than the charts it may open and close.
 */
export function createDevice(canvas: HTMLCanvasElement, version: WebGlVersion, repaint: () => void): GlDevice | null {
  const gl = canvas.getContext(version, { alpha: true, premultipliedAlpha: true, antialias: true }) as WebGlContext | null;
  if (!gl) return null;
  const device = createGlDevice(canvas, webglDriver(gl), repaint);
  let released = false;
  return Object.assign(Object.create(device) as GlDevice, {
    dispose() {
      device.dispose();
      if (released) return;
      released = true;
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  });
}
