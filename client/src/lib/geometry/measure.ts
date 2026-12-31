/** Pure geometry of the measure: its box, the card's place, what a press on it does and where a drag puts it. No chart imports. */
import { logicalToTime, timeToLogical, type HitOpts, type Pt } from '../drawingGeometry';
import type { Anchor } from '../drawings';

export type Box = { left: number; right: number; top: number; bottom: number };

/** The box between the two points, reaching half a bar (`halfBar` pixels) past each in time so both end bars are inside. */
export function measureExtent(a: Pt, b: Pt, halfBar: number): Box {
  return { left: Math.min(a.x, b.x) - halfBar, right: Math.max(a.x, b.x) + halfBar, top: Math.min(a.y, b.y), bottom: Math.max(a.y, b.y) };
}

/** Space between the box and the card. */
export const CARD_GAP = 11;

const clamp = (v: number, max: number) => Math.max(0, Math.min(v, max));

/**
 * The card's top left corner: level with the end point b, outside the box on b's side; on the other side of the whole
 * box when it would not fit there, and always inside the pane.
 */
export function measureCardPlace(a: Pt, b: Pt, halfBar: number, card: { width: number; height: number }, pane: { width: number; height: number }): Pt {
  const box = measureExtent(a, b, halfBar);
  const right = box.right + CARD_GAP;
  const left = box.left - CARD_GAP - card.width;
  const x = b.x >= a.x ? (right + card.width > pane.width ? left : right) : left < 0 ? right : left;
  return { x: clamp(x, pane.width - card.width), y: clamp(b.y - card.height / 2, pane.height - card.height) };
}

/** What a press does to a shown measure: drag it whole, drag one of its points, or clear it. */
export type MeasurePress = 'move' | 'start' | 'end' | 'clear';

/** The press outcome at p for the measure from a to b. The end point is painted over the start, so it wins where they meet. */
export function measurePress(a: Pt, b: Pt, halfBar: number, p: Pt, opts: HitOpts): MeasurePress {
  const near = (q: Pt) => Math.hypot(p.x - q.x, p.y - q.y) <= opts.handleRadius;
  if (near(b)) return 'end';
  if (near(a)) return 'start';
  const box = measureExtent(a, b, halfBar);
  // A box thinner than a fingertip (a flat or one-bar measure) is still grabbed within the tolerance of its middle.
  const slack = (size: number) => Math.max(0, opts.tolerance - size / 2);
  const sx = slack(box.right - box.left);
  const sy = slack(box.bottom - box.top);
  return p.x >= box.left - sx && p.x <= box.right + sx && p.y >= box.top - sy && p.y <= box.bottom + sy ? 'move' : 'clear';
}

/**
 * Both anchors after a drag of the box from `from` to `to` (the chart positions under the pointer): each moves by the
 * same whole number of bars and the same price.
 */
export function moveMeasure(times: readonly number[], anchors: readonly Anchor[], from: Anchor, to: Anchor): Anchor[] {
  const bars = Math.round(timeToLogical(times, to.time) - timeToLogical(times, from.time));
  const price = to.price - from.price;
  return anchors.map((a) => ({
    time: bars === 0 ? a.time : logicalToTime(times, Math.round(timeToLogical(times, a.time)) + bars),
    price: a.price + price,
  }));
}

/** The anchors with one point (0 the start, 1 the end) put at `anchor`. */
export function moveMeasurePoint(anchors: readonly Anchor[], index: number, anchor: Anchor): Anchor[] {
  return anchors.map((a, i) => (i === index ? anchor : a));
}
