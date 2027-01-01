/**
 * The drawing layer any engine can use: `withOverlay` gives an engine's charts the primitives, markers, price lines and
 * custom series it has none of, drawn on 2D canvases laid over its chart, placed by what an `OverlaySurface` reports.
 * A custom series the engine claims (`OverlayOptions`) is the engine's own.
 * Everything else goes to the engine's chart and series as it is. README.md says what an engine has to give.
 */
import type {
  AutoscaleInfo,
  AutoscaleInfoProvider,
  IChartApi,
  IPaneApi,
  IPriceLine,
  ISeriesApi,
  MouseEventParams,
  SeriesType,
  Time,
} from 'lightweight-charts';
import type { ChartEngine } from '../../lib/chartEngine';
import { createOverlayCustomSeries, type CustomPaneView, type OverlayCustomSeries } from './overlayCustomSeries';
import { createOverlayPriceLines, type OverlayPriceLines } from './overlayPriceLines';
import {
  areaTarget,
  drawOrder,
  groupPaints,
  priceAxisPaints,
  priceViewLabels,
  timeAxisPaints,
  timeViewLabels,
  type Area,
  type PaneScene,
  type PriceViewLabel,
  type TimeViewLabel,
} from './paneViews';
import { createPrimitiveHost, type Hovered, type Paint, type Primitive } from './primitives/host';
import type { OverlayOptions, OverlaySeries, OverlaySurface, SurfaceFor } from './types';

type Series = ISeriesApi<SeriesType, Time>;
type Pane = IPaneApi<Time>;
type Loose = any;

/** A surface built from the entries of the public chart API that an engine does natively. */
export function surfaceFromChart(chart: IChartApi, container: HTMLElement): OverlaySurface {
  // The element the engine has just made in the container, which goes when the chart is removed.
  const element = (container.lastElementChild as HTMLElement | null) ?? container;
  const handlers = new Set<() => void>();
  const redraw = () => {
    for (const handler of [...handlers]) handler();
  };
  const watched = new Map<Series, OverlaySeries>();
  const scale = () => chart.timeScale();

  function panes() {
    const top = element.getBoundingClientRect().top;
    return chart.panes().map((pane, i) => {
      const paneElement = pane.getHTMLElement();
      const { width, height } = chart.paneSize(i);
      const y = paneElement ? paneElement.getBoundingClientRect().top - top : 0;
      const left = chart.priceScale('left', i).width();
      const right = chart.priceScale('right', i).width();
      return {
        element: paneElement,
        rect: { x: left, y, width, height },
        leftAxis: left ? { x: 0, y, width: left, height } : null,
        rightAxis: right ? { x: left + width, y, width: right, height } : null,
      };
    });
  }

  return {
    element,
    panes,
    timeAxis() {
      const last = panes().at(-1);
      if (!last) return null;
      const y = last.rect.y + last.rect.height;
      const height = (element.getBoundingClientRect().height || chart.options().height) - y;
      return height > 0 ? { x: last.rect.x, y, width: last.rect.width, height } : null;
    },
    timeToCoordinate: (time) => scale().timeToCoordinate(time),
    logicalToCoordinate: (logical) => scale().logicalToCoordinate(logical),
    visibleLogicalRange: () => scale().getVisibleLogicalRange(),
    barSpacing: () => scale().options().barSpacing,
    series(series) {
      let found = watched.get(series);
      if (!found) {
        series.subscribeDataChanged(redraw);
        found = {
          priceToCoordinate: (price) => series.priceToCoordinate(price),
          data: () => series.data(),
          setAutoscaleProvider: (provider) => series.applyOptions({ autoscaleInfoProvider: provider }),
        };
        watched.set(series, found);
      }
      return found;
    },
    subscribeRedraw(handler) {
      handlers.add(handler);
      const range = () => handler();
      scale().subscribeVisibleLogicalRangeChange(range);
      // No subscription tells of a price scale or a separator being dragged: any of the user's input may be one. These
      // listen on the window, so that the engine's own listeners have run by then.
      const input = (event: Event) => {
        if (event.type !== 'mousemove' || (event as MouseEvent).buttons) handler();
      };
      const inputs = ['mousemove', 'mouseup', 'wheel', 'dblclick', 'touchmove', 'touchend'];
      for (const type of inputs) window.addEventListener(type, input, { passive: true });
      const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => handler());
      resized?.observe(element);
      return () => {
        handlers.delete(handler);
        scale().unsubscribeVisibleLogicalRangeChange(range);
        for (const type of inputs) window.removeEventListener(type, input);
        resized?.disconnect();
      };
    },
  };
}

/** The methods after which what is on screen may have moved. */
const CHANGES = /^(set|apply|update|add|remove|move|swap|pop|fit|scroll|reset|resize|clear)/;

/** `target` with the members of `own` in place of its own; `changed` hears of every other call that changes it. */
function wrap<T extends object>(target: T, changed: () => void, own: object = {}): T {
  const methods = new Map<PropertyKey, unknown>();
  return new Proxy(target, {
    get(object, key) {
      if (Object.hasOwn(own, key)) return (own as Record<PropertyKey, unknown>)[key];
      const value = Reflect.get(object, key);
      if (typeof value !== 'function') return value;
      let method = methods.get(key);
      if (!method) {
        method = CHANGES.test(String(key))
          ? (...args: unknown[]) => {
              const result = value.apply(object, args);
              changed();
              return result;
            }
          : value.bind(object);
        methods.set(key, method);
      }
      return method;
    },
  });
}

interface Entry {
  /** The engine's series: of a custom series, its backing one. */
  raw: Series;
  /** The series as the app holds it, which its primitives are kept under. */
  api: Series;
  surface: OverlaySeries;
  lines: OverlayPriceLines;
  custom?: OverlayCustomSeries;
  /** The primitives that ask for room on the price scale. */
  asking: Set<Primitive>;
  /** The app's `autoscaleInfoProvider`, kept while the overlay's stands in for it. */
  appProvider?: AutoscaleInfoProvider;
  /** The overlay's provider, while it is on the engine's series. */
  fitting?: AutoscaleInfoProvider;
  seriesType(): string;
  priceScaleId(): string;
}

/** The two ranges together, the second's margins over the first's, as the library merges what primitives ask for. */
function merged(own: AutoscaleInfo | null, room: AutoscaleInfo | null): AutoscaleInfo | null {
  if (!own || !room) return own ?? room;
  const a = own.priceRange;
  const b = room.priceRange;
  return {
    priceRange: a && b ? { minValue: Math.min(a.minValue, b.minValue), maxValue: Math.max(a.maxValue, b.maxValue) } : (a ?? b),
    margins: room.margins ?? own.margins,
  };
}

/** What a label on an axis is written with. */
type Label = Pick<PriceViewLabel | TimeViewLabel, 'text' | 'textColor' | 'backColor'>;

function overlayChart(chart: IChartApi, surface: OverlaySurface, hooks: OverlayOptions): IChartApi {
  const entries = new Map<Series, Entry>();
  /** Kept after a series goes, so that the engine still gets its own back for one it left behind with a pane. */
  const byApi = new WeakMap<object, Entry>();
  const paneApis = new Map<Pane, Pane>();
  let removed = false;
  /** The frame asked for and not yet drawn. */
  let frame: number | null = null;
  /** The engine has changed since that frame was asked for, maybe after it: another follows. */
  let again = false;
  /** While a price scale is reading the overlay's room. */
  let reading = false;
  let hovered: Hovered | null = null;
  let cursor: { element: HTMLElement; was: string } | null = null;

  function invalidate(): void {
    if (!removed) frame ??= requestAnimationFrame(draw);
  }

  function follow(): void {
    if (frame === null) invalidate();
    else again = true;
  }

  function requestUpdate(): void {
    // What a primitive asks of a price scale may have changed with what it draws; setting the provider refits.
    if (!removed && !reading) for (const entry of entries.values()) if (entry.fitting) entry.surface.setAutoscaleProvider(entry.fitting);
    invalidate();
  }

  const host = createPrimitiveHost(() => api, requestUpdate);
  const timeScale = wrap(chart.timeScale(), follow);

  const scene: PaneScene<Entry, Pane> = {
    host,
    seriesOwner: (entry) => entry.api,
    paneOwner: (pane) => pane,
    paneSeries: (pane) => {
      const index = pane.paneIndex();
      return [...entries.values()].filter((entry) => entry.raw.getPane().paneIndex() === index);
    },
    hovered: () => hovered,
  };

  function font(): string {
    const { fontSize, fontFamily } = chart.options().layout;
    return `${fontSize}px ${fontFamily}`;
  }

  function room(entry: Entry): AutoscaleInfo | null {
    const range = surface.visibleLogicalRange();
    if (!range) return null;
    const from = Math.floor(range.from);
    const to = Math.ceil(range.to);
    reading = true;
    try {
      return merged(entry.custom?.room(from, to) ?? null, host.autoscaleInfo(entry.api, from, to));
    } finally {
      reading = false;
    }
  }

  /** Puts the overlay's provider on the series while something asks for room, and the app's back when nothing does. */
  function fit(entry: Entry): void {
    if (entry.custom || entry.asking.size) {
      if (!entry.fitting) {
        entry.appProvider = (entry.raw.options() as { autoscaleInfoProvider?: AutoscaleInfoProvider }).autoscaleInfoProvider;
        entry.fitting = (base) => merged(entry.appProvider ? entry.appProvider(base) : base(), room(entry));
      }
      entry.surface.setAutoscaleProvider(entry.fitting);
    } else if (entry.fitting) {
      entry.fitting = undefined;
      entry.surface.setAutoscaleProvider(entry.appProvider);
    }
  }

  function paneApi(pane: Pane): Pane {
    let found = paneApis.get(pane);
    if (!found) {
      const wrapped: Pane = wrap(pane, follow, {
        attachPrimitive(primitive: Primitive) {
          host.attach(wrapped, primitive);
          requestUpdate();
        },
        detachPrimitive(primitive: Primitive) {
          if (host.detach(wrapped, primitive)) requestUpdate();
        },
        getSeries: () => pane.getSeries().map((series) => entries.get(series as Series)?.api ?? series),
        priceScale: (id: string) => wrap(pane.priceScale(id), follow),
      });
      paneApis.set(pane, (found = wrapped));
    }
    return found;
  }

  function adopt(raw: Series, custom?: OverlayCustomSeries): Series {
    const own = {
      ...custom?.api,
      attachPrimitive(primitive: Primitive) {
        if (primitive.autoscaleInfo) entry.asking.add(primitive);
        host.attach(entry.api, primitive, entry.api);
        fit(entry);
        requestUpdate();
      },
      detachPrimitive(primitive: Primitive) {
        if (!host.detach(entry.api, primitive)) return;
        entry.asking.delete(primitive);
        fit(entry);
        requestUpdate();
      },
      createPriceLine: (options: object) => entry.lines.create(options),
      removePriceLine: (line: IPriceLine) => entry.lines.remove(line),
      priceLines: () => entry.lines.list(),
      options() {
        const options = (custom ? custom.api.options() : raw.options()) as object;
        return entry.fitting ? { ...options, autoscaleInfoProvider: entry.appProvider } : options;
      },
      applyOptions(changes: Record<string, unknown>) {
        let forwarded = changes;
        const replaces = entry.fitting !== undefined && Object.hasOwn(changes, 'autoscaleInfoProvider');
        if (replaces) {
          const { autoscaleInfoProvider, ...rest } = changes;
          entry.appProvider = autoscaleInfoProvider as AutoscaleInfoProvider | undefined;
          forwarded = rest;
        }
        if (custom) custom.api.applyOptions(forwarded);
        else raw.applyOptions(forwarded);
        if (replaces) fit(entry);
        follow();
      },
      ...(custom && {
        setData(data: Loose) {
          custom.api.setData(data);
          follow();
        },
        update(item: Loose) {
          custom.api.update(item);
          follow();
        },
      }),
      priceScale: () => wrap(raw.priceScale(), follow),
      getPane: () => paneApi(raw.getPane()),
    };
    const entry: Entry = {
      raw,
      api: wrap(raw, follow, own),
      surface: surface.series(raw),
      lines: createOverlayPriceLines(raw, (price) => entry.surface.priceToCoordinate(price), font, requestUpdate),
      custom,
      asking: new Set(),
      seriesType: () => (custom ? 'Custom' : raw.seriesType()),
      priceScaleId: () => (raw.options() as { priceScaleId?: string }).priceScaleId ?? 'right',
    };
    entries.set(raw, entry);
    byApi.set(entry.api, entry);
    // Before any of the app's, so that price lines are drawn under its primitives.
    host.attach(entry.api, entry.lines.primitive);
    if (custom) fit(entry);
    follow();
    return entry.api;
  }

  function forget(entry: Entry): void {
    host.release(entry.api);
    entry.custom?.destroy();
    entries.delete(entry.raw);
  }

  /** Detaches what the panes that are gone held. */
  function forgetPanes(): void {
    const alive = new Set(chart.panes());
    for (const [pane, wrapped] of paneApis) {
      if (alive.has(pane)) continue;
      host.release(wrapped);
      paneApis.delete(pane);
    }
  }

  // Hover

  function hitAt(paneIndex: number, x: number, y: number): Hovered | null {
    const pane = chart.panes()[paneIndex];
    if (!pane) return null;
    const wrapped = paneApi(pane);
    // Topmost first; the pane's own primitives are under every series.
    const series = [...scene.paneSeries(wrapped)].reverse().map((entry) => ({
      owner: entry.api,
      isSeries: true,
      builtin: entry.custom && (() => entry.custom!.hitTest(surface, x, y)),
    }));
    return host.hitTest([...series, { owner: wrapped, isSeries: false }], x, y);
  }

  function setHover(next: Hovered | null, element: HTMLElement | null): void {
    const style = next?.cursorStyle;
    if (cursor && (cursor.element !== element || !style)) {
      cursor.element.style.cursor = cursor.was;
      cursor = null;
    }
    if (style && element) {
      cursor ??= { element, was: element.style.cursor };
      element.style.cursor = style;
    }
    const previous = hovered;
    hovered = next;
    if ((['owner', 'externalId', 'itemType', 'hitTestData'] as const).some((key) => previous?.[key] !== next?.[key])) invalidate();
  }

  function onMove(event: MouseEvent): void {
    const origin = surface.element.getBoundingClientRect();
    const at = ({ rect }: { rect: Area }) => ({ x: event.clientX - origin.left - rect.x, y: event.clientY - origin.top - rect.y });
    // Panes may share the element that hears the mouse: the pointer's place says which of them it is over.
    const places = surface.panes();
    const pane = places.findIndex((place) => {
      const { x, y } = at(place);
      return place.element?.contains(event.target as Node) && x >= 0 && y >= 0 && x <= place.rect.width && y <= place.rect.height;
    });
    const found = places[pane];
    if (!found) return setHover(null, null);
    const { x, y } = at(found);
    setHover(hitAt(pane, x, y), found.element);
  }
  const onLeave = () => setHover(null, null);

  // Crosshair and clicks: the engine speaks of its own series and knows nothing of what the overlay drew.

  function translate(param: MouseEventParams<Time>): MouseEventParams<Time> {
    const apiOf = (series: unknown) => entries.get(series as Series)?.api ?? (series as Series | undefined);
    const seriesData = new Map(
      [...param.seriesData].map(([series, data]) => {
        const custom = entries.get(series as Series)?.custom;
        return [apiOf(series)!, (custom && param.time !== undefined && custom.itemAt(param.time)) || data] as const;
      }),
    );
    const hit = param.point && param.paneIndex !== undefined ? hitAt(param.paneIndex, param.point.x, param.point.y) : null;
    return {
      ...param,
      seriesData,
      hoveredSeries: hit?.isSeries ? (hit.owner as Series) : apiOf(param.hoveredSeries),
      hoveredObjectId: hit?.externalId ?? param.hoveredObjectId,
    };
  }

  /** A subscribe and unsubscribe pair whose handlers hear the translated params. */
  function events(subscribe: 'subscribeClick' | 'subscribeCrosshairMove' | 'subscribeDblClick') {
    const handlers = new Map<unknown, (param: MouseEventParams<Time>) => void>();
    const unsubscribe = `un${subscribe}` as const;
    return {
      [subscribe](handler: (param: MouseEventParams<Time>) => void) {
        const heard = (param: MouseEventParams<Time>) => handler(translate(param));
        handlers.set(handler, heard);
        chart[subscribe](heard);
      },
      [unsubscribe](handler: unknown) {
        const heard = handlers.get(handler);
        if (heard) chart[unsubscribe](heard);
        handlers.delete(handler);
      },
    };
  }

  // Drawing

  const layer = document.createElement('div');
  layer.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;z-index:3;pointer-events:none';
  const canvases = new Map<string, HTMLCanvasElement>();
  const used = new Set<string>();

  /** A canvas of its own over `area`, clear, at the device's pixel ratio; null where there is nothing to cover. */
  function canvas(key: string, area: Area | null, dpr: number): CanvasRenderingContext2D | null {
    if (!area || area.width <= 0 || area.height <= 0) return null;
    let element = canvases.get(key);
    if (!element) {
      element = layer.appendChild(document.createElement('canvas'));
      element.style.cssText = 'position:absolute;pointer-events:none';
      element.dataset.overlay = key;
      canvases.set(key, element);
    }
    used.add(key);
    const width = Math.round(area.width * dpr);
    const height = Math.round(area.height * dpr);
    if (element.width !== width) element.width = width;
    if (element.height !== height) element.height = height;
    element.style.left = `${area.x}px`;
    element.style.top = `${area.y}px`;
    element.style.width = `${area.width}px`;
    element.style.height = `${area.height}px`;
    const context = element.getContext('2d');
    context?.setTransform(1, 0, 0, 1, 0, 0);
    context?.clearRect(0, 0, width, height);
    return context;
  }

  /** Takes back what was drawn on a canvas over any of `areas`, after everything was drawn on it. */
  function clearAreas(element: HTMLCanvasElement, areas: readonly Area[], dpr: number): void {
    if (!areas.length) return;
    const context = element.getContext('2d');
    context?.setTransform(1, 0, 0, 1, 0, 0);
    const [left, top] = [parseFloat(element.style.left), parseFloat(element.style.top)];
    // Outward to whole device pixels, so that no edge of it is left half painted.
    for (const { x, y, width, height } of areas) {
      const from = [Math.floor((x - left) * dpr), Math.floor((y - top) * dpr)];
      const to = [Math.ceil((x - left + width) * dpr), Math.ceil((y - top + height) * dpr)];
      context?.clearRect(from[0], from[1], to[0] - from[0], to[1] - from[1]);
    }
  }

  function run(context: CanvasRenderingContext2D, area: Area, dpr: number, paints: readonly Paint[]): void {
    if (!paints.length) return;
    const target = areaTarget(context, { x: 0, y: 0, width: area.width, height: area.height }, dpr);
    for (const paint of paints) paint(target);
  }

  function drawPane(context: CanvasRenderingContext2D, area: Area, dpr: number, pane: Pane): void {
    run(context, area, dpr, groupPaints(scene, pane, 'bottom'));
    const order = drawOrder(scene, pane, 'normal');
    const views = (owner: object, pass: 'draw' | 'drawBackground') => host.paneViews(owner, 'normal', pass, hovered);
    run(context, area, dpr, [pane, ...order.map((entry) => entry.api)].flatMap((owner) => views(owner, 'drawBackground')));
    run(context, area, dpr, views(pane, 'draw'));
    // Series by series: a custom series' own shapes, then what is attached to it.
    for (const entry of order) {
      const hit = hovered?.owner === entry.api && !hovered.primitive ? hovered : null;
      const own = entry.custom?.paint(surface, hit !== null, hit?.hitTestData);
      run(context, area, dpr, [...(own ? [own] : []), ...views(entry.api, 'draw')]);
    }
    run(context, area, dpr, groupPaints(scene, pane, 'top'));
  }

  /** A label's box and text, its left edge at `x` and its middle at `y`, in CSS pixels. */
  function label(context: CanvasRenderingContext2D, dpr: number, { text, textColor, backColor }: Label, x: number, y: number): void {
    const height = chart.options().layout.fontSize + 6;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.fillStyle = backColor;
    context.fillRect(x, y - height / 2, context.measureText(text).width + 10, height);
    context.fillStyle = textColor;
    context.fillText(text, x + 5, y);
  }

  function prepareText(context: CanvasRenderingContext2D): void {
    context.font = font();
    context.textAlign = 'left';
    context.textBaseline = 'middle';
  }

  function drawPriceAxis(context: CanvasRenderingContext2D, area: Area, dpr: number, pane: Pane, side: 'left' | 'right'): void {
    const paints = (zOrder: 'bottom' | 'normal' | 'top') => priceAxisPaints(scene, pane, side, zOrder);
    run(context, area, dpr, [...paints('bottom'), ...paints('normal')]);
    prepareText(context);
    for (const entry of scene.paneSeries(pane)) {
      for (const found of priceViewLabels(scene, entry, side)) {
        if (!found.visible) continue;
        // Against the panes' edge.
        const x = side === 'right' ? 0 : area.width - context.measureText(found.text).width - 10;
        label(context, dpr, found, x, found.y);
      }
    }
    run(context, area, dpr, paints('top'));
  }

  function drawTimeAxis(context: CanvasRenderingContext2D, area: Area, dpr: number, panes: readonly Pane[]): void {
    const paints = (zOrder: 'bottom' | 'normal' | 'top') => timeAxisPaints(scene, panes, zOrder);
    run(context, area, dpr, [...paints('bottom'), ...paints('normal')]);
    prepareText(context);
    for (const found of timeViewLabels(scene, panes)) {
      const width = context.measureText(found.text).width + 10;
      const x = Math.min(Math.max(found.x - width / 2, 0), area.width - width);
      label(context, dpr, found, x, chart.options().layout.fontSize / 2 + 5);
    }
    run(context, area, dpr, paints('top'));
  }

  function draw(): void {
    frame = null;
    const more = again;
    again = false;
    host.updateAllViews();
    if (removed) return;
    const dpr = window.devicePixelRatio || 1;
    const panes = chart.panes().map(paneApi);
    used.clear();
    surface.panes().forEach((place, i) => {
      const pane = panes[i];
      if (!pane) return;
      const context = canvas(`pane-${i}`, place.rect, dpr);
      if (context) drawPane(context, place.rect, dpr, pane);
      for (const side of ['left', 'right'] as const) {
        const area = side === 'left' ? place.leftAxis : place.rightAxis;
        const axis = canvas(`${side}-${i}`, area, dpr);
        if (axis) drawPriceAxis(axis, area!, dpr, pane, side);
      }
    });
    const time = surface.timeAxis();
    const context = canvas('time', time, dpr);
    if (context) drawTimeAxis(context, time!, dpr, panes);
    const clear = surface.keepClear?.() ?? [];
    for (const [key, element] of canvases) {
      if (used.has(key)) {
        clearAreas(element, clear, dpr);
        continue;
      }
      element.remove();
      canvases.delete(key);
    }
    if (more) invalidate();
  }

  const position = getComputedStyle(surface.element).position;
  if (!position || position === 'static') surface.element.style.position = 'relative';
  surface.element.appendChild(layer);
  surface.element.addEventListener('mousemove', onMove);
  surface.element.addEventListener('mouseleave', onLeave);
  const unsubscribe = surface.subscribeRedraw(follow);

  function teardown(): void {
    if (removed) return;
    removed = true;
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    unsubscribe();
    surface.element.removeEventListener('mousemove', onMove);
    surface.element.removeEventListener('mouseleave', onLeave);
    layer.remove();
    // As the library's `remove`, which tells no primitive.
    host.clear();
    for (const entry of entries.values()) entry.custom?.destroy();
    entries.clear();
    paneApis.clear();
  }

  const api: IChartApi = wrap(chart, follow, {
    addSeries: (...args: Parameters<IChartApi['addSeries']>) => adopt(chart.addSeries(...args) as unknown as Series),
    addCustomSeries(view: CustomPaneView, options?: object, paneIndex?: number) {
      if (hooks.ownsCustomSeries?.(view, options)) {
        return adopt(chart.addCustomSeries(view as never, options as never, paneIndex) as unknown as Series);
      }
      const custom = createOverlayCustomSeries(chart, view, options, paneIndex);
      return adopt(custom.backing, custom);
    },
    removeSeries(series: Series) {
      const entry = byApi.get(series);
      if (!entry) return chart.removeSeries(series);
      // Not one a removed pane has already let go of.
      if (entries.has(entry.raw)) forget(entry);
      chart.removeSeries(entry.raw);
      forgetPanes();
      follow();
    },
    addPane: (preserveEmptyPane?: boolean) => {
      const pane = paneApi(chart.addPane(preserveEmptyPane));
      follow();
      return pane;
    },
    removePane(index: number) {
      // While they are still there for `detached` to read; the last pane stays.
      const pane = chart.panes()[index];
      if (pane && chart.panes().length > 1) {
        for (const entry of scene.paneSeries(paneApi(pane))) forget(entry);
        host.release(paneApi(pane));
      }
      chart.removePane(index);
      forgetPanes();
      follow();
    },
    panes: () => chart.panes().map(paneApi),
    priceScale: (id: string, paneIndex?: number) => wrap(chart.priceScale(id, paneIndex), follow),
    timeScale: () => timeScale,
    setCrosshairPosition(price: number, time: Time, series: Series) {
      chart.setCrosshairPosition(price, time, byApi.get(series)?.raw ?? series);
    },
    remove() {
      teardown();
      chart.remove();
    },
    ...events('subscribeClick'),
    ...events('subscribeDblClick'),
    ...events('subscribeCrosshairMove'),
  });
  return api;
}

/**
 * The engine with the overlay over each of its charts. `surfaceFor` tells the overlay where things are on one, `hooks`
 * what the engine does itself.
 */
export function withOverlay(engine: ChartEngine, surfaceFor: SurfaceFor = surfaceFromChart, hooks: OverlayOptions = {}): ChartEngine {
  return {
    createChart: ((container: string | HTMLElement, options?: object) => {
      const element = typeof container === 'string' ? document.getElementById(container)! : container;
      const chart = engine.createChart(element, options);
      return overlayChart(chart, surfaceFor(chart, element), hooks);
    }) as ChartEngine['createChart'],
    // The library's markers are a series primitive, which the wrapped series takes.
    createSeriesMarkers: engine.createSeriesMarkers,
  };
}
