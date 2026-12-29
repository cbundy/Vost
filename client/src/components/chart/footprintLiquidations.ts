/**
 * The liquidation markers of the Volume Footprint: a dot at each liquidation's price row, at the outer edge of its
 * side of the bar (forced sells left, forced buys right, as the rows have them) so that the numbers stay readable.
 */
import type { OrderFlowLiquidation } from '../../../../shared/orderFlow';
import { rowIndex, rowPrice } from '../../lib/footprint';
import { withOpacity } from '../../lib/plotStyle';

/** The smallest and largest dot radius, in pixels. */
export const MIN_MARKER_PX = 3;
export const MAX_MARKER_PX = 10;
/** The opacity of a dot's fill, so that a number under it still shows. */
const FILL_OPACITY = 80;

export interface LiquidationColumn {
  /** The edges of the bar's rows. */
  left: number;
  right: number;
  liquidations: readonly OrderFlowLiquidation[];
}

export interface LiquidationScales {
  rowSize: number;
  y(price: number): number;
  colors: { buy: string; sell: string; text: string };
}

const valueOf = (l: OrderFlowLiquidation): number => l.price * l.size;

/** Draws the columns' liquidations, sized by their USD value against the largest of them: the area follows the value. */
export function paintLiquidations(ctx: CanvasRenderingContext2D, columns: readonly LiquidationColumn[], { rowSize, y, colors }: LiquidationScales): void {
  const most = columns.reduce((m, c) => c.liquidations.reduce((n, l) => Math.max(n, valueOf(l)), m), 0);
  const marks = columns.flatMap(({ left, right, liquidations }) =>
    liquidations.map((l) => {
      const radius = Math.max(MIN_MARKER_PX, MAX_MARKER_PX * Math.sqrt(valueOf(l) / most));
      const index = rowIndex(l.price, rowSize);
      const middle = (y(rowPrice(index, rowSize)) + y(rowPrice(index + 1, rowSize))) / 2;
      return { x: l.side === 'sell' ? left + radius : right - radius, y: middle, radius, side: l.side };
    }),
  );
  ctx.lineWidth = 1;
  // Outlined in the text colour: a dot often lies on a cell of its own colour.
  ctx.strokeStyle = colors.text;
  // The largest first, so that none hides a smaller one.
  for (const mark of marks.sort((a, b) => b.radius - a.radius)) {
    ctx.fillStyle = withOpacity(colors[mark.side], FILL_OPACITY);
    ctx.beginPath();
    ctx.arc(mark.x, mark.y, mark.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}
