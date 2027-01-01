/** The contract between a chart engine and the conformance suite in `conformance.ts`; README.md says how to use it. */
import type { ChartOptions, DeepPartial, IChartApi } from 'lightweight-charts';
import type { ChartEngine } from '../../lib/chartEngine';

/** Who delivers an entry of the chart inventory: the engine itself, or the shared overlay over it. */
export type Provision = 'native' | 'overlay';

export interface EngineAdapter extends ChartEngine {
  /** Every entry of `webgl/API.md`, by its key (`entryKeys` in `apiEntries.ts`). */
  provides: Record<string, Provision>;
}

export interface MountedChart {
  chart: IChartApi;
  /** The container the chart was made in. */
  element: HTMLElement;
  /** Runs the engine's pending frames and timers until it is at rest. */
  flush(): void;
  /** The user's mouse over the first pane, in the pane's own coordinates. */
  pointer: {
    move(x: number, y: number): void;
    click(x: number, y: number): void;
  };
  /** The texts the chart has written on screen since the last call. */
  drawnText(): string[];
}

export interface ConformanceHarness {
  /** A chart 800 by 400 pixels, made by the adapter's `createChart` with `options` on top. */
  mount(options?: DeepPartial<ChartOptions>): MountedChart;
}
