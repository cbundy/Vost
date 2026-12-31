import { type ReactNode } from 'react';
import { ChartEngineUnavailableError } from '../lib/chartEngine';
import EngineUnavailable from './EngineUnavailable';
import StartupError from './StartupError';

/** `unavailable`: this browser cannot run the page's chart engine. */
export type StartupStatus = 'loading' | 'ready' | 'failed' | 'unavailable';

/** Runs the start-up load and holds its status; `retry()` runs the load again. */
export function createStartup(load: () => Promise<void>) {
  let status: StartupStatus = 'loading';
  const listeners = new Set<() => void>();
  const set = (next: StartupStatus) => {
    status = next;
    for (const l of [...listeners]) l();
  };
  const run = () => {
    set('loading');
    load().then(
      () => set('ready'),
      (reason) => set(reason instanceof ChartEngineUnavailableError ? 'unavailable' : 'failed'),
    );
  };
  run();
  return {
    status: () => status,
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    retry: () => {
      if (status === 'failed') run();
    },
  };
}

/**
 * The page once the settings are loaded, the error page when the server cannot be reached, the WebGL message when the
 * browser cannot run the page's chart engine, nothing while loading.
 */
export function StartupView({ status, onRetry, page }: { status: StartupStatus; onRetry: () => void; page: () => ReactNode }) {
  if (status === 'ready') return <>{page()}</>;
  if (status === 'failed') return <StartupError onRetry={onRetry} />;
  if (status === 'unavailable') return <EngineUnavailable />;
  return null;
}
