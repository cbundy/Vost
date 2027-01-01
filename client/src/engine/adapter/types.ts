/** The contract between a chart engine and the conformance suite in `conformance.ts`; README.md says how to use it. */
import type {
  AutoscaleInfoProvider,
  ChartOptions,
  DeepPartial,
  IChartApi,
  ISeriesApi,
  Logical,
  LogicalRange,
  SeriesType,
  Time,
} from 'lightweight-charts';
import type { ChartEngine } from '../../lib/chartEngine';
import type { CustomPaneView } from './overlayCustomSeries';
import type { Area } from './paneViews';

/**
 * Who delivers an entry of the chart inventory: the engine itself, or the shared overlay over it. 'absent' is neither:
 * the engine still accepts the call without throwing, and does not do what it asks.
 */
export type Provision = 'native' | 'overlay' | 'absent';

/** One pane of the engine's chart, its rectangles in CSS pixels from the top left of the surface's `element`. */
export interface OverlayPane {
  /** The element that holds the pane and hears the pointer over it; null until the engine has made it. */
  element: HTMLElement | null;
  rect: Area;
  /** Null when the pane shows no axis on that side. */
  leftAxis: Area | null;
  rightAxis: Area | null;
}

/** What the overlay reads of one series of the engine's chart, and the one thing it sets on it. */
export interface OverlaySeries {
  priceToCoordinate(price: number): number | null;
  data(): readonly { time: Time }[];
  /** Makes the provider the one the series' price scale fits itself with; undefined gives the series' own fit. */
  setAutoscaleProvider(provider: AutoscaleInfoProvider | undefined): void;
}

/** What the overlay reads of an engine's chart to draw over it. `surfaceFromChart` in `overlay.ts` is the default. */
export interface OverlaySurface {
  /** The engine's element that the overlay's canvases are laid over, and that the rectangles are measured from. */
  element: HTMLElement;
  panes(): readonly OverlayPane[];
  timeAxis(): Area | null;
  /** From the left of the panes, as for the two below. */
  timeToCoordinate(time: Time): number | null;
  logicalToCoordinate(logical: Logical): number | null;
  visibleLogicalRange(): LogicalRange | null;
  barSpacing(): number;
  series(series: ISeriesApi<SeriesType, Time>): OverlaySeries;
  /** Parts of `element` the overlay leaves clear, whatever it is asked to draw there, such as an engine's brand mark. */
  keepClear?(): readonly Area[];
  /**
   * Calls `handler` when what is on screen may have moved: the visible range, the size, or the data of any series
   * asked of `series`. Returns the unsubscribe.
   */
  subscribeRedraw(handler: () => void): () => void;
}

/** Makes the surface of a chart that `createChart` has just made in `container`. */
export type SurfaceFor = (chart: IChartApi, container: HTMLElement) => OverlaySurface;

/** What an engine tells the overlay of what it does itself, beyond where things are on its chart. */
export interface OverlayOptions {
  /**
   * True for a custom series the engine draws itself: the view and options go to the engine's `addCustomSeries`, and
   * the overlay treats what it returns as any other of the engine's series. The overlay draws the rest.
   */
  ownsCustomSeries?: (view: CustomPaneView, options?: object) => boolean;
}

export interface EngineAdapter extends ChartEngine, OverlayOptions {
  /** Every entry of `webgl/API.md`, by its key (`entryKeys` in `apiEntries.ts`). */
  provides: Record<string, Provision>;
  /** The engine's own surface for the overlay, where the default one does not serve. */
  overlaySurface?: SurfaceFor;
}

export interface MountedChart {
  chart: IChartApi;
  /** The container the chart was made in. */
  element: HTMLElement;
  /**
   * Runs the engine's pending frames and timers until it is at rest. An engine that starts up asynchronously returns a
   * promise, which the suite waits for.
   */
  flush(): void | Promise<void>;
  /** The user's mouse over the first pane, in the pane's own coordinates. */
  pointer: {
    move(x: number, y: number): void;
    click(x: number, y: number): void;
  };
  /** The texts the chart has written on screen since the last call. */
  drawnText(): string[];
}

export interface ConformanceHarness {
  /**
   * A chart 800 by 400 pixels, made by `engine.createChart` with `options` on top. `engine` is the adapter under test,
   * wrapped in the overlay where the adapter leaves an entry to it.
   */
  mount(options: DeepPartial<ChartOptions> | undefined, engine: ChartEngine): MountedChart;
}
