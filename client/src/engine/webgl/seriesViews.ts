/**
 * What each series shows: its visible rows, put through the time and price scales, as its renderer's input. One
 * function per built-in kind, and the last value its label and price line sit at.
 */
import type { ChartModel, Series } from './model/chartModel';
import type { Row } from './model/dataStore';
import { MismatchDirection, type SeriesKind, type SeriesOptions } from './model/types';
import type { AreaInput } from './geometry/area';
import type { BarInput, OhlcBar } from './geometry/bars';
import type { BaselineInput } from './geometry/baseline';
import type { Candle, CandleInput } from './geometry/candles';
import type { HistogramInput } from './geometry/histogram';
import type { LineInput, LineOptions, LinePoint } from './geometry/line';
import type { GlDevice } from './gl/device';
import type { Region } from './gl/driver';
import { createAreaRenderer } from './render/area';
import { createBarRenderer } from './render/bars';
import { createBaselineRenderer } from './render/baseline';
import { createCandleRenderer } from './render/candles';
import { createHistogramRenderer } from './render/histogram';
import { createLineRenderer } from './render/line';
import type { Renderer } from './render/renderer';

/** A series' options as the chart object fills them: the model's, and the style of its kind. */
export type StyledOptions = SeriesOptions &
  LineOptions & {
    color: string;
    lineColor: string;
    topColor: string;
    bottomColor: string;
    upColor: string;
    downColor: string;
    borderUpColor: string;
    borderDownColor: string;
    wickUpColor: string;
    wickDownColor: string;
    wickVisible: boolean;
    borderVisible: boolean;
    openVisible: boolean;
    thinBars: boolean;
    baseValue: { price: number };
    topLineColor: string;
    topFillColor1: string;
    topFillColor2: string;
    bottomLineColor: string;
    bottomFillColor1: string;
    bottomFillColor2: string;
    title: string;
    lastValueVisible: boolean;
    priceLineVisible: boolean;
    priceLineSource: number;
    priceLineColor: string;
    priceLineWidth: number;
    priceLineStyle: number;
  };

export const styled = (series: Series) => series.options() as StyledOptions;

export interface ViewEnv {
  barSpacing: number;
  dpr: number;
  /** CSS pixels. */
  paneHeight: number;
}

interface Mapper {
  x(index: number): number;
  y(price: number): number;
  index(row: Row): number;
}

function mapper(model: ChartModel, series: Series): Mapper | null {
  const time = model.timeScale();
  const first = series.firstValue();
  if (!first) return null;
  const scale = series.priceScale();
  return {
    x: (index) => time.logicalToCoordinate(index)!,
    y: (price) => scale.priceToCoordinate(price, first.value),
    index: (row) => time.timeToIndex(row.time)!,
  };
}

/** The rows in view and one beyond each side, so that lines reach the edges. */
export function visibleRows(model: ChartModel, series: Series): Row[] {
  const visible = model.timeScale().visibleStrictRange();
  if (!visible) return [];
  const { source } = series;
  return source.rows.slice(Math.max(0, source.firstRowFrom(visible.from) - 1), source.firstRowFrom(visible.to + 1) + 1);
}

/** A bar of the series, at its logical index on the time scale and the x of it. */
export interface SourceRow extends Pick<Row, 'open' | 'high' | 'low' | 'close' | 'item'> {
  index: number;
  /** CSS pixels. */
  x: number;
}

/** What a series shows, and where: all a renderer's input is made of besides the series' options. */
export interface SeriesSource {
  /** The bars in view and one beyond each side, in time order. */
  rows: readonly SourceRow[];
  /** CSS pixels from the top of the pane. */
  y(price: number): number;
  /** CSS pixels, of any logical index. */
  x(index: number): number;
  /** The logical indexes in view; null when nothing can be placed. */
  visible: { from: number; to: number } | null;
}

function modelSource(model: ChartModel, series: Series): SeriesSource {
  const map = mapper(model, series);
  if (!map) return { rows: [], y: () => 0, x: () => 0, visible: null };
  return {
    rows: visibleRows(model, series).map((row) => {
      const index = map.index(row);
      return { index, x: map.x(index), open: row.open, high: row.high, low: row.low, close: row.close, item: row.item };
    }),
    y: map.y,
    x: map.x,
    visible: model.timeScale().visibleStrictRange(),
  };
}

const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);
const isUp = (row: Pick<Row, 'open' | 'close'>) => row.open <= row.close;

function ohlc({ y }: SeriesSource, row: SourceRow): OhlcBar {
  return {
    x: row.x,
    openY: y(row.open),
    highY: y(row.high),
    lowY: y(row.low),
    closeY: y(row.close),
    up: isUp(row),
    color: text(row.item.color),
  };
}

export function candleLook(source: SeriesSource, o: StyledOptions, env: ViewEnv): CandleInput {
  const bars: Candle[] = source.rows.map((row) => ({
    ...ohlc(source, row),
    borderColor: text(row.item.borderColor),
    wickColor: text(row.item.wickColor),
  }));
  return {
    bars,
    barSpacing: env.barSpacing,
    dpr: env.dpr,
    upColor: o.upColor,
    downColor: o.downColor,
    borderUpColor: o.borderUpColor,
    borderDownColor: o.borderDownColor,
    wickUpColor: o.wickUpColor,
    wickDownColor: o.wickDownColor,
    wickVisible: o.wickVisible,
    borderVisible: o.borderVisible,
  };
}

export function barLook(source: SeriesSource, o: StyledOptions, env: ViewEnv): BarInput {
  return {
    bars: source.rows.map((row) => ohlc(source, row)),
    barSpacing: env.barSpacing,
    dpr: env.dpr,
    upColor: o.upColor,
    downColor: o.downColor,
    openVisible: o.openVisible,
    thinBars: o.thinBars,
  };
}

/** Whitespace has no row, so the line joins the values either side of it, as in the library. */
function linePoints({ rows, y }: SeriesSource, colorKey?: string): LinePoint[] {
  return rows.map((row) => ({ x: row.x, y: y(row.close), color: colorKey ? text(row.item[colorKey]) : undefined }));
}

function lineOptions(o: StyledOptions, env: ViewEnv) {
  return {
    lineWidth: o.lineWidth,
    lineStyle: o.lineStyle,
    lineType: o.lineType,
    lineVisible: o.lineVisible,
    pointMarkersVisible: o.pointMarkersVisible,
    pointMarkersRadius: o.pointMarkersRadius,
    barSpacing: env.barSpacing,
    dpr: env.dpr,
  };
}

export function lineLook(source: SeriesSource, o: StyledOptions, env: ViewEnv): LineInput {
  return { ...lineOptions(o, env), points: linePoints(source, 'color'), color: o.color };
}

export function areaLook(source: SeriesSource, o: StyledOptions, env: ViewEnv): AreaInput {
  return {
    ...lineOptions(o, env),
    points: linePoints(source, 'lineColor'),
    lineColor: o.lineColor,
    topColor: o.topColor,
    bottomColor: o.bottomColor,
    paneHeight: env.paneHeight,
  };
}

export function baselineLook(source: SeriesSource, o: StyledOptions, env: ViewEnv): BaselineInput {
  return {
    ...lineOptions(o, env),
    points: linePoints(source),
    baseY: source.y(o.baseValue.price),
    topLineColor: o.topLineColor,
    topFillColor1: o.topFillColor1,
    topFillColor2: o.topFillColor2,
    bottomLineColor: o.bottomLineColor,
    bottomFillColor1: o.bottomFillColor1,
    bottomFillColor2: o.bottomFillColor2,
    paneHeight: env.paneHeight,
  };
}

/** One point per bar slot, so that neighbouring columns are neighbouring bars. */
export function histogramLook({ rows, x, y, visible }: SeriesSource, o: StyledOptions, env: ViewEnv): HistogramInput {
  const points: LinePoint[] = [];
  if (visible) {
    let next = 0;
    for (let index = visible.from - 1; index <= visible.to + 1; index++) {
      while (next < rows.length && rows[next].index < index) next++;
      const row = next < rows.length && rows[next].index === index ? rows[next] : null;
      points.push({ x: x(index), y: row ? y(row.close) : null, color: text(row?.item.color) });
    }
  }
  return { points, color: o.color, baseY: y(o.base), barSpacing: env.barSpacing, dpr: env.dpr };
}

/** The input a series of the model gives its renderer. */
function ofModel<Input>(look: (source: SeriesSource, options: StyledOptions, env: ViewEnv) => Input) {
  return (model: ChartModel, series: Series, env: ViewEnv): Input => look(modelSource(model, series), styled(series), env);
}

export const candleInput = ofModel(candleLook);
export const barInput = ofModel(barLook);
export const lineInput = ofModel(lineLook);
export const areaInput = ofModel(areaLook);
export const baselineInput = ofModel(baselineLook);
export const histogramInput = ofModel(histogramLook);

export interface SeriesView {
  update(model: ChartModel, series: Series, env: ViewEnv): void;
  draw(region: Region): void;
  dispose(): void;
}

function view<Input>(renderer: Renderer<Input>, input: (model: ChartModel, series: Series, env: ViewEnv) => Input): SeriesView {
  return {
    update: (model, series, env) => renderer.update(input(model, series, env)),
    draw: (region) => renderer.draw(region),
    dispose: () => renderer.dispose(),
  };
}

export const SERIES_VIEWS: Record<Exclude<SeriesKind, 'Custom'>, (device: GlDevice) => SeriesView> = {
  Candlestick: (device) => view(createCandleRenderer(device), candleInput),
  Bar: (device) => view(createBarRenderer(device), barInput),
  Line: (device) => view(createLineRenderer(device), lineInput),
  Area: (device) => view(createAreaRenderer(device), areaInput),
  Baseline: (device) => view(createBaselineRenderer(device), baselineInput),
  Histogram: (device) => view(createHistogramRenderer(device), histogramInput),
};

const CLEAR = 'rgba(0, 0, 0, 0)';

/** The line of an area or baseline series with no fill, which is drawn again over the others while hovered. */
export const LINE_VIEWS: Record<'Area' | 'Baseline', (device: GlDevice) => SeriesView> = {
  Area: (device) => view(createAreaRenderer(device), (model, series, env) => ({ ...areaInput(model, series, env), topColor: CLEAR, bottomColor: CLEAR })),
  Baseline: (device) =>
    view(createBaselineRenderer(device), (model, series, env) => ({
      ...baselineInput(model, series, env),
      topFillColor1: CLEAR,
      topFillColor2: CLEAR,
      bottomFillColor1: CLEAR,
      bottomFillColor2: CLEAR,
    })),
};

export interface LastValue {
  price: number;
  /** CSS pixels from the top of the pane. */
  y: number;
  /** The price line's colour: the series' own, else the bar's. */
  color: string;
  text: string;
}

export function barColor(kind: SeriesKind, o: StyledOptions, row: Pick<Row, 'open' | 'close' | 'item'>): string {
  switch (kind) {
    case 'Candlestick':
    case 'Bar':
      return text(row.item.color) ?? (isUp(row) ? o.upColor : o.downColor);
    case 'Area':
      return text(row.item.lineColor) ?? o.lineColor;
    case 'Baseline':
      return row.close >= o.baseValue.price ? o.topLineColor : o.bottomLineColor;
    default:
      return text(row.item.color) ?? o.color;
  }
}

/** The series' last bar (`global`), or the last one up to the right edge of the view. */
export function lastValue(model: ChartModel, series: Series, global: boolean): LastValue | null {
  const visible = model.timeScale().visibleStrictRange();
  const first = series.firstValue();
  if (!series.visible() || !visible || !first) return null;
  const scale = series.priceScale();
  if (!scale.getVisibleRange()) return null;
  const { rows, kind } = series.source;
  const row = global ? rows[rows.length - 1] : series.source.rowByIndex(visible.to, MismatchDirection.NearestLeft);
  if (!row) return null;
  const o = styled(series);
  return {
    price: row.close,
    y: scale.priceToCoordinate(row.close, first.value),
    color: o.priceLineColor || barColor(kind, o, row),
    text: scale.formatPrice(row.close, first.value, series.formatter()),
  };
}
