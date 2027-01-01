import { type ReactNode } from 'react';
import { ChartEngineUnavailableError } from '../lib/chartEngine';
import EngineUnavailable from './EngineUnavailable';
import StartupError from './StartupError';

/** `unavailable`: this browser cannot run the page's chart engine. */
export type StartupStatus = 'loading' | 'ready' | 'failed' | 'unavailable';

/** Runs the start-up load and holds its status; `retry()` runs the load again. */
export function createStartup(load: () => Promise<void>) {
  let status: StartupStatus = 'loading';
  let unavailable: ChartEngineUnavailableError | null = null;
  const listeners = new Set<() => void>();
  const set = (next: StartupStatus) => {
    status = next;
    for (const l of [...listeners]) l();
  };
  const run = () => {
    set('loading');
    load().then(
      () => set('ready'),
      (reason) => {
        if (reason instanceof ChartEngineUnavailableError) unavailable = reason;
        set(unavailable ? 'unavailable' : 'failed');
      },
    );
  };
  run();
  return {
    status: () => status,
    /** Why the status is `unavailable`, else null. */
    unavailable: () => unavailable,
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    retry: () => {
      if (status === 'failed') run();
    },
  };
}

interface StartupViewProps {
  status: StartupStatus;
  unavailable?: ChartEngineUnavailableError | null;
  onRetry: () => void;
  page: () => ReactNode;
}

/**
 * The page once the settings are loaded, the error page when the server cannot be reached, what the page's chart engine
 * needs when the browser cannot run it, nothing while loading.
 */
export function StartupView({ status, unavailable, onRetry, page }: StartupViewProps) {
  if (status === 'ready') return <>{page()}</>;
  if (status === 'failed') return <StartupError onRetry={onRetry} />;
  if (unavailable) return <EngineUnavailable error={unavailable} />;
  return null;
}
