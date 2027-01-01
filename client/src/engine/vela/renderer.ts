/**
 * Vela's own renderer, held to what the adapter needs of it. This is the one file that reaches into members Vela does
 * not publish; `README.md` lists them. The version of `@luxalgo/vela` is pinned because of it.
 */
import { NativeRenderer, type IChartRenderer, type OHLCV } from '@luxalgo/vela';
import type { CrosshairMode } from 'lightweight-charts';

export interface Size {
  width: number;
  height: number;
}

export interface VelaScale {
  min: number;
  max: number;
  log?: boolean;
  invert?: boolean;
}

export interface Bounds {
  top: number;
  height: number;
}

type VelaAxisMode = 'price' | 'percent' | 'indexed';

export interface VelaPane {
  id: string;
  kind: 'price' | 'study';
  scale: VelaScale;
  scaleTarget: VelaScale;
  /** Set, Vela shows this range instead of fitting one. */
  manualScale: VelaScale | null;
  bounds: Bounds;
  heightWeight: number;
  /** What the percent modes measure from. */
  percentBaseline: number;
  /** `none` leaves the axis without labels. */
  axisFormat?: string;
  /** A study pane's own; the price pane's are the scene's. */
  scaleMode?: VelaAxisMode;
  logScale?: boolean;
  invert?: boolean;
}

/** The members of `NativeRenderer` the adapter uses, most of them private to Vela. */
export interface RendererInternals {
  wrapper: HTMLElement;
  plot: HTMLElement;
  dataCanvas: HTMLCanvasElement;
  coords: {
    width: number;
    height: number;
    logicalToX(logical: number): number;
    xToLogical(x: number): number;
    barCount: number;
    dpr: number;
    priceToY(price: number, scale: VelaScale, bounds: Bounds): number;
    yToPrice(y: number, scale: VelaScale, bounds: Bounds): number;
    getViewport(): { barSpacing: number; rightOffset: number };
    visibleLogicalRange(): { from: number; to: number };
  };
  scene: {
    panes: Map<string, VelaPane>;
    crosshair: { x: number; y: number } | null;
    scaleMode: VelaAxisMode;
    logScale: boolean;
    invertScale: boolean;
  };
  scheduler: { level: number; flushNow(level: number): void; invalidate(level: number): void };
  chromeCanvas: HTMLCanvasElement;
  /** The crosshair's canvas. */
  cursorCanvas: HTMLCanvasElement;
  /** A canvas sized, styled and watched as Vela's own in `plot`. */
  createPlotCanvas(): HTMLCanvasElement;
  /** The canvases under the axes, which a screenshot draws in this order. */
  canvasPile(): HTMLCanvasElement[];
  chrome: {
    render(...args: unknown[]): void;
    /** The price labels Vela has put on the pane's axis. */
    axisChips(paneId: string): { top: number; height: number }[];
  };
  priceAxisTicks: { ticksFor(scene: unknown, pane: VelaPane, coords: unknown): unknown };
  input: {
    deps: Record<string, (...args: any[]) => unknown>;
    dragging: boolean;
    region: string;
  };
  scrollButton: HTMLElement | null;
  axisScaleButtons: { destroy(): void } | null;
  paneControls: { destroy(): void } | null;
  bars: OHLCV[];
  resize(): void;
  applyViewport(viewport: { barSpacing: number; rightOffset: number }): void;
  applyConfig(config: object): void;
  applyFeature(key: string, value: unknown): void;
  ensurePane(pane: { id: string; kind: 'study'; order: number; heightWeight: number }): void;
  removePane(id: string): void;
  setPaneHeightWeight(id: string, weight: number): void;
  computeScales(): void;
  setManualScale(pane: VelaPane, scale: VelaScale): void;
  setHolderAuto(pane: VelaPane, auto: boolean): void;
  beginPricePan(y: number, unlock?: boolean): boolean;
  setExternalCrosshair(time: number | null, price?: number | null): void;
  screenshotCanvas(): HTMLCanvasElement | null;
  setLoading(loading: boolean): void;
  paintData(): void;
  handlePointerMove(x: number | null, y: number | null): void;
  handleClick(x: number, y: number): void;
  dataDblClick(x: number, y: number): void;
}

/** The interaction options of the chart, as the adapter reads them on every input. */
export interface Interaction {
  crosshair: { mode: CrosshairMode };
  handleScroll: { mouseWheel: boolean; pressedMouseMove: boolean; horzTouchDrag: boolean; vertTouchDrag: boolean };
  handleScale: {
    mouseWheel: boolean;
    pinch: boolean;
    axisPressedMouseMove: { time: boolean; price: boolean };
    axisDoubleClickReset: { time: boolean; price: boolean };
  };
  kineticScroll: { touch: boolean; mouse: boolean };
}

export interface RendererHooks {
  /** The size of the element Vela is mounted in. */
  size(): Size;
  interaction(): Interaction;
  /** Whether the pointer now down or over the chart is a finger. */
  touching(): boolean;
  /** Vela has drawn its data: the view and the price scales are what is on screen. */
  painted(): void;
  /** Vela is about to set the panes' scales: the adapter gives it the ranges. */
  fit(): void;
  /** Vela has set the panes' scales, and what it derives from them is overwritten here. */
  fitted(): void;
  /** Vela has drawn the axes. */
  axesDrawn(): void;
  /** Runs `ticks`, which writes the labels of the pane's axis. */
  labelling(pane: VelaPane, ticks: () => unknown): unknown;
  /** The user dragged or wheeled the pane's axis, or dragged the pane up or down, to this range. */
  userScaled(pane: VelaPane, scale: VelaScale): void;
  /** The user double-clicked the pane's axis. */
  userReset(pane: VelaPane): void;
  /** Whether a vertical drag of the plot at `y` moves prices. */
  pans(y: number): boolean;
  /** The pointer moved over the chart, or left it (`null`). */
  pointerMoved(x: number | null, y: number | null): void;
  clicked(x: number, y: number): void;
}

/**
 * Lets a user's drag, wheel or double click move the view only as `handleScroll`, `handleScale` and `kineticScroll`
 * allow. `apply` moves the view for all of the drags and the wheel scroll; the region of the press says which.
 */
function gate({ input }: RendererInternals, hooks: RendererHooks): void {
  const { deps } = input;
  const only = (name: string, allowed: () => boolean) => {
    const run = deps[name];
    deps[name] = (...args) => (allowed() ? run(...args) : undefined);
  };
  const scroll = () => hooks.interaction().handleScroll;
  const scale = () => hooks.interaction().handleScale;
  const drag = () => (hooks.touching() ? scroll().horzTouchDrag : scroll().pressedMouseMove);
  only('apply', () => {
    if (!input.dragging) return scroll().mouseWheel;
    if (input.region === 'time') return scale().axisPressedMouseMove.time;
    if (input.region === 'pinch') return scale().pinch;
    return drag();
  });
  only('zoomTo', () => scale().mouseWheel);
  for (const name of ['beginPriceScale', 'priceScaleBy']) {
    only(name, () => (input.dragging ? scale().axisPressedMouseMove.price : scale().mouseWheel));
  }
  for (const name of ['beginPricePan', 'pricePanBy']) {
    only(name, () => (hooks.touching() ? scroll().vertTouchDrag : scroll().pressedMouseMove));
  }
  only('resetPriceScale', () => scale().axisDoubleClickReset.price);
  only('resetView', () => scale().axisDoubleClickReset.time);
  only('fling', () => hooks.interaction().kineticScroll.touch && scroll().horzTouchDrag);
}

/** Vela's chrome that the app draws itself, or has no use for. The attribution mark is not among it, and stays. */
function withoutChrome(renderer: RendererInternals): void {
  renderer.scrollButton?.remove();
  renderer.scrollButton = null;
  renderer.axisScaleButtons?.destroy();
  renderer.axisScaleButtons = null;
  renderer.paneControls?.destroy();
  renderer.paneControls = null;
  // The loading dots: Vela waits for a data provider that the adapter never gives it.
  renderer.setLoading = () => {};
  // A double click in the plot folds or maximizes panes.
  renderer.dataDblClick = () => {};
  renderer.applyFeature('countdown', false);
  renderer.applyFeature('keyboard', false);
  renderer.applyFeature('historyChords', false);
  renderer.applyFeature('timezone', 'UTC');
  // As lightweight-charts: the wheel zooms about the bar under the pointer, not the right edge.
  renderer.applyFeature('zoomAnchor', 'cursor');
}

/** Vela's panes show the ranges the adapter gives them, and a user's gesture on one is reported to it. */
function takeScales(renderer: RendererInternals, hooks: RendererHooks): void {
  const compute = renderer.computeScales.bind(renderer);
  renderer.computeScales = () => {
    hooks.fit();
    compute();
    hooks.fitted();
  };
  const { chrome, priceAxisTicks } = renderer;
  const draw = chrome.render.bind(chrome);
  chrome.render = (...args) => {
    draw(...args);
    hooks.axesDrawn();
  };
  const ticksFor = priceAxisTicks.ticksFor.bind(priceAxisTicks);
  priceAxisTicks.ticksFor = (scene, pane, coords) => hooks.labelling(pane, () => ticksFor(scene, pane, coords));
  // Only Vela's own gestures call these: the adapter writes the panes' ranges directly.
  const manual = renderer.setManualScale.bind(renderer);
  renderer.setManualScale = (pane, scale) => {
    manual(pane, scale);
    hooks.userScaled(pane, scale);
  };
  const auto = renderer.setHolderAuto.bind(renderer);
  renderer.setHolderAuto = (pane, on) => {
    auto(pane, on);
    if (on) hooks.userReset(pane);
  };
  // Every pane's range is set, which to Vela is a pane that can be dragged.
  const pan = renderer.beginPricePan.bind(renderer);
  renderer.beginPricePan = (y, unlock) => hooks.pans(y) && pan(y, unlock);
}

/** A renderer class for one chart, and the instance Vela makes of it. */
export function adapterRenderer(hooks: RendererHooks) {
  let instance: RendererInternals | undefined;
  class AdapterRenderer extends NativeRenderer {
    mount(container: HTMLElement, theme: Parameters<IChartRenderer['mount']>[1]): void {
      super.mount(container, theme);
      const self = this as unknown as RendererInternals;
      instance = self;
      // The adapter sizes the element itself, so it need not wait for, or rely on, the browser's layout of it.
      Object.defineProperties(self.wrapper, {
        clientWidth: { configurable: true, get: () => hooks.size().width },
        clientHeight: { configurable: true, get: () => hooks.size().height },
      });
      const rect = self.plot.getBoundingClientRect.bind(self.plot);
      self.plot.getBoundingClientRect = () => {
        const { left, top } = rect();
        const { width, height } = hooks.size();
        return { left, top, x: left, y: top, width, height, right: left + width, bottom: top + height, toJSON: () => ({}) };
      };
      // Vela sets a crosshair cursor here. The cursor is the app's, set on the chart's container, as for the library.
      self.wrapper.style.cursor = '';
      withoutChrome(self);
      gate(self, hooks);
      takeScales(self, hooks);
      const paint = self.paintData.bind(self);
      self.paintData = () => {
        paint();
        hooks.painted();
      };
      const move = self.handlePointerMove.bind(self);
      self.handlePointerMove = (x, y) => {
        move(x, y);
        hooks.pointerMoved(x, y);
      };
      const click = self.handleClick.bind(self);
      self.handleClick = (x, y) => {
        click(x, y);
        hooks.clicked(x, y);
      };
      self.resize();
    }
  }
  return {
    Renderer: AdapterRenderer,
    get(): RendererInternals {
      if (!instance) throw new Error('Vela did not mount its renderer');
      return instance;
    },
  };
}
