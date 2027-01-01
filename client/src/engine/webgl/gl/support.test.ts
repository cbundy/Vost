import { describe, expect, it, vi } from 'vitest';
import { webglSupported } from './support';

/** A document whose canvas gives a context for the named versions only. */
function browser(versions: string[]) {
  const loseContext = vi.fn();
  const asked: string[] = [];
  const getContext = (version: string) => {
    asked.push(version);
    return versions.includes(version) ? { getExtension: (name: string) => (name === 'WEBGL_lose_context' ? { loseContext } : null) } : null;
  };
  const createElement = vi.fn(() => ({ getContext }));
  return { document: { createElement } as unknown as Document, createElement, asked, loseContext };
}

describe('webglSupported', () => {
  it('takes webgl2 first and gives the context back', () => {
    const b = browser(['webgl2', 'webgl']);
    expect(webglSupported(b.document)).toBe(true);
    expect(b.createElement).toHaveBeenCalledWith('canvas');
    expect(b.asked).toEqual(['webgl2']);
    expect(b.loseContext).toHaveBeenCalledTimes(1);
  });
  it('falls back to webgl and gives that context back', () => {
    const b = browser(['webgl']);
    expect(webglSupported(b.document)).toBe(true);
    expect(b.asked).toEqual(['webgl2', 'webgl']);
    expect(b.loseContext).toHaveBeenCalledTimes(1);
  });
  it('is false with neither', () => {
    const b = browser([]);
    expect(webglSupported(b.document)).toBe(false);
    expect(b.asked).toEqual(['webgl2', 'webgl']);
    expect(b.loseContext).not.toHaveBeenCalled();
  });
});
