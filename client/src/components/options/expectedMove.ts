/** Where the band of an Expected Move goes, as pure geometry: the chart only paints it. */
import type { ExpectedMove, OptionsSnapshot } from '../../../../shared/options.ts';
import { formatMove } from '../../lib/options';
import { EXPIRY_ALL } from '../../lib/optionsStudies';

export interface MoveStep {
  expiry: number;
  /** The step's time span on screen, not yet clipped to the pane. */
  x0: number;
  x1: number;
  upper: number;
  lower: number;
  /** The prices `upper` and `lower` on screen. */
  yUpper: number;
  yLower: number;
  label: string;
}

export interface MoveView {
  /** A time in unix seconds, past the last bar too. */
  timeToX: (time: number) => number | null;
  priceToY: (price: number) => number | null;
}

/**
 * Nearest expiry: one step from the snapshot to the expiry. All expiries: one step per expiry, each from the expiry
 * before it (the first from the snapshot), so the band widens like a cone.
 */
export function moveSteps(snapshot: OptionsSnapshot, expiry: number, { timeToX, priceToY }: MoveView): MoveStep[] {
  const { summary, spot, asOf } = snapshot;
  const moves: ExpectedMove[] = expiry === EXPIRY_ALL ? summary.expectedMoves : summary.expectedMove ? [summary.expectedMove] : [];
  let from = asOf;
  return moves.flatMap((m) => {
    const x0 = timeToX(from / 1000);
    const x1 = timeToX(m.expiry / 1000);
    from = m.expiry;
    const upper = spot + m.move;
    const lower = spot - m.move;
    const yUpper = priceToY(upper);
    const yLower = priceToY(lower);
    if (x0 === null || x1 === null || yUpper === null || yLower === null) return [];
    return [{ expiry: m.expiry, x0, x1, upper, lower, yUpper, yLower, label: formatMove(m.move) }];
  });
}
