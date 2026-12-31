/**
 * A custom series, as lightweight-charts 5.2.1 runs one: the app's pane view reads the items for the model, takes the
 * bars of each frame and draws them itself on the pane's 2D layer, at the series' place among the others.
 */
import type {
  Coordinate,
  CustomData,
  CustomSeriesOptions,
  CustomSeriesWhitespaceData,
  ICustomSeriesPaneRenderer,
  ICustomSeriesPaneView,
  PaneRendererCustomData,
  Time,
} from 'lightweight-charts';
import type { ChartModel, Series } from './model/chartModel';
import type { Row } from './model/dataStore';
import type { CustomSeriesReader, DataItem } from './model/types';
import type { Candidate, Paint } from './primitives/host';
import { barColor, styled } from './seriesViews';

export type CustomPaneView = ICustomSeriesPaneView<Time, CustomData<Time>, CustomSeriesOptions>;

/** The library's own style default of a custom series. */
const CUSTOM_DEFAULTS = { color: '#2196f3' };

/** What `addSeries` takes for a custom series, beside the built-in definitions. */
export const customDefinition = (view: CustomPaneView) => ({
  type: 'Custom',
  defaultOptions: { ...CUSTOM_DEFAULTS, ...view.defaultOptions() },
  view,
});

/** A hit a renderer answered, ranked against the other series' as the library ranks it. */
export interface CustomHit extends Candidate {
  priority: 0 | 1 | 2;
  type: 'custom';
  cursorStyle?: string;
  externalId?: string;
  hitTestData?: unknown;
}

const PRIORITY = { point: 2, range: 0, line: 1, custom: 1 } as const;

type Renderer = ICustomSeriesPaneRenderer;

export function createCustomSeries(model: ChartModel, view: CustomPaneView) {
  const renderer: Renderer = view.renderer();
  /** Each item without its `time` and `color`, which is how the library hands it back; kept while the item is. */
  const originals = new WeakMap<DataItem, CustomData<Time>>();
  /** Whether the view has had its bars, which a renderer's hit test may count on. */
  let updated = false;

  const reader: CustomSeriesReader = {
    priceValues: (item) => view.priceValueBuilder(item as unknown as CustomData<Time>),
    isWhitespace: (item) => view.isWhitespace(item as unknown as CustomData<Time> | CustomSeriesWhitespaceData<Time>),
  };

  const converter = (series: Series) => (price: number) => series.priceToCoordinate(price) as Coordinate | null;

  function original({ item }: Row): CustomData<Time> {
    let data = originals.get(item);
    if (!data) {
      const { time: _time, color: _color, ...rest } = item;
      originals.set(item, (data = rest as unknown as CustomData<Time>));
    }
    return data;
  }

  function data(series: Series): PaneRendererCustomData<Time, CustomData<Time>> {
    const time = model.timeScale();
    const { source } = series;
    const options = styled(series);
    const bars = source.rows.map((row) => {
      const index = time.timeToIndex(row.time)!;
      return {
        x: time.logicalToCoordinate(index) as Coordinate,
        time: index,
        originalData: original(row),
        barColor: barColor('Custom', options, row),
      };
    });
    const visible = time.visibleStrictRange();
    const from = visible ? source.firstRowFrom(visible.from) : 0;
    const to = visible ? source.firstRowFrom(visible.to + 1) : 0;
    return { bars, barSpacing: time.barSpacing(), visibleRange: from < to ? { from, to } : null, conflationFactor: 1 };
  }

  return {
    reader,

    /** Brings the view up to the model and returns what draws it. */
    paint(series: Series, isHovered: boolean, hitTestData: unknown): Paint {
      view.update(data(series), series.options() as unknown as CustomSeriesOptions);
      updated = true;
      return (target) => renderer.draw(target as unknown as Parameters<Renderer['draw']>[0], converter(series), isHovered, hitTestData);
    },

    /** What the renderer's own hit test finds; null leaves it to the range of the bars. */
    hitTest(series: Series, x: number, y: number): CustomHit | null {
      const hit = updated ? renderer.hitTest?.(x as Coordinate, y as Coordinate, converter(series)) : null;
      if (!hit) return null;
      return {
        distance: hit.distance,
        priority: PRIORITY[hit.type ?? 'custom'],
        type: 'custom',
        cursorStyle: hit.cursorStyle,
        externalId: hit.objectId,
        hitTestData: hit.hitTestData,
      };
    },

    destroy: (): void => view.destroy?.(),
  };
}

export type CustomSeries = ReturnType<typeof createCustomSeries>;
