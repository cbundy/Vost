/** The last value and title of a series on its pane's axis, drawn over the canvas Vela draws its axes on. */
const ROW = 16;
const PADDING = 4;

export interface AxisLabel {
  /** The middle of the label, from the top of the chart. */
  y: number;
  color: string;
  /** Empty writes none: Vela writes the market series' value itself. */
  value: string;
  title: string;
}

/**
 * Writes a pane's labels: each value on the axis, right of `width`, and its title against it in the plot. Labels that
 * would overlap each other or `taken`, Vela's own, move down.
 */
export function drawAxisLabels(
  context: CanvasRenderingContext2D,
  labels: readonly AxisLabel[],
  width: number,
  taken: readonly { top: number; height: number }[],
): void {
  const slots = [...taken];
  context.textBaseline = 'middle';
  context.textAlign = 'left';
  for (const label of [...labels].sort((a, b) => a.y - b.y)) {
    let top = label.y - ROW / 2;
    for (const slot of [...slots].sort((a, b) => a.top - b.top)) {
      if (top < slot.top + slot.height && top + ROW > slot.top) top = slot.top + slot.height;
    }
    slots.push({ top, height: ROW });
    const chip = (text: string, x: number) => {
      context.fillStyle = label.color;
      context.fillRect(x, top, context.measureText(text).width + 2 * PADDING, ROW);
      context.fillStyle = '#ffffff';
      context.fillText(text, x + PADDING, top + ROW / 2);
    };
    if (label.value) chip(label.value, width + 1);
    if (label.title) chip(label.title, width - context.measureText(label.title).width - 2 * PADDING - 1);
  }
}
