/**
 * The price lines the app puts on a series with `createPriceLine`: the lines each series holds, their `IPriceLine`
 * objects, and where each one's line and axis label land, as lightweight-charts 5.2.1 places them.
 */
import { LineStyle, type IPriceLine, type PriceLineOptions } from 'lightweight-charts';
import type { PriceLineShape } from './geometry/priceLines';
import type { ChartModel, Series } from './model/chartModel';
import { merge } from './model/types';
import { guarded } from './notImplemented';
import { lastValue, styled } from './seriesViews';
import type { AxisLabel } from './textLayer';

/** What the library's chart gives a line, which its typings describe otherwise for `color` and `lineStyle`. */
const DEFAULTS: PriceLineOptions = {
  price: 0,
  color: '#FF0000',
  lineWidth: 1,
  lineStyle: LineStyle.Dashed,
  lineVisible: true,
  axisLabelVisible: true,
  title: '',
  axisLabelColor: '',
  axisLabelTextColor: '',
};

interface Line {
  api: IPriceLine;
  options: PriceLineOptions;
}

export function createPriceLineStore(changed: () => void, check: () => void) {
  const held = new Map<Series, Line[]>();
  const of = (series: Series): readonly Line[] => held.get(series) ?? [];

  return {
    create(series: Series, given: Partial<PriceLineOptions>): IPriceLine {
      const options = merge({ ...DEFAULTS }, given);
      const api = guarded<IPriceLine>(
        {
          applyOptions(change) {
            merge(options, change);
            changed();
          },
          options: () => ({ ...options }),
        },
        check,
      );
      held.set(series, [...of(series), { api, options }]);
      changed();
      return api;
    },
    remove(series: Series, api: IPriceLine): void {
      held.set(
        series,
        of(series).filter((line) => line.api !== api),
      );
      changed();
    },
    list: (series: Series): IPriceLine[] => of(series).map((line) => line.api),
    options: (series: Series): PriceLineOptions[] => of(series).map((line) => line.options),
    /** Drops the lines of series that are gone. */
    prune(alive: ReadonlySet<Series>): void {
      for (const series of held.keys()) if (!alive.has(series)) held.delete(series);
    },
  };
}

export type PriceLineStore = ReturnType<typeof createPriceLineStore>;

/** The lines that have a place on the series' scale, with the colour each is drawn in. */
function placed(model: ChartModel, series: Series, lines: readonly PriceLineOptions[]) {
  const first = series.firstValue();
  const scale = series.priceScale();
  if (!lines.length || !series.visible() || !first || !scale.getVisibleRange()) return [];
  const o = styled(series);
  // A line with no colour of its own takes the one the series' own price line has.
  const seriesColor = lastValue(model, series, o.priceLineSource === 0)?.color ?? o.color;
  return lines.map((line) => ({
    line,
    y: scale.priceToCoordinate(line.price, first.value),
    color: line.color || seriesColor,
    text: () => scale.formatPrice(line.price, first.value, scale.formatter()),
  }));
}

/** The horizontal lines themselves, those that are shown. */
export function priceLineShapes(
  model: ChartModel,
  series: Series,
  lines: readonly PriceLineOptions[],
): (PriceLineShape & { externalId?: string })[] {
  return placed(model, series, lines)
    .filter(({ line }) => line.lineVisible)
    .map(({ line, y, color }) => ({ y, color, lineWidth: line.lineWidth, lineStyle: line.lineStyle, externalId: line.id }));
}

/** The labels on the series' price axis. As in the library, a line with no value box has no title either. */
export function priceLineLabels(model: ChartModel, series: Series, lines: readonly PriceLineOptions[]): (AxisLabel & { value: string })[] {
  return placed(model, series, lines)
    .filter(({ line }) => line.axisLabelVisible)
    .map(({ line, y, color, text }) => ({
      y,
      color: line.axisLabelColor || color,
      textColor: line.axisLabelTextColor,
      value: text(),
      title: line.title,
    }));
}
