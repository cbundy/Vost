/**
 * Time Price Opportunity (market profile): each session as rows of price, each row holding the letters of the time
 * blocks that traded there. Built from candles no longer than a block, or from the chart's own longer ones.
 */
import type { MarketInfo } from '../../../shared/market.ts';
import { localDay, UTC_CALENDAR, zonedTime, type Calendar } from '../../../shared/timeframes.ts';
import type { Candle } from '../types';

const DAY = 86400;
const NOON = DAY / 2;
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/** The letter of a block: A-Z then a-z, wrapping. A block before the session's open counts back from the end. */
export function tpoLetter(index: number): string {
  return LETTERS[((index % LETTERS.length) + LETTERS.length) % LETTERS.length];
}

/** How a market's days lie: UTC days for one that trades around the clock, else its exchange-local trading day. */
export function tpoCalendar(info: Pick<MarketInfo, 'timeZone' | 'sessionStart'> | null): Calendar {
  if (!info || info.sessionStart === null) return UTC_CALENDAR;
  const { timeZone, sessionStart } = info;
  // Counted from noon, which no daylight saving change moves against the open.
  const noon = zonedTime(localDay(sessionStart, timeZone), NOON, timeZone);
  return { kind: 'session', timeZone, openSeconds: sessionStart - noon + NOON };
}

export interface TpoBlock {
  /** Blocks since the session's open; the letter. */
  index: number;
  low: number;
  high: number;
}

export interface TpoSession {
  /** The time of the session's first candle. */
  time: number;
  /** Ascending by index; a block with no candle is absent. */
  blocks: TpoBlock[];
}

/** The candles cut into sessions and their time blocks. `candles` ascend and none is longer than a block. */
export function splitSessions(candles: readonly Candle[], blockSeconds: number, calendar: Calendar = UTC_CALENDAR): TpoSession[] {
  const sessions: TpoSession[] = [];
  let open = 0;
  /** The first moment after the current session's day. */
  let dayEnd = -Infinity;
  for (const c of candles) {
    if (!Number.isFinite(c.high) || !Number.isFinite(c.low)) continue;
    if (c.time >= dayEnd) {
      if (calendar.kind === 'utc') {
        const day = Math.floor(c.time / DAY);
        open = day * DAY;
        dayEnd = open + DAY;
      } else {
        const day = localDay(c.time, calendar.timeZone);
        open = zonedTime(day, calendar.openSeconds, calendar.timeZone);
        dayEnd = zonedTime(day + 1, 0, calendar.timeZone);
      }
      sessions.push({ time: c.time, blocks: [] });
    }
    const { blocks } = sessions[sessions.length - 1];
    // A block of a day or more (the chart's own daily or weekly bars) is its session's only one.
    const index = blockSeconds >= DAY ? 0 : Math.floor((c.time - open) / blockSeconds);
    const last = blocks[blocks.length - 1];
    if (last && last.index === index) {
      last.low = Math.min(last.low, c.low);
      last.high = Math.max(last.high, c.high);
    } else blocks.push({ index, low: c.low, high: c.high });
  }
  return sessions;
}

export interface TpoRow {
  /** The row holds prices from `price` up to `price + rowSize`. */
  price: number;
  /** The indices of the blocks that traded there, ascending. */
  blocks: number[];
}

export interface TpoProfile {
  /** Ascending by price and contiguous: a price no block traded is a row with none. */
  rows: TpoRow[];
  /** The point of control's row: the most letters, then the nearest the session's mid price, then the lower. */
  poc: number;
  /** The value area's rows, inclusive. */
  vaLow: number;
  vaHigh: number;
  /** The range of the first two blocks. */
  initialBalance: { low: number; high: number };
  /** The rows only one block traded. */
  singlePrints: number[];
}

/** Takes the float error off a price that lies on a row's edge. */
const EDGE = 1e-9;

/** One session's rows of `rowSize` and what is read off them; null for a session without blocks. */
export function profileSession(session: TpoSession, rowSize: number, valueAreaPct: number): TpoProfile | null {
  const { blocks } = session;
  if (blocks.length === 0 || !(rowSize > 0)) return null;
  const rowOf = (price: number) => Math.floor(price / rowSize + EDGE);
  let low = Infinity;
  let high = -Infinity;
  for (const b of blocks) {
    low = Math.min(low, b.low);
    high = Math.max(high, b.high);
  }
  const bottom = rowOf(low);
  const rows: TpoRow[] = Array.from({ length: rowOf(high) - bottom + 1 }, (_, i) => ({ price: Number(((bottom + i) * rowSize).toPrecision(12)), blocks: [] }));
  for (const b of blocks) {
    for (let i = rowOf(b.low) - bottom; i <= rowOf(b.high) - bottom; i++) rows[i].blocks.push(b.index);
  }

  const mid = (low + high) / 2;
  const fromMid = (i: number) => Math.abs(rows[i].price + rowSize / 2 - mid);
  let poc = 0;
  for (let i = 1; i < rows.length; i++) {
    const more = rows[i].blocks.length - rows[poc].blocks.length;
    // The tolerance keeps two rows equally far from the mid on the lower one.
    if (more > 0 || (more === 0 && fromMid(i) < fromMid(poc) - rowSize * 1e-6)) poc = i;
  }

  const count = (i: number) => rows[i]?.blocks.length ?? 0;
  const total = rows.reduce((sum, r) => sum + r.blocks.length, 0);
  let vaLow = poc;
  let vaHigh = poc;
  let held = count(poc);
  // The classic expansion: of the two rows above and the two below, the pair with more letters joins; the lower on a tie.
  while (held * 100 < total * valueAreaPct && (vaLow > 0 || vaHigh < rows.length - 1)) {
    const above = vaHigh < rows.length - 1 ? count(vaHigh + 1) + count(vaHigh + 2) : -1;
    const below = vaLow > 0 ? count(vaLow - 1) + count(vaLow - 2) : -1;
    if (below >= above) {
      held += below;
      vaLow = Math.max(0, vaLow - 2);
    } else {
      held += above;
      vaHigh = Math.min(rows.length - 1, vaHigh + 2);
    }
  }

  const first = blocks.slice(0, 2);
  return {
    rows,
    poc,
    vaLow,
    vaHigh,
    initialBalance: { low: Math.min(...first.map((b) => b.low)), high: Math.max(...first.map((b) => b.high)) },
    singlePrints: rows.flatMap((r, i) => (r.blocks.length === 1 ? [i] : [])),
  };
}
