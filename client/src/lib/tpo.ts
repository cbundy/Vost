/**
 * Time Price Opportunity (market profile): each session as rows of price, each row holding the letters of the time
 * blocks that traded there. Built from candles no longer than a block, or from the chart's own longer ones.
 */
import type { MarketInfo } from '../../../shared/market.ts';
import { localDay, UTC_CALENDAR, zonedTime, type Calendar } from '../../../shared/timeframes.ts';
import type { Candle } from '../types';
import { valueAreaRows } from './geometry/valueArea';
import { barVolume } from './geometry/volume';
import type { TpoSettings } from './tpoSettings';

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

/** Where a moment lies among the sessions. */
export interface SessionSpan {
  /** The open its session's blocks are counted from, naming the session; null for a moment outside every session. */
  open: number | null;
  /** The first moment after it that may answer otherwise. */
  until: number;
}

export type SessionRule = (time: number) => SessionSpan;

/** One day of `calendar` a session. */
function calendarRule(calendar: Calendar): SessionRule {
  return (time) => {
    if (calendar.kind === 'utc') {
      const open = Math.floor(time / DAY) * DAY;
      return { open, until: open + DAY };
    }
    const day = localDay(time, calendar.timeZone);
    return { open: zonedTime(day, calendar.openSeconds, calendar.timeZone), until: zonedTime(day + 1, 0, calendar.timeZone) };
  };
}

/** The first civil date (days since 1970-01-01) of the week (from Monday) or month holding `day`. */
function periodStart(day: number, session: 'weekly' | 'monthly'): number {
  // 1970-01-01 was a Thursday.
  if (session === 'weekly') return day - ((((day + 3) % 7) + 7) % 7);
  const date = new Date(day * DAY * 1000);
  return day - (date.getUTCDate() - 1);
}

/** The zone's wall clock at unix time `t`, in seconds after midnight. */
function timeOfDay(t: number, timeZone: string): number {
  const noon = zonedTime(localDay(t, timeZone), NOON, timeZone);
  return t - noon + NOON;
}

type SessionMarket = Pick<MarketInfo, 'timeZone' | 'sessionStart' | 'sessionEnd'>;

/**
 * The session rule of the settings on a market. `blockSeconds` is the length of the candles' blocks: bars of a day or
 * longer cannot be cut by the time of day, so no window applies to them.
 */
export function sessionRule(
  settings: Readonly<TpoSettings>,
  info: SessionMarket | null,
  blockSeconds: number,
  browserZone: string = Intl.DateTimeFormat().resolvedOptions().timeZone,
): SessionRule {
  const { session, tradingHour } = settings;
  const windowed = settings.customSessions && blockSeconds < DAY;
  if (session === 'daily' && !windowed) return calendarRule(tpoCalendar(info));

  const exchange = info && info.sessionStart !== null ? info : null;
  let zone = exchange ? exchange.timeZone : 'UTC';
  /** The window in seconds after the zone's midnight. */
  let from = 0;
  let to = 0;
  if (windowed && tradingHour === 'custom') {
    zone = settings.timeZone === 'browser' ? browserZone : settings.timeZone === 'exchange' ? (info?.timeZone ?? 'UTC') : 'UTC';
    from = settings.startMinutes * 60;
    to = settings.endMinutes * 60;
  } else if (windowed && exchange && exchange.sessionEnd !== null) {
    from = timeOfDay(exchange.sessionStart!, zone);
    to = timeOfDay(exchange.sessionEnd, zone);
  }

  if (!windowed) {
    return (time) => {
      const day = localDay(time, zone);
      return { open: zonedTime(periodStart(day, session as 'weekly' | 'monthly'), 0, zone), until: zonedTime(day + 1, 0, zone) };
    };
  }

  const startOf = (day: number) => zonedTime(day, from, zone);
  return (time) => {
    // The newest window to have opened: each belongs to the date it opens on.
    let day = localDay(time, zone);
    if (time < startOf(day)) day -= 1;
    const start = startOf(day);
    const end = zonedTime(to <= from ? day + 1 : day, to, zone);
    const inside = time < end;
    const until = inside ? end : startOf(day + 1);
    if (session !== 'daily') return { open: inside ? zonedTime(periodStart(day, session), 0, zone) : null, until };
    return { open: inside ? start : settings.dayEvening ? end : null, until };
  };
}

export interface TpoBlock {
  /** Blocks since the session's open; the letter. */
  index: number;
  low: number;
  high: number;
  /** The first and last price traded in it. */
  open: number;
  close: number;
  /** The range and volume of each candle in it. */
  fills: TpoFill[];
}

export interface TpoFill {
  low: number;
  high: number;
  volume: number;
}

export interface TpoSession {
  /** The time of the session's first candle. */
  time: number;
  /** What the blocks are counted from. */
  open: number;
  /** When its last block ends. */
  end: number;
  /** Ascending by index within a session; a block with no candle is absent. A composite holds each session's in turn. */
  blocks: TpoBlock[];
  /** The first and last price of the profile. */
  openPrice: number;
  closePrice: number;
}

/** The candles cut into sessions and their time blocks. `candles` ascend and none is longer than a block. */
export function splitSessions(candles: readonly Candle[], blockSeconds: number, rule: Calendar | SessionRule = UTC_CALENDAR): TpoSession[] {
  const spanAt = typeof rule === 'function' ? rule : calendarRule(rule);
  const sessions: TpoSession[] = [];
  let span: SessionSpan = { open: null, until: -Infinity };
  for (const c of candles) {
    if (!Number.isFinite(c.high) || !Number.isFinite(c.low)) continue;
    if (c.time >= span.until) span = spanAt(c.time);
    const { open } = span;
    if (open === null) continue;
    let session = sessions[sessions.length - 1];
    if (session?.open !== open) sessions.push((session = { time: c.time, open, end: open, blocks: [], openPrice: c.open, closePrice: c.close }));
    session.closePrice = c.close;
    const { blocks } = session;
    // A bar of a day or more may be stamped before the open, or an hour short of it across a daylight saving change.
    const index = blockSeconds >= DAY ? Math.max(0, Math.floor((c.time - open + DAY / 12) / blockSeconds)) : Math.floor((c.time - open) / blockSeconds);
    const last = blocks[blocks.length - 1];
    if (last && last.index === index) {
      last.low = Math.min(last.low, c.low);
      last.high = Math.max(last.high, c.high);
      last.close = c.close;
      last.fills.push({ low: c.low, high: c.high, volume: barVolume(c) });
    } else blocks.push({ index, low: c.low, high: c.high, open: c.open, close: c.close, fills: [{ low: c.low, high: c.high, volume: barVolume(c) }] });
    session.end = open + (index + 1) * blockSeconds;
  }
  return sessions;
}

/** Cuts each session into profiles of `length` blocks, counted from its open; 0 leaves them whole. */
export function cutProfiles(sessions: TpoSession[], length: number, blockSeconds: number): TpoSession[] {
  if (!(length > 0)) return sessions;
  return sessions.flatMap((session) => {
    const out: TpoSession[] = [];
    let part = NaN;
    for (const block of session.blocks) {
      const n = Math.floor(block.index / length);
      if (n !== part) {
        part = n;
        out.push({ time: Math.max(session.time, session.open + n * length * blockSeconds), open: session.open, end: session.open, blocks: [], openPrice: block.open, closePrice: block.close });
      }
      out[out.length - 1].blocks.push(block);
      out[out.length - 1].closePrice = block.close;
      out[out.length - 1].end = session.open + (block.index + 1) * blockSeconds;
    }
    return out;
  });
}

/** Merges each `count` consecutive profiles into one, counted back from the newest, whose group is so always full. */
export function compositeSessions(profiles: TpoSession[], count: number): TpoSession[] {
  if (!(count > 1)) return profiles;
  const out: TpoSession[] = [];
  for (let end = profiles.length; end > 0; end -= count) {
    const group = profiles.slice(Math.max(0, end - count), end);
    out.push({ time: group[0].time, open: group[0].open, end: group[group.length - 1].end, blocks: group.flatMap((p) => p.blocks), openPrice: group[0].openPrice, closePrice: group[group.length - 1].closePrice });
  }
  return out.reverse();
}

export interface TpoRow {
  /** The row holds prices from `price` up to `price + rowSize`. */
  price: number;
  /** The indices of the blocks that traded there, in the order of the profile's blocks. */
  blocks: number[];
}

export interface TpoProfile {
  /** Ascending by price and contiguous: a price no block traded is a row with none. */
  rows: TpoRow[];
  /** Each row's volume: that of the session's candles, spread over the rows each covers in proportion to overlap. */
  volumes: number[];
  /** The profile's price range. */
  low: number;
  high: number;
  /** The point of control's row: the most letters (or volume), then the nearest the session's mid price, then the lower. */
  poc: number;
  /** The value area's rows, inclusive. */
  vaLow: number;
  vaHigh: number;
  /** The range of the first two blocks. */
  initialBalance: { low: number; high: number };
  /** The rows only one block traded. */
  singlePrints: number[];
  /** The rows, inclusive, of the first block and of the last. */
  firstRows: [number, number];
  lastRows: [number, number];
  /** The rows holding the profile's opening and closing price. */
  openRow: number;
  closeRow: number;
}

/** Takes the float error off a price that lies on a row's edge. */
const EDGE = 1e-9;

/** How the value area is found. */
export interface ValueArea {
  /** The share it holds, in percent. */
  pct: number;
  method: TpoSettings['valueAreaMethod'];
  /** By the rows' volume instead of their letters. */
  fromVolume: boolean;
}

/** One session's rows of `rowSize` and what is read off them; null for a session without blocks. */
export function profileSession(session: TpoSession, rowSize: number, { pct, method, fromVolume }: ValueArea): TpoProfile | null {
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

  const volumes = rows.map(() => 0);
  for (const b of blocks) {
    for (const fill of b.fills) {
      const from = rowOf(fill.low) - bottom;
      // A high on a row's edge covers nothing of the row above.
      const to = Math.max(from, Math.ceil(fill.high / rowSize - EDGE) - 1 - bottom);
      let given = 0;
      for (let i = from; i <= to; i++) {
        const floor = (bottom + i) * rowSize;
        // The last row takes what is left, so that the rows add up to the candle's volume.
        const share = i === to ? fill.volume - given : (fill.volume * Math.max(0, Math.min(fill.high, floor + rowSize) - Math.max(fill.low, floor))) / (fill.high - fill.low);
        given += share;
        volumes[i] += share;
      }
    }
  }

  // A session without volume has only its letters to go by.
  const weights = fromVolume && volumes.some((v) => v > 0) ? volumes : rows.map((r) => r.blocks.length);
  const total = weights.reduce((sum, v) => sum + v, 0);
  /** Volumes summed in parts differ by float error where they are equal. */
  const slack = total * 1e-12;

  const mid = (low + high) / 2;
  const fromMid = (i: number) => Math.abs(rows[i].price + rowSize / 2 - mid);
  let poc = 0;
  for (let i = 1; i < rows.length; i++) {
    const more = weights[i] - weights[poc];
    // The tolerance keeps two rows equally far from the mid on the lower one.
    if (more > slack || (more >= -slack && fromMid(i) < fromMid(poc) - rowSize * 1e-6)) poc = i;
  }

  let vaLow = poc;
  let vaHigh = poc;
  if (method === 'one') ({ low: vaLow, high: vaHigh } = valueAreaRows(weights, poc, pct));
  else {
    const weight = (i: number) => weights[i] ?? 0;
    let held = weight(poc);
    // The classic expansion: of the two rows above and the two below, the pair holding more joins; the lower on a tie.
    while (held < (total * pct) / 100 - slack && (vaLow > 0 || vaHigh < rows.length - 1)) {
      const above = vaHigh < rows.length - 1 ? weight(vaHigh + 1) + weight(vaHigh + 2) : -Infinity;
      const below = vaLow > 0 ? weight(vaLow - 1) + weight(vaLow - 2) : -Infinity;
      if (below >= above - slack) {
        held += below;
        vaLow = Math.max(0, vaLow - 2);
      } else {
        held += above;
        vaHigh = Math.min(rows.length - 1, vaHigh + 2);
      }
    }
  }

  const first = blocks.slice(0, 2);
  const rowsOf = (b: TpoBlock): [number, number] => [rowOf(b.low) - bottom, rowOf(b.high) - bottom];
  return {
    rows,
    volumes,
    low,
    high,
    poc,
    vaLow,
    vaHigh,
    initialBalance: { low: Math.min(...first.map((b) => b.low)), high: Math.max(...first.map((b) => b.high)) },
    singlePrints: rows.flatMap((r, i) => (r.blocks.length === 1 ? [i] : [])),
    firstRows: rowsOf(blocks[0]),
    lastRows: rowsOf(blocks[blocks.length - 1]),
    openRow: rowOf(session.openPrice) - bottom,
    closeRow: rowOf(session.closePrice) - bottom,
  };
}
