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

interface Scale {
  min: number;
  max: number;
  log?: boolean;
}

export interface PricePane {
  scale: Scale;
  bounds: { top: number; height: number };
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
    priceToY(price: number, scale: Scale, bounds: PricePane['bounds']): number;
    yToPrice(y: number, scale: Scale, bounds: PricePane['bounds']): number;
    getViewport(): { barSpacing: number; rightOffset: number };
    visibleLogicalRange(): { from: number; to: number };
  };
  scene: { panes: Map<string, PricePane>; crosshair: { x: number; y: number } | null };
  scheduler: { level: number; flushNow(level: number): void; invalidate(level: number): void };
  priceAuto: boolean;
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
  setPriceAuto(auto: boolean): void;
  setManualScale(pane: PricePane, scale: Scale): void;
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
  /** Vela has drawn its data: the view and the price scale are what is on screen. */
  painted(): void;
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
      withoutChrome(self);
      gate(self, hooks);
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
