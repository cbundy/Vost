/**
 * `addCustomSeries` over an engine that has none: a native series that shows nothing holds the values the app's pane
 * view reads from its items, so that the engine's price and time scales work as for any series, and the view draws the
 * items on the overlay.
 */
import type {
  AutoscaleInfo,
  Coordinate,
  CustomData,
  CustomSeriesOptions,
  CustomSeriesWhitespaceData,
  IChartApi,
  ICustomSeriesPaneView,
  ISeriesApi,
  Logical,
  MismatchDirection,
  SeriesType,
  Time,
} from 'lightweight-charts';
import { customSeriesDefaultOptions, LineSeries } from '../../lib/chartEngine';
import { customHit, type CustomHit, type Paint } from './primitives/host';
import type { OverlaySurface } from './types';

export type CustomPaneView = ICustomSeriesPaneView<Time, CustomData<Time>, CustomSeriesOptions>;
type Series = ISeriesApi<SeriesType, Time>;
type Item = CustomData<Time> & { color?: string };

/** What keeps the backing series from showing anything of its own. */
const HIDDEN = {
  lineVisible: false,
  pointMarkersVisible: false,
  lastValueVisible: false,
  priceLineVisible: false,
  crosshairMarkerVisible: false,
  title: '',
};

/** The library's own style default of a custom series. */
const CUSTOM_DEFAULTS = { color: '#2196f3' };

const timeKey = (time: Time): unknown => (typeof time === 'object' ? JSON.stringify(time) : time);

export function createOverlayCustomSeries(chart: IChartApi, view: CustomPaneView, given: object = {}, paneIndex?: number) {
  let options: Record<string, unknown> = {
    ...customSeriesDefaultOptions,
    ...CUSTOM_DEFAULTS,
    ...view.defaultOptions(),
    ...given,
  };
  const backing = chart.addSeries(LineSeries, { ...options, ...HIDDEN }, paneIndex) as unknown as Series;
  const renderer = view.renderer();
  /** The app's items by time, whitespace included. */
  let items = new Map<unknown, Item>();
  /** Whether the view has had its bars, which a renderer's hit test may count on. */
  let updated = false;

  const values = (item: Item) => (view.isWhitespace(item as Item | CustomSeriesWhitespaceData<Time>) ? null : view.priceValueBuilder(item));

  /** What the backing series holds for an item: its current value, which is the last of the view's, or whitespace. */
  function backed(item: Item) {
    const current = values(item)?.at(-1);
    return current === undefined ? { time: item.time } : { time: item.time, value: current };
  }

  const itemAt = (time: Time) => items.get(timeKey(time));

  /** Takes the new items before the engine is told, whose subscribers read them back; puts the old ones back on a refusal. */
  function change(next: Map<unknown, Item>, tell: () => void): void {
    const previous = items;
    items = next;
    try {
      tell();
    } catch (error) {
      items = previous;
      throw error;
    }
  }

  const api = {
    setData(data: Item[]): void {
      change(new Map(data.map((item) => [timeKey(item.time), item])), () => backing.setData(data.map(backed) as never));
    },
    update(item: Item): void {
      change(new Map(items).set(timeKey(item.time), item), () => backing.update(backed(item) as never));
    },
    data: (): Item[] => backing.data().map((row) => itemAt(row.time)!),
    dataByIndex(index: number, mismatch?: MismatchDirection): Item | null {
      const row = backing.dataByIndex(index, mismatch);
      return row ? itemAt(row.time)! : null;
    },
    options: () => ({ ...backing.options(), ...options }) as unknown,
    applyOptions(changes: Record<string, unknown>): void {
      options = { ...options, ...changes };
      backing.applyOptions({ ...changes, ...HIDDEN } as never);
    },
    seriesType: () => 'Custom' as const,
  };

  /** The items with a value, in the order of the engine's data, each with its place on the time scale. */
  function bars(surface: OverlaySurface) {
    const origin = surface.logicalToCoordinate(0 as Logical);
    const spacing = surface.barSpacing();
    if (origin === null) return [];
    return surface
      .series(backing)
      .data()
      .flatMap((row) => {
        const item = itemAt(row.time);
        const x = surface.timeToCoordinate(row.time);
        if (!item || x === null || !values(item)) return [];
        const { time: _time, color, ...originalData } = item;
        return [
          {
            x,
            time: Math.round((x - origin) / spacing),
            originalData: originalData as CustomData<Time>,
            barColor: color ?? (options.color as string),
          },
        ];
      });
  }

  const converter = (surface: OverlaySurface) => (price: number) => surface.series(backing).priceToCoordinate(price) as Coordinate | null;

  return {
    backing,
    api,
    itemAt,

    /** The range of every value of the items in view, which the backing series has only the current one of. */
    room(from: number, to: number): AutoscaleInfo | null {
      let min = Infinity;
      let max = -Infinity;
      for (let i = from; i <= to; i++) {
        const row = backing.dataByIndex(i);
        const item = row && itemAt(row.time);
        for (const value of (item && values(item)) || []) {
          min = Math.min(min, value);
          max = Math.max(max, value);
        }
      }
      return min <= max ? { priceRange: { minValue: min, maxValue: max } } : null;
    },

    /** Brings the view up to the chart and returns what draws it; null while the series is hidden. */
    paint(surface: OverlaySurface, isHovered: boolean, hitTestData: unknown): Paint | null {
      if ((backing.options() as { visible: boolean }).visible === false) return null;
      const all = bars(surface);
      const range = surface.visibleLogicalRange();
      let visibleRange: { from: number; to: number } | null = null;
      if (range) {
        const first = all.findIndex((bar) => bar.time >= Math.floor(range.from));
        const past = all.findIndex((bar) => bar.time > Math.ceil(range.to));
        const from = first < 0 ? all.length : first;
        const to = past < 0 ? all.length : past;
        if (from < to) visibleRange = { from, to };
      }
      view.update(
        { bars: all, barSpacing: surface.barSpacing(), visibleRange, conflationFactor: 1 } as never,
        api.options() as CustomSeriesOptions,
      );
      updated = true;
      return (target) => renderer.draw(target as never, converter(surface), isHovered, hitTestData);
    },

    hitTest(surface: OverlaySurface, x: number, y: number): CustomHit | null {
      const hit = updated ? renderer.hitTest?.(x as Coordinate, y as Coordinate, converter(surface)) : null;
      return hit ? customHit(hit) : null;
    },

    destroy: (): void => view.destroy?.(),
  };
}

export type OverlayCustomSeries = ReturnType<typeof createOverlayCustomSeries>;
