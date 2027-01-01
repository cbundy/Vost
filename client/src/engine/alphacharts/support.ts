/** What alphacharts needs of the browser: WebGL, or else a 2D canvas, which it falls back to by itself. */

/** Whether the browser can draw an alphacharts chart at all, asked once before the app renders. */
export function alphaSupported(document: Pick<Document, 'createElement'>): boolean {
  // A canvas gives one kind of context only, so each is asked of a canvas of its own.
  const probe = (type: string) => document.createElement('canvas').getContext(type) as WebGLRenderingContext | null;
  const gl = probe('webgl2') ?? probe('webgl');
  // A page holds only about 16 contexts, so the probe's is given back at once.
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return gl !== null || probe('2d') !== null;
}
