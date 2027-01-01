import { StrictMode, Suspense, lazy, useSyncExternalStore, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { StartupView, createStartup } from './components/Startup';
import { hydrate } from './lib/storage';
import { applyStoredTheme } from './state/store';
import { isStrategyMakerPath } from './lib/route';
import { engineForPath, loadChartEngine } from './lib/chartEngine';

// The strategy maker page is its own chunk and shares nothing with the chart app.
const StrategyMakerPage = lazy(() => import('./strategyMaker/StrategyMakerPage'));

/** The page for a path. The engine pages (`/webgl` to `/webgl7`) are the chart app too: only the chart engine differs. */
export function pageFor(pathname: string): ReactNode {
  if (isStrategyMakerPath(pathname))
    return (
      <Suspense fallback={null}>
        <StrategyMakerPage />
      </Suspense>
    );
  return <App />;
}

function Startup({ startup, page }: { startup: ReturnType<typeof createStartup>; page: () => ReactNode }) {
  const status = useSyncExternalStore(startup.subscribe, startup.status);
  return <StartupView status={status} unavailable={startup.unavailable()} onRetry={startup.retry} page={page} />;
}

/** Loads the saved settings, then applies the saved theme so the first paint already has it. */
async function hydrateWithTheme(): Promise<void> {
  await hydrate();
  applyStoredTheme();
}

/** What the page needs before it renders: the chart engine for its address, and the saved settings. */
async function load(pathname: string): Promise<void> {
  await Promise.all([loadChartEngine(engineForPath(pathname)), hydrateWithTheme()]);
}

export function start(root: HTMLElement): void {
  createRoot(root).render(
    <StrictMode>
      <Startup startup={createStartup(() => load(location.pathname))} page={() => pageFor(location.pathname)} />
    </StrictMode>,
  );
}
