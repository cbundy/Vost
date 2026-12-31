import { describe, expect, it, vi } from 'vitest';
import { createDevice } from './createDevice';

describe('createDevice', () => {
  it('is null when the browser gives no context', () => {
    const canvas = Object.assign(new EventTarget(), { getContext: () => null }) as unknown as HTMLCanvasElement;
    expect(createDevice(canvas, 'webgl2', () => {})).toBeNull();
  });

  it('gives the context back once when disposed', () => {
    const loseContext = vi.fn();
    const gl = new Proxy({} as Record<string, unknown>, {
      get: (_, name) => {
        if (name === 'getExtension') return (id: string) => (id === 'WEBGL_lose_context' ? { loseContext } : null);
        if (name === 'isContextLost') return () => false;
        return () => true;
      },
    });
    const canvas = Object.assign(new EventTarget(), { getContext: () => gl }) as unknown as HTMLCanvasElement;
    const device = createDevice(canvas, 'webgl2', () => {})!;
    expect(device.lost).toBe(false);
    expect(loseContext).not.toHaveBeenCalled();
    device.dispose();
    device.dispose();
    expect(loseContext).toHaveBeenCalledTimes(1);
  });
});
