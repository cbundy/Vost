/**
 * The time axis, the right price axis, the last value labels and the crosshair's labels, on a 2D canvas of the
 * adapter's own over FerroChart's. FerroChart takes no formatters, so its axes are off and `lookOptions` keeps their
 * room with padding. Ticks and drawing are the WebGL engine's.
 */
import { CrosshairMode } from 'lightweight-charts';
import type { Area } from '../adapter/paneViews';
import type { DataStore, SeriesData } from '../webgl/model/dataStore';
import { createPriceFormatter } from '../webgl/model/priceFormat';
import { boldWeight, formatTickMark, maxTickLabelWidth, selectTickIndexes } from '../webgl/model/timeTicks';
import { MismatchDirection, type Time, type TimeScaleOptions } from '../webgl/model/types';
import { formatCrosshairTime } from '../webgl/render/crosshairTime';
import { barColor } from '../webgl/seriesViews';
import {
  contrast,
  drawAxes,
  fixLabelOverlap,
  priceAxisWidth,
  timeAxisHeight,
  type AxisLabel,
  type PriceAxis,
  type TextFont,
  type ValueLabel,
} from '../webgl/textLayer';
import type { AxisRoom, LookedAt } from './look';
import type { PaneScales, ScaledSeries } from './scales';

export interface LabelledSeries {
  options: Record<string, any>;
  data: SeriesData;
  source: ScaledSeries;
}

export interface AxesPane {
  /** Where FerroChart drew the pane's plot. */
  rect: Area;
  scales: PaneScales;
  series: readonly LabelledSeries[];
}

export interface AxesScene {
  options: LookedAt;
  store: DataStore;
  /** FerroChart's canvas, in CSS and in device pixels. */
  canvas: { width: number; height: number; pixelWidth: number; pixelHeight: number };
  /** The room FerroChart was last told to keep. */
  room: AxisRoom;
  panes: readonly AxesPane[];
  /** The logical indices of the bars in view, and where one is from the plot's left edge. */
  visible: { from: number; to: number } | null;
  barSpacing: number;
  x(logical: number): number | null;
  /** The last bar the last value labels may show. */
  lastShown: number | null;
  /** The crosshair's labels: a time at an x, and a value of a pane's right scale at a y from the pane's top. */
  crosshair: { time: { time: number; x: number } | null; price: { pane: number; value: number; y: number } | null };
}

const fontOf = ({ layout }: LookedAt): TextFont => ({ size: layout.fontSize, family: layout.fontFamily });

/** The room the axes need for these price labels. */
export function axisRoom(ctx: CanvasRenderingContext2D, options: LookedAt, labels: readonly string[]): AxisRoom {
  const { rightPriceScale, timeScale, layout } = options;
  return {
    right: rightPriceScale.visible === false ? 0 : priceAxisWidth(ctx, fontOf(options), labels, rightPriceScale.minimumWidth),
    bottom: timeScale.visible === false ? 0 : timeAxisHeight(layout.fontSize, timeScale.minimumHeight),
  };
}

/**
 * The last value label of each series of a pane that has one or a title, moved apart as lightweight-charts moves them.
 * A series is labelled at the height its own scale gives it, in that scale's mode and in its own format.
 */
export function lastValues(pane: AxesPane, lastShown: number | null, options: LookedAt): (AxisLabel & { series: LabelledSeries })[] {
  if (lastShown === null) return [];
  const { scales, rect } = pane;
  const height = options.layout.fontSize * (1 + 5 / 12);
  const labels = pane.series.flatMap((series) => {
    const { lastValueVisible, title, visible, priceScaleId, priceLineColor } = series.options;
    if (visible === false || (!lastValueVisible && !title)) return [];
    const row = series.data.rowByIndex(lastShown, MismatchDirection.NearestLeft);
    const scale = scales.get(priceScaleId);
    const first = series.source.firstValue();
    if (!row || !scale || !first) return [];
    const y = scales.priceToY(series.source, row.close, rect.height);
    if (y === null) return [];
    const color: string = priceLineColor || barColor(series.data.kind, series.options as never, row);
    const text = scale.formatPrice(row.close, first.value, createPriceFormatter(series.options.priceFormat));
    return [{ series, coordinate: y, y, height, color, value: lastValueVisible ? text : null, title: title as string }];
  });
  if (options.rightPriceScale.alignLabels !== false) {
    // Away from the last value of the first series of the right scale, as in the library.
    const first = labels.find((label) => label.series.options.priceScaleId === 'right');
    fixLabelOverlap(labels, first?.coordinate ?? rect.height / 2, rect.height);
  }
  return labels;
}

/** The marks of a pane's right scale where FerroChart draws its values; none while nothing is on the scale. */
function priceMarks({ scales, rect }: AxesPane): PriceAxis['marks'] {
  const { right, drawn } = scales;
  if (right.isUnused() || !right.extent() || !drawn?.range) return [];
  return right.marksOn(
    rect.height,
    (value) => scales.valueToY(value, rect.height)!,
    (y) => scales.yToValue(y, rect.height)!,
  );
}

/** The longest labels the crosshair could put on a scale, so that its axis does not change width under the pointer. */
function crosshairExtremes({ scales, rect }: AxesPane, { crosshair }: LookedAt): string[] {
  const { right } = scales;
  const labelled = crosshair.mode !== CrosshairMode.Hidden && crosshair.horzLine.visible && crosshair.horzLine.labelVisible;
  if (!labelled || right.isUnused()) return [];
  const ends = [scales.yToValue(1, rect.height), scales.yToValue(rect.height - 2, rect.height)];
  if (ends.some((end) => end === null)) return [];
  const [low, high] = [Math.min(...(ends as number[])), Math.max(...(ends as number[]))];
  return [Math.floor(low) + 0.11111111111111, Math.ceil(high) - 0.11111111111111].map((value) => right.formatter().format(value));
}

function timeMarks({ options, store, visible, barSpacing, x }: AxesScene) {
  if (!visible || !barSpacing) return [];
  const timeScale = options.timeScale as TimeScaleOptions;
  const gap = Math.ceil(maxTickLabelWidth(options.layout.fontSize, timeScale.tickMarkMaxCharacterLength) / barSpacing);
  const { times, weights } = store;
  const shown = selectTickIndexes(weights, gap).filter((i) => i >= Math.floor(visible.from) && i <= Math.ceil(visible.to));
  if (!shown.length) return [];
  // Of the marks in view: a new year scrolled off must not take the bold from the months.
  const bold = boldWeight(shown.map((i) => weights[i]));
  return shown.map((i) => ({
    x: x(i)!,
    label: formatTickMark(times[i] as Time, weights[i], timeScale, options.localization.locale),
    bold: weights[i] >= bold,
  }));
}

/** The crosshair's label on a price axis, which keeps its place whatever else is there. */
function crosshairValue({ options, crosshair }: AxesScene, pane: AxesPane, index: number): ValueLabel[] {
  const { price } = crosshair;
  const { right } = pane.scales;
  if (price?.pane !== index || right.isUnused()) return [];
  const { background, text } = contrast(options.crosshair.horzLine.labelBackgroundColor);
  const { ticksVisible } = options.rightPriceScale as { ticksVisible?: boolean };
  return [{ y: price.y, fixed: true, text: right.formatter().format(price.value), textColor: text, backColor: background, tickVisible: !!ticksVisible }];
}

export class Axes {
  readonly canvas = document.createElement('canvas');

  constructor(parent: HTMLElement) {
    Object.assign(this.canvas.style, { position: 'absolute', left: '0px', top: '0px', pointerEvents: 'none', display: 'block' });
    parent.appendChild(this.canvas);
  }

  /** The room the axes take with no label to measure. */
  emptyRoom(options: LookedAt): AxisRoom {
    return axisRoom(this.context(), options, []);
  }

  /** Draws the axes in the room they were given, and returns the room their labels need. */
  draw(scene: AxesScene): AxisRoom {
    const { options, canvas, room, panes, crosshair } = scene;
    const ctx = this.context();
    const dpr = window.devicePixelRatio || 1;
    // Setting a size clears the canvas, and is not free.
    if (this.canvas.width !== canvas.pixelWidth || this.canvas.height !== canvas.pixelHeight) {
      this.canvas.width = canvas.pixelWidth;
      this.canvas.height = canvas.pixelHeight;
      this.canvas.style.width = `${canvas.width}px`;
      this.canvas.style.height = `${canvas.height}px`;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    const labels: string[] = [];
    const drawn = panes.map((pane, index) => {
      const { rect } = pane;
      if (!room.right) return { top: rect.y, height: rect.height, left: null, right: null };
      const marks = priceMarks(pane);
      const values = lastValues(pane, scene.lastShown, options)
        // The titles are the pane layer's.
        .map(({ y, color, value }) => ({ y, color, value, title: '' }));
      const pointed = crosshairValue(scene, pane, index);
      labels.push(...marks.map((mark) => mark.label), ...crosshairExtremes(pane, options));
      labels.push(...values.flatMap((label) => label.value ?? []), ...pointed.map((label) => label.text));
      const right: PriceAxis = {
        marks,
        labels: [...values, ...pointed],
        // Already moved apart, with the titles beside them.
        alignLabels: false,
        center: 0,
        borderVisible: (options.rightPriceScale as { borderVisible?: boolean }).borderVisible !== false,
        borderColor: (options.rightPriceScale as { borderColor: string }).borderColor,
      };
      return { top: rect.y, height: rect.height, left: null, right };
    });

    const { timeScale, layout, localization, crosshair: { vertLine } } = options;
    const time = timeScale as { borderVisible?: boolean; borderColor: string };
    const { background, text } = contrast(vertLine.labelBackgroundColor);
    drawAxes(ctx, {
      width: canvas.width,
      dpr,
      font: fontOf(options),
      textColor: layout.textColor,
      background: layout.background.color!,
      leftAxisWidth: 0,
      rightAxisWidth: room.right,
      paneWidth: canvas.width - room.right,
      panes: drawn,
      time: room.bottom
        ? {
            top: canvas.height - room.bottom,
            height: room.bottom,
            marks: timeMarks(scene),
            borderVisible: time.borderVisible !== false,
            borderColor: time.borderColor,
            labels: crosshair.time
              ? [
                  {
                    x: crosshair.time.x,
                    text: formatCrosshairTime(crosshair.time.time, localization, timeScale as TimeScaleOptions),
                    textColor: text,
                    backColor: background,
                    tickVisible: !!(timeScale as { ticksVisible?: boolean }).ticksVisible,
                  },
                ]
              : [],
          }
        : null,
    });
    return axisRoom(ctx, options, labels);
  }

  private context(): CanvasRenderingContext2D {
    return this.canvas.getContext('2d')!;
  }
}
