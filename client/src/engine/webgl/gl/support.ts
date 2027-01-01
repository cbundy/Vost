/** Whether the browser can give the engine a context at all, asked once before the app renders. */
export function webglSupported(document: Pick<Document, 'createElement'>): boolean {
  const canvas = document.createElement('canvas');
  // The versions the engine's device tries, in its order (`dom.ts`).
  const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGLRenderingContext | null;
  // A page holds only about 16 contexts, so the probe's is given back at once.
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return gl !== null;
}
