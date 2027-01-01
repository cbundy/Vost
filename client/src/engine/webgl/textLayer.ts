/**
 * The text canvas: price and time axis labels, last value labels, primitives' labels and the axis borders, placed as
 * lightweight-charts places them. Positions are in CSS pixels; the context is scaled to the device's.
 */
import { parseColor } from './geometry/color';

const BORDER = 1;
const TICK = 5;
/** The room a price label keeps from the axis' outer edge beyond its padding. */
const LABEL_OFFSET = 5;
/** What an axis with no label yet is measured as. */
const EMPTY_LABEL_WIDTH = 34;

export interface TextFont {
  size: number;
  family: string;
}

export const fontString = (font: TextFont, bold = false) => `${bold ? 'bold ' : ''}${font.size}px ${font.family}`;

/** The library measures labels with these digits read as 0, so that a box does not change width as its digits do. */
const DIGITS = /[2-9]/g;
/** As `DIGITS`, for the labels on the time axis. */
const TIME_DIGITS = /[1-9]/g;

function metrics(ctx: CanvasRenderingContext2D, text: string, digits: RegExp): TextMetrics {
  ctx.save();
  ctx.textBaseline = 'middle';
  const measured = ctx.measureText(text.replace(digits, '0'));
  ctx.restore();
  return measured;
}

export const textWidth = (ctx: CanvasRenderingContext2D, text: string, digits = DIGITS) => metrics(ctx, text, digits).width;

/** How far below the middle of its row a label is written, so that its glyphs and not its font box are centred. */
export function midCorrection(ctx: CanvasRenderingContext2D, text: string, digits = DIGITS): number {
  const { actualBoundingBoxAscent, actualBoundingBoxDescent } = metrics(ctx, text, digits);
  return ((actualBoundingBoxAscent || 0) - (actualBoundingBoxDescent || 0)) / 2;
}

const padding = (fontSize: number) => (fontSize / 12) * TICK;

export function priceAxisWidth(ctx: CanvasRenderingContext2D, font: TextFont, labels: readonly string[], minimum = 0): number {
  ctx.font = fontString(font);
  let widest = 0;
  for (const label of labels) widest = Math.max(widest, textWidth(ctx, label));
  const width = Math.ceil(BORDER + TICK + 2 * padding(font.size) + LABEL_OFFSET + (widest || EMPTY_LABEL_WIDTH));
  return Math.max(width + (width % 2), minimum);
}

export function timeAxisHeight(fontSize: number, minimum = 0): number {
  const height = Math.ceil(BORDER + TICK + fontSize + (10 * fontSize) / 12);
  return Math.max(height + (height % 2), minimum);
}

/** A last value on an axis: the value in a box on the axis, the series' title in one beside it inside the pane. */
export interface AxisLabel {
  /** From the top of the pane. */
  y: number;
  color: string;
  value: string | null;
  title: string;
  /** Of both boxes; empty or absent, black or white as `color` asks. */
  textColor?: string;
}

/** A primitive's label on a price axis. */
export interface ValueLabel {
  /** From the top of the pane. */
  y: number;
  /** It stays at `y` whatever else is there. */
  fixed: boolean;
  text: string;
  textColor: string;
  backColor: string;
  tickVisible: boolean;
}

/** A primitive's label on the time axis. */
export interface TimeAxisLabel {
  /** From the left of the panes. */
  x: number;
  text: string;
  textColor: string;
  backColor: string;
  tickVisible: boolean;
}

/** A label in a box at a price axis: a value on the axis, or a series' title beside it inside the pane. */
export interface PriceLabel {
  text: string;
  textColor: string;
  backColor: string;
  side: 'left' | 'right';
  /** The x of the axis' edge against the panes. */
  edge: number;
  /** The middle of the label, from the top of the chart. */
  y: number;
  tickVisible?: boolean;
  /** Above and below the text, for the crosshair's and primitives' labels, which are taller. */
  extraPadding?: number;
  /** Set for a title inside the pane: the colour of the line that parts it from the axis. */
  separator?: string;
}

/**
 * Draws a label as the library does, its box snapped to device pixels and rounded on the corners away from the axis'
 * edge. The context is scaled to the device's pixels and writes with a middle baseline.
 */
export function drawPriceLabel(ctx: CanvasRenderingContext2D, dpr: number, font: TextFont, label: PriceLabel): void {
  const inPane = label.separator !== undefined;
  // A value's box goes from the edge into its axis, a title's from the edge into the pane.
  const rightwards = (label.side === 'right') !== inPane;
  const way = rightwards ? 1 : -1;
  const space = padding(font.size);
  const tickSize = inPane ? 0 : TICK;
  const border = inPane ? BORDER : 0;
  ctx.font = fontString(font);
  const width = Math.round((BORDER + 2 * space + tickSize + Math.ceil(textWidth(ctx, label.text))) * dpr);
  const tickHeight = Math.max(1, Math.floor(dpr));
  let height = Math.round((font.size + (5 * font.size) / 12 + 2 * (label.extraPadding ?? 0)) * dpr);
  if (height % 2 !== tickHeight % 2) height += 1;
  const middle = Math.round(label.y * dpr) - Math.floor(dpr * 0.5);
  const boxTop = Math.floor(middle + tickHeight / 2 - height / 2);
  const edge = Math.round(label.edge * dpr);
  const borderWidth = border && Math.max(1, Math.floor(border * dpr));
  const inside = edge + way * borderWidth;
  const radius = 2 * dpr;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = label.backColor;
  ctx.beginPath();
  ctx.roundRect(rightwards ? inside : inside - width, boxTop, width, height, rightwards ? [0, radius, radius, 0] : [radius, 0, 0, radius]);
  ctx.fill();
  if (label.tickVisible) {
    ctx.fillStyle = label.textColor;
    const tick = Math.round(TICK * dpr);
    ctx.fillRect(rightwards ? inside : inside - tick, middle, tick, tickHeight);
  }
  if (label.separator) {
    ctx.fillStyle = label.separator;
    ctx.fillRect(Math.min(edge, inside), boxTop, borderWidth, height);
  }
  ctx.restore();
  ctx.fillStyle = label.textColor;
  ctx.textAlign = rightwards ? 'left' : 'right';
  // Set here: the overlay writes titles again on a canvas where nothing else may have set it.
  ctx.textBaseline = 'middle';
  // A title on the right axis stands one border further off than one on the left, as in the library.
  const offset = tickSize + space + (inPane ? border * (rightwards ? 1 : 2) : 0);
  ctx.fillText(label.text, label.edge + way * offset, (boxTop + height / 2) / dpr + midCorrection(ctx, label.text));
}

/** A title and the pane row that clips it, kept so that it can be written again over what primitives draw on top. */
export interface TitleBox extends PriceLabel {
  top: number;
  height: number;
}

/** What primitives draw on an axis themselves, under its text (`bottom`) or over its tick marks (`normal`). */
export type AxisViews = (zOrder: 'bottom' | 'normal', area: { x: number; y: number; width: number; height: number }) => void;

export interface PriceAxis {
  marks: readonly { y: number; label: string }[];
  /** In the order of their sources on the scale. */
  labels: readonly (AxisLabel | ValueLabel)[];
  /** Whether labels are moved apart, and the y they are moved away from. */
  alignLabels: boolean;
  center: number;
  borderVisible: boolean;
  borderColor: string;
  views?: AxisViews;
}

export interface AxesInput {
  width: number;
  dpr: number;
  font: TextFont;
  textColor: string;
  /** The chart's background, which parts a title from its axis. */
  background: string;
  leftAxisWidth: number;
  rightAxisWidth: number;
  paneWidth: number;
  panes: readonly { top: number; height: number; left: PriceAxis | null; right: PriceAxis | null }[];
  time: {
    top: number;
    height: number;
    marks: readonly { x: number; label: string; bold: boolean }[];
    borderVisible: boolean;
    borderColor: string;
    labels?: readonly TimeAxisLabel[];
    views?: AxisViews;
  } | null;
}

/** Black on a light colour, white on a dark one. */
export function contrast(color: string): { background: string; text: string } {
  const [r, g, b, a] = parseColor(color);
  if (a === 0) return { background: color, text: '#FFFFFF' };
  const [red, green, blue] = [r, g, b].map((v) => Math.round((v / a) * 255));
  const gray = 0.199 * red + 0.687 * green + 0.114 * blue;
  return { background: `rgb(${red}, ${green}, ${blue})`, text: gray > 160 ? '#000000' : '#FFFFFF' };
}

export function clipped(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, draw: () => void): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, width, height);
  ctx.clip();
  draw();
  ctx.restore();
}

interface Placed {
  /** Where it asks to be. */
  coordinate: number;
  /** Where it is drawn. */
  y: number;
  height: number;
}

/** The library's `recalculateOverlapping`: each label clear of the one before it, away from the centre. */
function spread(labels: Placed[], direction: 1 | -1, paneHeight: number): void {
  if (!labels.length) return;
  let groupStart = 0;
  const first = labels[0];
  let space = Math.max(0, direction * (paneHeight / 2 - first.y + first.height / 2));
  for (let i = 1; i < labels.length; i++) {
    const label = labels[i];
    const previous = labels[i - 1];
    const { height } = previous;
    const overlaps = direction === 1 ? label.y > previous.y - height : label.y < previous.y + height;
    if (!overlaps) {
      groupStart = i;
      space = direction === 1 ? previous.y - height - label.y : label.y - (previous.y + height);
      continue;
    }
    label.y = previous.y - height * direction;
    const edge = label.y - (direction * height) / 2;
    const outside = direction === 1 ? edge < 0 : edge > paneHeight;
    if (outside && space > 0) {
      // The whole group moves back into view, as far as there is room behind it.
      const shift = Math.min(direction === 1 ? -1 - edge : edge - paneHeight, space);
      for (let k = groupStart; k < labels.length; k++) labels[k].y += direction * shift;
      space -= shift;
    }
  }
}

/** The library's `_fixLabelOverlap`: moves the labels of one axis of a pane so that none covers another. */
export function fixLabelOverlap(labels: Placed[], center: number, paneHeight: number): void {
  const top = labels.filter((l) => l.coordinate <= center).sort((a, b) => b.coordinate - a.coordinate);
  const bottom = labels.filter((l) => l.coordinate > center);
  // The label nearest the centre holds both halves apart.
  if (top.length && bottom.length) bottom.push(top[0]);
  bottom.sort((a, b) => a.coordinate - b.coordinate);
  for (const label of labels) {
    const half = Math.floor(label.height / 2);
    const at = label.coordinate;
    if (at > -half && at < half) label.y = half;
    if (at > paneHeight - half && at < paneHeight + half) label.y = paneHeight - half;
  }
  spread(top, 1, paneHeight);
  spread(bottom, -1, paneHeight);
}

function priceAxis(
  ctx: CanvasRenderingContext2D,
  input: AxesInput,
  axis: PriceAxis,
  side: 'left' | 'right',
  top: number,
  height: number,
  titles: TitleBox[],
): void {
  const right = side === 'right';
  const width = right ? input.rightAxisWidth : input.leftAxisWidth;
  /** The axis' edge against the panes. */
  const edge = right ? input.leftAxisWidth + input.paneWidth : input.leftAxisWidth;
  const inset = TICK + padding(input.font.size);
  const area = { x: right ? edge : 0, y: top, width, height };
  if (axis.borderVisible) {
    ctx.fillStyle = axis.borderColor;
    ctx.fillRect(right ? edge : edge - BORDER, top, BORDER, height);
  }
  axis.views?.('bottom', area);
  clipped(ctx, area.x, top, width, height, () => {
    ctx.font = fontString(input.font);
    ctx.fillStyle = input.textColor;
    ctx.textAlign = right ? 'left' : 'right';
    for (const mark of axis.marks) {
      ctx.fillText(mark.label, Math.round(right ? edge + inset : edge - inset), top + mark.y + midCorrection(ctx, mark.label));
    }
  });
  axis.views?.('normal', area);

  const boxHeight = input.font.size + (5 * input.font.size) / 12;
  const placed = axis.labels.map((label) => ({
    label,
    coordinate: label.y,
    y: label.y,
    height: 'text' in label ? input.font.size + (9 * input.font.size) / 12 : boxHeight,
  }));
  if (axis.alignLabels) {
    fixLabelOverlap(
      placed.filter(({ label }) => !('text' in label) || !label.fixed),
      axis.center,
      height,
    );
  }
  const extraPadding = (2 / 12) * input.font.size;
  for (const { label, y } of placed) {
    if ('text' in label) {
      if (!label.text) continue;
      const { text, textColor, backColor, tickVisible } = label;
      clipped(ctx, area.x, top, width, height, () =>
        drawPriceLabel(ctx, input.dpr, input.font, { text, textColor, backColor, tickVisible, side, edge, y: top + y, extraPadding }),
      );
      continue;
    }
    const { background, text } = contrast(label.color);
    const box = { side, edge, y: top + y, backColor: background, textColor: label.textColor || text };
    clipped(ctx, 0, top, input.width, height, () => {
      if (label.value !== null) drawPriceLabel(ctx, input.dpr, input.font, { ...box, text: label.value });
      if (label.title) {
        const title = { ...box, text: label.title, separator: input.background, top, height };
        titles.push(title);
        drawPriceLabel(ctx, input.dpr, input.font, title);
      }
    });
  }
}

/** A primitive's label on the time axis, kept within the axis at both ends. */
export function drawTimeAxisLabel(
  ctx: CanvasRenderingContext2D,
  input: Pick<AxesInput, 'dpr' | 'font' | 'leftAxisWidth' | 'paneWidth'>,
  label: TimeAxisLabel,
  top: number,
): void {
  const { dpr, font, leftAxisWidth, paneWidth } = input;
  ctx.font = fontString(font);
  const measured = Math.round(textWidth(ctx, label.text, TIME_DIGITS));
  if (measured <= 0) return;
  const unit = font.size / 12;
  const margin = 9 * unit;
  const width = measured + 2 * margin;
  let at = label.x;
  let left = Math.floor(at - width / 2) + 0.5;
  if (left < 0) {
    at -= left;
    left = Math.floor(at - width / 2) + 0.5;
  } else if (left + width > paneWidth) {
    at -= left + width - paneWidth;
    left = Math.floor(at - width / 2) + 0.5;
  }
  const x = leftAxisWidth + left;
  const height = Math.ceil(BORDER + TICK + 3 * unit + font.size + 3 * unit);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = label.backColor;
  const x1 = Math.round(x * dpr);
  const y1 = Math.round(top * dpr);
  ctx.beginPath();
  ctx.roundRect(x1, y1, Math.round((x + width) * dpr) - x1, Math.round((top + height) * dpr) - y1, [0, 0, 2 * dpr, 2 * dpr]);
  ctx.fill();
  if (label.tickVisible) {
    const tickWidth = Math.max(1, Math.floor(dpr));
    ctx.fillStyle = label.textColor;
    ctx.fillRect(Math.round((leftAxisWidth + label.x) * dpr) - Math.floor(dpr * 0.5), y1, tickWidth, Math.round(TICK * dpr));
  }
  ctx.restore();
  ctx.fillStyle = label.textColor;
  ctx.textAlign = 'left';
  // One string stands for all, so that the labels keep one baseline.
  ctx.fillText(label.text, x + margin, top + BORDER + TICK + 3 * unit + font.size / 2 + midCorrection(ctx, 'Apr0'));
}

/** Draws the axes; returns each pane's titles. */
export function drawAxes(ctx: CanvasRenderingContext2D, input: AxesInput): TitleBox[][] {
  ctx.setTransform(input.dpr, 0, 0, input.dpr, 0, 0);
  ctx.textBaseline = 'middle';
  const titles = input.panes.map((pane) => {
    const own: TitleBox[] = [];
    if (pane.left) priceAxis(ctx, input, pane.left, 'left', pane.top, pane.height, own);
    if (pane.right) priceAxis(ctx, input, pane.right, 'right', pane.top, pane.height, own);
    return own;
  });
  const { time } = input;
  if (!time) return titles;
  if (time.borderVisible) {
    ctx.fillStyle = time.borderColor;
    // Under the time scale, and one pixel into each corner where a bordered price axis comes down to it.
    const bordered = (side: 'left' | 'right') => input.panes.some((pane) => pane[side]?.borderVisible);
    const before = bordered('left') ? BORDER : 0;
    const after = bordered('right') ? BORDER : 0;
    ctx.fillRect(input.leftAxisWidth - before, time.top, before + input.paneWidth + after, BORDER);
  }
  const area = { x: input.leftAxisWidth, y: time.top, width: input.paneWidth, height: time.height };
  time.views?.('bottom', area);
  clipped(ctx, input.leftAxisWidth, time.top, input.paneWidth, time.height, () => {
    const y = time.top + BORDER + TICK + (3 * input.font.size) / 12 + input.font.size / 2;
    ctx.textAlign = 'center';
    ctx.fillStyle = input.textColor;
    for (const mark of time.marks) {
      ctx.font = fontString(input.font, mark.bold);
      ctx.fillText(mark.label, input.leftAxisWidth + mark.x, y);
    }
  });
  time.views?.('normal', area);
  clipped(ctx, area.x, area.y, area.width, area.height, () => {
    for (const label of time.labels ?? []) if (label.text) drawTimeAxisLabel(ctx, input, label, time.top);
  });
  return titles;
}
