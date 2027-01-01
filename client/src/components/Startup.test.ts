import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ChartEngineUnavailableError } from '../lib/chartEngine';
import StartupError from './StartupError';
import { StartupView, createStartup } from './Startup';

const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe('start-up', () => {
  it('a failed load shows the error page and builds no page; Retry runs the load again', async () => {
    let up = false;
    const load = vi.fn(() => (up ? Promise.resolve() : Promise.reject(new Error('down'))));
    const page = vi.fn(() => createElement('main', null, 'the chart app'));
    const startup = createStartup(load);
    const seen: string[] = [];
    startup.subscribe(() => seen.push(startup.status()));
    expect(startup.status()).toBe('loading');
    await settle();
    expect(startup.status()).toBe('failed');

    const failed = renderToStaticMarkup(createElement(StartupView, { status: startup.status(), onRetry: startup.retry, page }));
    expect(failed).toContain('The Vost server cannot be reached');
    expect(failed).toContain('Retry');
    expect(page).not.toHaveBeenCalled();

    // the Retry button runs the start-up again
    const button = (StartupError({ onRetry: startup.retry }) as any).props.children.find((c: any) => c?.type === 'button');
    up = true;
    button.props.onClick();
    await settle();
    expect(load).toHaveBeenCalledTimes(2);
    expect(startup.status()).toBe('ready');
    expect(seen).toEqual(['failed', 'loading', 'ready']);
    expect(renderToStaticMarkup(createElement(StartupView, { status: 'ready', onRetry: startup.retry, page }))).toContain('the chart app');
  });

  it('an engine the browser cannot run shows the WebGL message with a link to / and no Retry', async () => {
    const load = vi.fn(() => Promise.reject(new ChartEngineUnavailableError('/webgl', "Vost's own WebGL engine", 'WebGL')));
    const page = vi.fn(() => createElement('main'));
    const startup = createStartup(load);
    await settle();
    expect(startup.status()).toBe('unavailable');

    const html = renderToStaticMarkup(createElement(StartupView, { status: startup.status(), unavailable: startup.unavailable(), onRetry: startup.retry, page }));
    expect(html).toContain('needs WebGL');
    expect(html).toContain('/webgl draws the chart with Vost&#x27;s own WebGL engine');
    expect(html).toContain('href="/"');
    expect(html).not.toContain('Retry');
    expect(html).not.toContain('<button');
    expect(html).not.toContain('cannot be reached');
    expect(page).not.toHaveBeenCalled();
    startup.retry();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('names the page, the engine and what it needs of the browser for each engine', async () => {
    const startup = createStartup(() => Promise.reject(new ChartEngineUnavailableError('/webgl3', 'FerroChart', 'WebGPU or WebGL2')));
    await settle();
    const html = renderToStaticMarkup(
      createElement(StartupView, { status: startup.status(), unavailable: startup.unavailable(), onRetry: startup.retry, page: () => null }),
    );
    expect(html).toContain('This page needs WebGPU or WebGL2');
    expect(html).toContain('/webgl3 draws the chart with FerroChart, and this browser gives it no WebGPU or WebGL2');
    expect(html).not.toContain('/webgl draws');
  });

  it('shows nothing while loading, and Retry does nothing then', async () => {
    const load = vi.fn(() => new Promise<void>(() => {}));
    const startup = createStartup(load);
    expect(renderToStaticMarkup(createElement(StartupView, { status: startup.status(), onRetry: startup.retry, page: () => createElement('main') }))).toBe('');
    startup.retry();
    expect(load).toHaveBeenCalledTimes(1);
  });
});
