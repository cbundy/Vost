/**
 * The one TapeDelta chart behind an `IChartApi`. lightweight-charts makes a chart at once and TapeDelta after its engine
 * is downloaded, so the parts keep what is asked in between and hand it over when it is there.
 */
import { createChartBridge, type ChartEngine as Engine } from 'kline-orderbook-chart';

export interface Handle {
  /** Null until the engine is there, and after `remove`. */
  engine(): Engine | null;
  /** Tells `listener` after the visible times, the prices or the price pane's place have changed. Returns the unsubscribe. */
  onViewChange(listener: () => void): () => void;
  remove(): void;
}

/** What places everything on the chart: the visible window and the price pane. */
function viewOf(engine: Engine): string {
  const range = engine.getVisibleRange();
  const rect = engine.getPaneState().find((pane) => pane.key === 'main')?.rect;
  return `${range?.from} ${range?.to} ${range?.priceLow} ${range?.priceHigh} ${rect?.join(' ')}`;
}

export function makeHandle(canvas: HTMLCanvasElement, onReady: (engine: Engine) => void): Handle {
  let engine: Engine | null = null;
  let removed = false;
  let last = '';
  const listeners = new Set<() => void>();
  // Called after every painted frame, moved or not, so only a change is passed on.
  const look = () => {
    const view = engine ? viewOf(engine) : last;
    if (view === last) return;
    last = view;
    for (const listener of [...listeners]) listener();
  };
  // No `licenseKey`: the chart runs the free tier, with its brand mark. The app has its own keyboard shortcuts.
  createChartBridge(canvas, { keyboard: false, drawingDefaultsStorage: 'none' }).then(
    (made) => {
      if (removed) return made.destroy();
      engine = made;
      // The engine keeps one callback of each: these are the adapter's, and everything in it listens here.
      made.onVisibleRangeChange(look);
      made.onPostRender(look);
      onReady(made);
    },
    (error: unknown) => console.error('TapeDelta could not start', error),
  );
  return {
    engine: () => engine,
    onViewChange(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    remove() {
      removed = true;
      listeners.clear();
      engine?.onVisibleRangeChange(null);
      engine?.onPostRender(null);
      engine?.destroy();
      engine = null;
    },
  };
}
