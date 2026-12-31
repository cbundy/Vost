/**
 * The text canvas: price and time axis labels, last value labels and the axis borders, placed as lightweight-charts
 * places them. Everything is in CSS pixels; the context is scaled to the device's.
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

const padding = (fontSize: number) => (fontSize / 12) * TICK;

export function priceAxisWidth(ctx: CanvasRenderingContext2D, font: TextFont, labels: readonly string[], minimum = 0): number {
  ctx.font = fontString(font);
  let widest = 0;
  for (const label of labels) widest = Math.max(widest, ctx.measureText(label).width);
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
}

export interface PriceAxis {
  marks: readonly { y: number; label: string }[];
  labels: readonly AxisLabel[];
  borderVisible: boolean;
  borderColor: string;
}

export interface AxesInput {
  width: number;
  dpr: number;
  font: TextFont;
  textColor: string;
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

function priceAxis(ctx: CanvasRenderingContext2D, input: AxesInput, axis: PriceAxis, side: 'left' | 'right', top: number, height: number): void {
  const right = side === 'right';
  const width = right ? input.rightAxisWidth : input.leftAxisWidth;
  /** The axis' edge against the panes. */
  const edge = right ? input.leftAxisWidth + input.paneWidth : input.leftAxisWidth;
  const inset = TICK + padding(input.font.size);
  if (axis.borderVisible) {
    ctx.fillStyle = axis.borderColor;
    ctx.fillRect(right ? edge : edge - BORDER, top, BORDER, height);
  }
  clipped(ctx, right ? edge : 0, top, width, height, () => {
    ctx.font = fontString(input.font);
    ctx.fillStyle = input.textColor;
    ctx.textAlign = right ? 'left' : 'right';
    for (const mark of axis.marks) ctx.fillText(mark.label, Math.round(right ? edge + inset : edge - inset), top + mark.y);
  });

  const boxHeight = input.font.size + (5 * input.font.size) / 12;
  for (const label of axis.labels) {
    const { background, text } = contrast(label.color);
    const middle = top + label.y;
    const box = (words: string, inAxis: boolean) => {
      ctx.font = fontString(input.font);
      const boxWidth = Math.ceil(BORDER + 2 * padding(input.font.size) + (inAxis ? TICK : 0) + ctx.measureText(words).width);
      // In the axis the box starts at the edge; in the pane it ends there.
      const x = inAxis === right ? edge : edge - boxWidth;
      ctx.fillStyle = background;
      ctx.fillRect(x, middle - boxHeight / 2, boxWidth, boxHeight);
      ctx.fillStyle = text;
      ctx.textAlign = 'center';
      ctx.fillText(words, x + boxWidth / 2, middle);
    };
    clipped(ctx, 0, top, input.width, height, () => {
      if (label.value !== null) box(label.value, true);
      if (label.title) box(label.title, false);
    });
  }
}

export function drawAxes(ctx: CanvasRenderingContext2D, input: AxesInput): void {
  ctx.setTransform(input.dpr, 0, 0, input.dpr, 0, 0);
  ctx.textBaseline = 'middle';
  for (const pane of input.panes) {
    if (pane.left) priceAxis(ctx, input, pane.left, 'left', pane.top, pane.height);
    if (pane.right) priceAxis(ctx, input, pane.right, 'right', pane.top, pane.height);
  }
  const { time } = input;
  if (!time) return;
  if (time.borderVisible) {
    ctx.fillStyle = time.borderColor;
    ctx.fillRect(0, time.top, input.width, BORDER);
  }
  clipped(ctx, input.leftAxisWidth, time.top, input.paneWidth, time.height, () => {
    const y = time.top + BORDER + TICK + (3 * input.font.size) / 12 + input.font.size / 2;
    ctx.textAlign = 'center';
    ctx.fillStyle = input.textColor;
    for (const mark of time.marks) {
      ctx.font = fontString(input.font, mark.bold);
      ctx.fillText(mark.label, input.leftAxisWidth + mark.x, y);
    }
  });
}
