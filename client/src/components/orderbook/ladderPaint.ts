/** Paints the DOM ladder. Pure drawing: everything it shows is passed in. */
import {
  cleanNumber,
  formatRowPrice,
  imbalance,
  type LadderRow,
  type LadderView,
} from '../../lib/domLadder';
import { DOM_COLUMNS, type DomColumnId, type DomSettings } from '../../lib/domSettings';
import { rgba } from '../../lib/theme';
import { ladderOrder, orderLabel, paintMarkers, type LaidMarker } from './ladderOrders';
import { ROW_HEIGHT, rowTop } from './ladderRows';

export { ROW_HEIGHT, rowAt, rowTop } from './ladderRows';

/** Kept free at the right of the COB column for the faint price labels. */
const LABEL_GUTTER = 52;
const SLIVER = 3;

export interface LadderPaint {
  view: LadderView;
  step: number;
  /** The row drawn in the middle. */
  center: number;
  hover: number | null;
  /** One-click is armed and the pointer is on the hovered row: tint its halves; `x` is the pointer's, null over a marker. */
  armed: { x: number } | null;
  markers: readonly LaidMarker[];
  width: number;
  height: number;
  settings: DomSettings;
  /** Bid and buy, then ask and sell. */
  up: string;
  down: string;
  ink: string;
  muted: string;
  ground: string;
  grid: string;
  font: string;
}

export function shownColumns(settings: DomSettings): typeof DOM_COLUMNS {
  return DOM_COLUMNS.filter((c) => c.id === 'cob' || settings[c.id]);
}

export function paintLadder(ctx: CanvasRenderingContext2D, p: LadderPaint): void {
  const { view, center, width, height, settings, up, down } = p;
  ctx.clearRect(0, 0, width, height);
  const half = Math.ceil(height / ROW_HEIGHT / 2) + 1;
  const visible: Array<{ row: number; y: number; data: LadderRow }> = [];
  for (let row = center + half; row >= center - half; row--) {
    const data = view.rows.get(row);
    if (data) visible.push({ row, y: rowTop(row, center, height), data });
  }
  const largest = (of: (r: LadderRow) => number): number => visible.reduce((m, v) => Math.max(m, of(v.data)), 0);

  const columns = shownColumns(settings);
  const total = columns.reduce((sum, c) => sum + c.weight, 0);
  const x = new Map<DomColumnId, { left: number; width: number }>();
  let left = 0;
  for (const c of columns) {
    const w = (width * c.weight) / total;
    x.set(c.id, { left, width: w });
    left += w;
  }

  if (p.hover !== null) {
    const y = rowTop(p.hover, center, height);
    if (p.armed) {
      for (const [from, color, at] of [
        [0, up, p.armed.x < width / 2],
        [width / 2, down, p.armed.x >= width / 2],
      ] as const) {
        ctx.fillStyle = rgba(color, at ? 0.36 : 0.18);
        ctx.fillRect(from, y, width / 2, ROW_HEIGHT);
      }
    } else {
      ctx.fillStyle = rgba(p.ink, 0.07);
      ctx.fillRect(0, y, width, ROW_HEIGHT);
    }
  }
  ctx.fillStyle = p.grid;
  for (const c of columns.slice(1)) ctx.fillRect(Math.round(x.get(c.id)!.left), 0, 1, height);

  const bar = (at: number, y: number, w: number, color: string, alpha: number): void => {
    if (w <= 0) return;
    ctx.fillStyle = rgba(color, alpha);
    ctx.fillRect(at, y + 1, Math.max(1, w), ROW_HEIGHT - 1);
  };

  // COB: resting size, the walls solid and the rest lighter.
  const cob = x.get('cob')!;
  const cobWidth = Math.max(0, cob.width - LABEL_GUTTER);
  const maxRest = largest((r) => Math.max(r.bid, r.ask));
  for (const { y, data } of visible) {
    const size = Math.max(data.bid, data.ask);
    if (size > 0) bar(cob.left, y, (size / maxRest) * cobWidth, data.bid > 0 ? up : down, size >= maxRest * 0.6 ? 0.92 : 0.5);
  }

  if (settings.depthCurves) {
    const sides = [
      { best: view.bestBid, dir: -1, color: up, of: (r: LadderRow) => r.bid },
      { best: view.bestAsk, dir: 1, color: down, of: (r: LadderRow) => r.ask },
    ];
    // Both curves share one scale: the deepest total either reaches on screen.
    const curves = sides.map(({ best, dir, color, of }) => {
      const points: Array<{ sum: number; y: number }> = [];
      if (best !== null) {
        const end = center + dir * half;
        // Start at the touch, or at the screen's edge when the touch is off screen on the near side.
        let sum = 0;
        for (let row = best; dir > 0 ? row <= end : row >= end; row += dir) {
          sum += of(view.rows.get(row) ?? ({ bid: 0, ask: 0 } as LadderRow));
          if (Math.abs(row - center) <= half) points.push({ sum, y: rowTop(row, center, height) + ROW_HEIGHT / 2 });
        }
      }
      return { color, points };
    });
    const deepest = Math.max(0, ...curves.map((c) => c.points[c.points.length - 1]?.sum ?? 0));
    if (deepest > 0) {
      for (const { color, points } of curves) {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        points.forEach(({ sum, y }, i) => (i === 0 ? ctx.moveTo : ctx.lineTo).call(ctx, cob.left + (sum / deepest) * cobWidth, y));
        ctx.stroke();
      }
    }
  }

  if (settings.edgeSlivers) {
    for (const [best, color, of] of [
      [view.bestBid, up, (r: LadderRow) => r.bid],
      [view.bestAsk, down, (r: LadderRow) => r.ask],
    ] as const) {
      const data = best === null ? undefined : view.rows.get(best);
      if (best === null || !data || maxRest === 0) continue;
      const tall = Math.max(3, Math.min(1, of(data) / maxRest) * (ROW_HEIGHT - 1));
      ctx.fillStyle = color;
      ctx.fillRect(cob.left + cob.width - SLIVER - 1, rowTop(best, center, height) + ROW_HEIGHT - tall, SLIVER, tall);
    }
  }

  const svp = x.get('svp');
  if (svp) {
    const inner = svp.width - 8;
    const max = largest((r) => r.buy + r.sell);
    /** Buy then sell, end to end. */
    const stacked = (y: number, buy: number, sell: number, alpha: number): void => {
      const buyWidth = (buy / max) * inner;
      bar(svp.left + 4, y, buyWidth, up, alpha);
      bar(svp.left + 4 + buyWidth, y, (sell / max) * inner, down, alpha);
    };
    for (const { y, data } of visible) {
      if (data.buy + data.sell <= 0) continue;
      if (settings.ghost) {
        stacked(y, data.buy, data.sell, 0.28);
        stacked(y, data.recentBuy, data.recentSell, 0.8);
      } else stacked(y, data.buy, data.sell, 0.8);
    }
    // The point of control: a tick at the end of the longest bar.
    const poc = visible.find((v) => max > 0 && v.data.buy + v.data.sell === max);
    if (poc) {
      ctx.fillStyle = p.ink;
      ctx.fillRect(svp.left + 4 + inner - 2, poc.y + 1, 2, ROW_HEIGHT - 1);
    }
  }

  /** DELTA and P/S: a bar as long as the size of the figure, in the colour of its sign. */
  const signed = (id: DomColumnId, of: (r: LadderRow) => number): void => {
    const col = x.get(id);
    if (!col) return;
    const max = largest((r) => Math.abs(of(r)));
    for (const { y, data } of visible) {
      const value = cleanNumber(of(data));
      if (Math.abs(value) > 1e-9) bar(col.left + 4, y, (Math.abs(value) / max) * (col.width - 8), value > 0 ? up : down, Math.abs(value) >= max * 0.6 ? 0.92 : 0.5);
    }
  };
  signed('delta', (r) => r.buy - r.sell);
  signed('ps', (r) => r.ps);

  const prints = x.get('prints');
  if (prints) {
    const max = largest((r) => r.printSize);
    for (const { y, data } of visible) {
      if (data.printSize <= 0) continue;
      const w = (data.printSize / max) * (prints.width - 8);
      bar(prints.left + 4, y, w, p.ink, data.printSize >= max * 0.6 ? 0.65 : 0.28);
      if (settings.bigBoxes && data.printMax >= view.threshold) {
        ctx.strokeStyle = p.ink;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(prints.left + 3.25, y + 1.25, Math.max(4, w + 1.5), ROW_HEIGHT - 1.5);
      }
    }
  }

  if (settings.imbalance) {
    // Marked beside the volume that shows it, or beside the book when SVP is off: sells at its left, buys at its right.
    const col = svp ?? cob;
    for (const { y, data } of visible) {
      const side = imbalance(data.buy, data.sell);
      if (!side) continue;
      ctx.fillStyle = side === 'buy' ? up : down;
      const at = side === 'buy' ? col.left + col.width - 5 : col.left + 1;
      ctx.beginPath();
      ctx.arc(at + 2, y + ROW_HEIGHT / 2, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  ctx.font = `10px ${p.font}`;
  ctx.fillStyle = rgba(p.muted, 0.75);
  for (let row = center + half; row >= center - half; row--) {
    if (row % 5 !== 0 || row === view.last || row === p.hover) continue;
    ctx.fillText(formatRowPrice(row, p.step), cob.left + cob.width - 8, rowTop(row, center, height) + ROW_HEIGHT / 2 + 0.5);
  }

  // What a click on each half sends, either side of the middle, moved left where the row's markers need the room.
  if (p.armed && p.hover !== null) {
    const y = rowTop(p.hover, center, height);
    ctx.font = `600 10px ${p.font}`;
    ctx.textAlign = 'left';
    let edge = Math.min(width, ...p.markers.filter((m) => m.marker.row === p.hover).map((m) => m.x));
    // Right to left: the sell label starts at the middle, the buy label ends there.
    for (const [x, color, start] of [
      [(width * 3) / 4, down, width / 2 + 2],
      [width / 4, up, -1],
    ] as const) {
      const text = orderLabel(ladderOrder(x, width, p.hover, p.step, view.lastPrice));
      const w = ctx.measureText(text).width + 8;
      const left = start < 0 ? Math.min(width / 2 - 2, edge - 2) - w : Math.min(start, edge - 2 - w);
      ctx.fillStyle = p.ground;
      ctx.fillRect(left, y + 1, w, ROW_HEIGHT - 1);
      ctx.fillStyle = color;
      ctx.fillRect(left, y + ROW_HEIGHT - 2, w, 2);
      ctx.fillStyle = p.ink;
      ctx.fillText(text, left + 4, y + ROW_HEIGHT / 2);
      edge = left;
    }
  }

  paintMarkers(ctx, p.markers, p);

  const tag = (row: number): void => {
    const y = rowTop(row, center, height);
    const text = formatRowPrice(row, p.step);
    ctx.font = `600 11px ${p.font}`;
    ctx.textAlign = 'left';
    const w = ctx.measureText(text).width + 10;
    ctx.fillStyle = p.ground;
    ctx.fillRect(4, y + 1, w, ROW_HEIGHT - 1);
    ctx.fillStyle = p.ink;
    ctx.fillText(text, 9, y + ROW_HEIGHT / 2 + 0.5);
  };
  if (view.last !== null) {
    ctx.strokeStyle = p.ink;
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, rowTop(view.last, center, height) + 0.5, width - 1, ROW_HEIGHT);
    tag(view.last);
  }
  if (p.hover !== null && p.hover !== view.last) tag(p.hover);
}
