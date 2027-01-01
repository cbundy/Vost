/**
 * The one TapeDelta chart behind an `IChartApi`. lightweight-charts makes a chart at once and TapeDelta after its engine
 * is downloaded, so the parts keep what is asked in between and hand it over when it is there.
 */
import { createChartBridge, type ChartEngine as Engine } from 'kline-orderbook-chart';

export interface Handle {
  /** Null until the engine is there, and after `remove`. */
  engine(): Engine | null;
  remove(): void;
}

export function makeHandle(canvas: HTMLCanvasElement, onReady: (engine: Engine) => void): Handle {
  let engine: Engine | null = null;
  let removed = false;
  // No `licenseKey`: the chart runs the free tier, with its brand mark. The app has its own keyboard shortcuts.
  createChartBridge(canvas, { keyboard: false, drawingDefaultsStorage: 'none' }).then(
    (made) => {
      if (removed) return made.destroy();
      engine = made;
      onReady(made);
    },
    (error: unknown) => console.error('TapeDelta could not start', error),
  );
  return {
    engine: () => engine,
    remove() {
      removed = true;
      engine?.destroy();
      engine = null;
    },
  };
}
