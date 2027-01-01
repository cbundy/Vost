/** What FerroChart needs of the browser: WebGPU, or else WebGL2. */

interface Gpu {
  requestAdapter(): Promise<object | null>;
}

/** Whether the browser gives a WebGPU adapter, which FerroChart then draws with. */
export async function webgpuAdapter(navigator: object): Promise<boolean> {
  const { gpu } = navigator as { gpu?: Gpu };
  return !!(await gpu?.requestAdapter().catch(() => null));
}

/** Whether the browser can draw a FerroChart at all, asked once before the app renders. */
export async function ferroSupported(navigator: object, document: Pick<Document, 'createElement'>): Promise<boolean> {
  if (await webgpuAdapter(navigator)) return true;
  const gl = document.createElement('canvas').getContext('webgl2');
  // A page holds only about 16 contexts, so the probe's is given back at once.
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return gl !== null;
}
