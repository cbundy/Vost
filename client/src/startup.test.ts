import { isValidElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { chartEngine, setChartEngine } from './lib/chartEngine';
import { pageFor, start } from './startup';

const render = vi.hoisted(() => vi.fn());
vi.mock('react-dom/client', () => ({ createRoot: () => ({ render }) }));

const typeOf = (pathname: string) => {
  const page = pageFor(pathname);
  if (!isValidElement(page)) throw new Error(`no page for ${pathname}`);
  return page.type;
};

afterEach(() => {
  setChartEngine('lwc');
  vi.unstubAllGlobals();
});

describe('pageFor', () => {
  it('opens the chart app on /webgl and /webgl2, as on /', () => {
    for (const p of ['/webgl', '/webgl/', '/webgl2', '/webgl2/']) expect(typeOf(p)).toBe(typeOf('/'));
    expect(typeOf('/strategy-maker')).not.toBe(typeOf('/'));
  });
});

describe('start', () => {
  it('chooses the chart engine for the address before it renders', () => {
    for (const [pathname, id] of [['/webgl', 'webgl'], ['/webgl2/', 'webgl2'], ['/', 'lwc']]) {
      vi.stubGlobal('location', { pathname });
      let atRender: string | undefined;
      render.mockImplementationOnce(() => {
        atRender = chartEngine();
      });
      start({} as HTMLElement);
      expect(atRender).toBe(id);
    }
  });
});
