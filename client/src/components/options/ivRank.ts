/**
 * The IV Rank study as pure values and geometry: a box in a corner of the price pane with a ring filled to where today's
 * DVOL sits between its low and high of the last year.
 */
import type { OptionsDvol } from '../../../../shared/options.ts';
import { ivRank } from '../../../../shared/optionsVol.ts';
import { TABLE_INSET } from '../../lib/pine/tableLayout';
import { cornerOrigin } from './optionsDashboard';
import { DASHBOARD_POSITION } from '../../lib/optionsStudies';

export const RANK_TITLE = 'IV Rank';
export const RANK_SIZE = { width: 184, height: 92 };
export const NOT_ENOUGH_DVOL = 'Not enough DVOL history';

export interface RankFigures {
  /** 0 to 100. */
  rank: number;
  /** DVOL index points. */
  low: number;
  high: number;
}

/** The newest close ranked among the year's; null without a range to rank in. */
export function rankFigures(rows: OptionsDvol['rows']): RankFigures | null {
  const closes = rows.map(([, close]) => close);
  const rank = closes.length > 0 ? ivRank(closes[closes.length - 1], closes) : null;
  return rank === null ? null : { rank, low: Math.min(...closes), high: Math.max(...closes) };
}

export interface RankText {
  text: string;
  x: number;
  y: number;
}

export interface RankLayout {
  x: number;
  y: number;
  width: number;
  height: number;
  title: RankText;
  /** The gauge: a ring filled clockwise from the top, between the angles `from` and `to` (radians). */
  ring: { x: number; y: number; radius: number; thickness: number; from: number; to: number };
  /** The whole percent, centred in the ring. */
  percent: RankText;
  /** `label` is left aligned at its `x`, `value` right aligned at its own. */
  rows: Array<{ label: RankText; value: RankText }>;
}

const PAD = 8;
const TITLE_MIDDLE = 13;
const RING = { x: 36, y: 56, radius: 24, thickness: 6 };
const LABEL_LEFT = 74;
const ROW_MIDDLES = [45, 67];
/** The chart writes its High and Low tags this far into the pane's right edge: a box on that side stands clear of them. */
export const PRICE_TAG_WIDTH = 40;

export function rankLayout(figures: RankFigures, pane: { width: number; height: number }, position: number, logo: boolean): RankLayout {
  const size = { width: Math.max(0, Math.min(RANK_SIZE.width, pane.width - 2 * TABLE_INSET)), height: RANK_SIZE.height };
  const right = position === DASHBOARD_POSITION.topRight || position === DASHBOARD_POSITION.bottomRight;
  // Not so far that a narrow pane pushes the box off its left edge.
  const clear = right ? Math.max(0, Math.min(PRICE_TAG_WIDTH, pane.width - size.width - 2 * TABLE_INSET)) : 0;
  const origin = cornerOrigin(position, size, { width: pane.width - clear, height: pane.height }, logo);
  const centre = { x: origin.x + RING.x, y: origin.y + RING.y };
  const top = -Math.PI / 2;
  return {
    ...origin,
    ...size,
    title: { text: RANK_TITLE, x: origin.x + PAD, y: origin.y + TITLE_MIDDLE },
    ring: { ...centre, radius: RING.radius, thickness: RING.thickness, from: top, to: top + (figures.rank / 100) * 2 * Math.PI },
    percent: { text: `${Math.round(figures.rank)}%`, ...centre },
    rows: (
      [
        ['1Y low', figures.low],
        ['1Y high', figures.high],
      ] as const
    ).map(([label, value], i) => ({
      label: { text: label, x: origin.x + LABEL_LEFT, y: origin.y + ROW_MIDDLES[i] },
      value: { text: value.toFixed(1), x: origin.x + size.width - PAD, y: origin.y + ROW_MIDDLES[i] },
    })),
  };
}
