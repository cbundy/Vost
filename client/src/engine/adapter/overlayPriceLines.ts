/**
 * `createPriceLine` over an engine that has none: one series primitive per series, whose pane view draws the lines and
 * their titles and whose price axis views label them, with the defaults and placement of our own engine's lines.
 */
import {
  LineStyle,
  type IPriceLine,
  type IPrimitivePaneView,
  type ISeriesApi,
  type ISeriesPrimitiveAxisView,
  type PriceLineOptions,
  type SeriesType,
  type Time,
} from 'lightweight-charts';
import type { Primitive } from './primitives/host';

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

/** The library's dashes, in line widths. */
const DASHES: Record<LineStyle, number[]> = {
  [LineStyle.Solid]: [],
  [LineStyle.Dotted]: [1, 1],
  [LineStyle.Dashed]: [2, 2],
  [LineStyle.LargeDashed]: [6, 6],
  [LineStyle.SparseDotted]: [1, 4],
};

/** Black on a light colour, white on a dark one or one written in a way this does not read. */
export function textOn(color: string): string {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})([0-9a-f]{2})?$/i.exec(color)?.[1];
  const rgb = hex
    ? (hex.length === 3 ? [...hex].map((c) => c + c) : hex.match(/../g)!).map((pair) => parseInt(pair, 16))
    : /^rgba?\(([^)]+)\)/.exec(color)?.[1].split(',').slice(0, 3).map(Number);
  if (!rgb) return '#FFFFFF';
  const [r, g, b] = rgb;
  return 0.199 * r + 0.687 * g + 0.114 * b > 160 ? '#000000' : '#FFFFFF';
}

export function createOverlayPriceLines(
  series: ISeriesApi<SeriesType, Time>,
  priceToCoordinate: (price: number) => number | null,
  font: () => string,
  changed: () => void,
) {
  let lines: { api: IPriceLine; options: PriceLineOptions }[] = [];

  /** The lines that have a place on the series' scale, with the colour each is drawn in. */
  function placed() {
    const own = series.options() as { visible?: boolean; color?: string };
    if (!lines.length || own.visible === false) return [];
    return lines.flatMap(({ options }) => {
      const y = priceToCoordinate(options.price);
      // A line with no colour of its own takes the series'.
      const color = options.color || own.color || DEFAULTS.color;
      return y === null ? [] : [{ options, y, color, backColor: options.axisLabelColor || color }];
    });
  }

  const paneView: IPrimitivePaneView = {
    renderer: () => ({
      draw(target) {
        const found = placed();
        target.useBitmapCoordinateSpace(({ context, bitmapSize, horizontalPixelRatio, verticalPixelRatio }) => {
          for (const { options, y, color } of found) {
            if (!options.lineVisible) continue;
            const width = Math.max(1, Math.floor(options.lineWidth * verticalPixelRatio));
            const middle = Math.round(y * verticalPixelRatio) + (width % 2) / 2;
            context.strokeStyle = color;
            context.lineWidth = width;
            context.setLineDash(DASHES[options.lineStyle].map((dash) => dash * Math.max(1, Math.floor(options.lineWidth * horizontalPixelRatio))));
            context.beginPath();
            context.moveTo(0, middle);
            context.lineTo(bitmapSize.width, middle);
            context.stroke();
          }
        });
        target.useMediaCoordinateSpace(({ context, mediaSize }) => {
          const left = (series.options() as { priceScaleId?: string }).priceScaleId === 'left';
          context.font = font();
          context.textBaseline = 'middle';
          context.textAlign = 'left';
          for (const { options, y, backColor } of found) {
            // As in the library, a line with no value label has no title either.
            if (!options.axisLabelVisible || !options.title) continue;
            const width = context.measureText(options.title).width + 8;
            const x = left ? 0 : mediaSize.width - width;
            context.fillStyle = backColor;
            context.fillRect(x, y - 8, width, 16);
            context.fillStyle = options.axisLabelTextColor || textOn(backColor);
            context.fillText(options.title, x + 4, y);
          }
        });
      },
    }),
  };

  const axisViews = (): ISeriesPrimitiveAxisView[] =>
    placed()
      .filter(({ options }) => options.axisLabelVisible)
      .map(({ options, y, backColor }) => ({
        coordinate: () => y,
        text: () => series.priceFormatter().format(options.price),
        textColor: () => options.axisLabelTextColor || textOn(backColor),
        backColor: () => backColor,
      }));

  const primitive: Primitive = { paneViews: () => [paneView], priceAxisViews: axisViews };

  return {
    primitive,
    create(given: Partial<PriceLineOptions>): IPriceLine {
      const options: PriceLineOptions = { ...DEFAULTS, ...given };
      const api: IPriceLine = {
        applyOptions(change) {
          Object.assign(options, change);
          changed();
        },
        options: () => ({ ...options }),
      };
      lines = [...lines, { api, options }];
      changed();
      return api;
    },
    remove(api: IPriceLine): void {
      lines = lines.filter((line) => line.api !== api);
      changed();
    },
    list: (): IPriceLine[] => lines.map((line) => line.api),
  };
}

export type OverlayPriceLines = ReturnType<typeof createOverlayPriceLines>;
