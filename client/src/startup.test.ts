import { isValidElement, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { createStartup } from './components/Startup';
import { CHART_ENGINE_LOADERS, chartEngine, loadChartEngine, type ChartEngine } from './lib/chartEngine';
import { pageFor, start } from './startup';

const render = vi.hoisted(() => vi.fn());
vi.mock('react-dom/client', () => ({ createRoot: () => ({ render }) }));
const hydrate = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('./lib/storage', async (original) => ({ ...(await original<typeof import('./lib/storage')>()), hydrate }));

const typeOf = (pathname: string) => {
  const page = pageFor(pathname);
  if (!isValidElement(page)) throw new Error(`no page for ${pathname}`);
  return page.type;
};

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  render.mockReset();
  await loadChartEngine('lwc');
});

/** Starts the app at an address and hands back the startup task it renders with. */
function startAt(pathname: string): ReturnType<typeof createStartup> {
  vi.stubGlobal('location', { pathname });
  start({} as HTMLElement);
  const strict = render.mock.lastCall![0] as ReactElement<{ children: ReactElement<{ startup: ReturnType<typeof createStartup> }> }>;
  return strict.props.children.props.startup;
}

const engine: ChartEngine = { createChart: vi.fn() as never, createSeriesMarkers: vi.fn() as never };

describe('pageFor', () => {
  it('opens the chart app on every engine page, as on /', () => {
    for (const n of ['', '2', '3', '4', '5', '6', '7']) for (const p of [`/webgl${n}`, `/webgl${n}/`]) expect(typeOf(p)).toBe(typeOf('/'));
    expect(typeOf('/strategy-maker')).not.toBe(typeOf('/'));
  });
});

describe('start', () => {
  it('loads the chart engine for the address before the page renders', async () => {
    for (const [pathname, id] of [['/webgl', 'webgl'], ['/webgl2/', 'vela'], ['/webgl3', 'ferrochart'], ['/webgl4', 'alphacharts'], ['/webgl5', 'tradecanvas'], ['/', 'lwc']] as const) {
      let arrive!: (e: ChartEngine) => void;
      const loader = vi.spyOn(CHART_ENGINE_LOADERS, id).mockReturnValue(new Promise((resolve) => (arrive = resolve)));
      const startup = startAt(pathname);
      expect(loader).toHaveBeenCalledTimes(1);
      // The settings are loaded, but the engine is not: no page yet.
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(startup.status()).toBe('loading');
      arrive(engine);
      await vi.waitFor(() => expect(startup.status()).toBe('ready'));
      expect(chartEngine()).toBe(id);
      loader.mockRestore();
    }
  });

  it('waits for the settings too', async () => {
    let arrive!: () => void;
    hydrate.mockReturnValueOnce(new Promise<void>((resolve) => (arrive = resolve)));
    const startup = startAt('/webgl7');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(startup.status()).toBe('loading');
    arrive();
    await vi.waitFor(() => expect(startup.status()).toBe('ready'));
  });

  it('fails the start when the engine does not load, and loads it again on Retry', async () => {
    const loader = vi.spyOn(CHART_ENGINE_LOADERS, 'tradecanvas').mockRejectedValueOnce(new Error('chunk not found')).mockResolvedValue(engine);
    const startup = startAt('/webgl5');
    await vi.waitFor(() => expect(startup.status()).toBe('failed'));
    expect(chartEngine()).toBe('lwc');
    startup.retry();
    await vi.waitFor(() => expect(startup.status()).toBe('ready'));
    expect(loader).toHaveBeenCalledTimes(2);
    expect(chartEngine()).toBe('tradecanvas');
  });
});
