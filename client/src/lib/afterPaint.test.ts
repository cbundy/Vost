import { afterEach, describe, expect, it, vi } from 'vitest';
import { afterPaint } from './afterPaint';

/** Whether the promise has resolved by now. */
function track(promise: Promise<void>): () => boolean {
  let done = false;
  void promise.then(() => {
    done = true;
  });
  return () => done;
}

describe('afterPaint', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const page = (hidden: boolean) => {
    vi.useFakeTimers();
    const frames: Array<() => void> = [];
    vi.stubGlobal('document', { hidden });
    vi.stubGlobal('requestAnimationFrame', (fn: () => void) => frames.push(fn));
    return frames;
  };

  it('resolves only after the next frame and a task behind it', async () => {
    const frames = page(false);
    const done = track(afterPaint());
    await vi.advanceTimersByTimeAsync(50);
    expect(done()).toBe(false);
    frames[0]();
    await Promise.resolve();
    expect(done()).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(done()).toBe(true);
  });
  it('carries on when no frame comes', async () => {
    page(false);
    const done = track(afterPaint());
    await vi.advanceTimersByTimeAsync(100);
    expect(done()).toBe(true);
  });
  it('does not wait in a hidden tab', async () => {
    const frames = page(true);
    await afterPaint();
    expect(frames).toHaveLength(0);
  });
});
