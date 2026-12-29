/**
 * The rules of option flow, one reading for server and client: what a trade says about direction, what a
 * sweep is, the totals of the trade window and the Top contracts rankings.
 * Each rule is written out in docs/DATA-SOURCES.md ("Deribit (options data)").
 */
import type { FlowContract, FlowFigures, OptionInstrument, OptionsFlow, OptionTrade } from './options.ts';

/** A contract is unusual when it traded at least this many times its open interest in the window. */
export const UNUSUAL_RATIO = 1;

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const MINUTE_MS = 60_000;

type Contract = Pick<FlowContract, 'instrument' | 'strike' | 'expiry' | 'type'>;

/** Strike, expiry (08:00 UTC, when Deribit's options expire) and type from a name such as `BTC-29JAN27-90000-C`; null for another shape. */
export function parseInstrumentName(name: string): Omit<Contract, 'instrument'> | null {
  // A decimal strike is written with a `d` for the point.
  const match = /^[A-Z_]+-(\d{1,2})([A-Z]{3})(\d{2})-(\d+(?:d\d+)?)-([CP])$/.exec(name);
  if (!match) return null;
  const [, day, monthName, year, strike, type] = match;
  const month = MONTHS.indexOf(monthName);
  if (month < 0) return null;
  return { strike: Number(strike.replace('d', '.')), expiry: Date.UTC(2000 + Number(year), month, Number(day), 8), type: type === 'C' ? 'call' : 'put' };
}

/** By the taker's side: a bought call or a sold put is bullish, a bought put or a sold call bearish. */
export function isBullish(side: OptionTrade['side'], type: FlowContract['type']): boolean {
  return (side === 'buy') === (type === 'call');
}

/**
 * The sweeps among `trades`: two or more fills of one instrument on the same taker side in the same
 * millisecond, none a combo leg or a block. That is one order filling several resting orders.
 */
export function sweeps(trades: readonly OptionTrade[]): OptionTrade[][] {
  const groups = new Map<string, OptionTrade[]>();
  for (const t of trades) {
    if (t.combo || t.block) continue;
    const key = `${t.instrument} ${t.side} ${t.time}`;
    const group = groups.get(key);
    if (group) group.push(t);
    else groups.set(key, [t]);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}

const nothing = (): FlowFigures => ({ volume: 0, premium: 0, bullish: 0, bearish: 0, sweeps: 0, sweepPremium: 0 });

/** Sizes are decimals (0.1 BTC): without this ten of 0.1 are not 1. */
const exact = (volume: number): number => Math.round(volume * 1e8) / 1e8;

const byName = (a: { instrument: string }, b: { instrument: string }): number => (a.instrument < b.instrument ? -1 : a.instrument > b.instrument ? 1 : 0);

/** The totals of the window's trades. A trade of an instrument whose name cannot be read is left out of them. */
export function buildFlow(trades: readonly OptionTrade[], window: Pick<OptionsFlow, 'from' | 'to' | 'complete'>): OptionsFlow {
  const contracts = new Map<string, FlowContract>();
  const minutes = new Map<number, [number, number, number]>();
  const strikeMinutes = new Map<string, OptionsFlow['strikeMinutes'][number]>();
  for (const t of trades) {
    let contract = contracts.get(t.instrument);
    if (!contract) {
      const parsed = parseInstrumentName(t.instrument);
      if (!parsed) continue;
      contract = { instrument: t.instrument, ...parsed, all: nothing(), singleLeg: nothing() };
      contracts.set(t.instrument, contract);
    }
    const bullish = isBullish(t.side, contract.type);
    for (const figures of t.combo ? [contract.all] : [contract.all, contract.singleLeg]) {
      figures.volume = exact(figures.volume + t.size);
      figures.premium += t.premium;
      figures[bullish ? 'bullish' : 'bearish'] += t.premium;
    }
    const start = Math.floor(t.time / MINUTE_MS) * MINUTE_MS;
    let minute = minutes.get(start);
    if (!minute) minutes.set(start, (minute = [start, 0, 0]));
    const net = bullish ? t.premium : -t.premium;
    minute[1] += net;
    if (!t.combo) minute[2] += net;
    const key = `${start} ${contract.strike}`;
    let traded = strikeMinutes.get(key);
    if (!traded) strikeMinutes.set(key, (traded = [start, contract.strike, 0, 0]));
    const side = contract.type === 'call' ? 2 : 3;
    traded[side] = exact(traded[side] + t.size);
  }
  // A sweep has no combo leg, so it counts the same in both.
  for (const fills of sweeps(trades)) {
    const contract = contracts.get(fills[0].instrument);
    if (!contract) continue;
    const premium = fills.reduce((sum, t) => sum + t.premium, 0);
    for (const figures of [contract.all, contract.singleLeg]) {
      figures.sweeps += 1;
      figures.sweepPremium += premium;
    }
  }
  return {
    from: window.from,
    to: window.to,
    complete: window.complete,
    contracts: [...contracts.values()].sort(byName),
    minutes: [...minutes.values()].sort((a, b) => a[0] - b[0]),
    strikeMinutes: [...strikeMinutes.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]),
  };
}

export type TopView = 'volume' | 'premium' | 'oi' | 'unusual' | 'sweeps';

export interface TopContract extends Contract {
  /** Contracts (volume, oi), USD (premium, sweeps) or window volume over open interest (unusual). */
  value: number;
}

/**
 * The `n` largest contracts of a view, largest first and then by name; one with nothing to show is left out.
 * `oi` ranks every instrument of the snapshot, so `singleLeg` does not apply to it.
 */
export function topContracts(flow: OptionsFlow, instruments: readonly OptionInstrument[], view: TopView, singleLeg: boolean, n = 5): TopContract[] {
  const openInterest = new Map(instruments.map((i) => [i.name, i.openInterest]));
  const ranked = (c: Contract, value: number): TopContract => ({ instrument: c.instrument, strike: c.strike, expiry: c.expiry, type: c.type, value });
  const rows =
    view === 'oi'
      ? instruments.map((i) => ranked({ instrument: i.name, strike: i.strike, expiry: i.expiry, type: i.type }, i.openInterest))
      : flow.contracts.map((c) => {
          const figures = singleLeg ? c.singleLeg : c.all;
          if (view === 'volume') return ranked(c, figures.volume);
          if (view === 'premium') return ranked(c, figures.premium);
          if (view === 'sweeps') return ranked(c, figures.sweepPremium);
          // Under one contract of open interest (or an instrument no longer listed) there is no ratio to speak of.
          const open = openInterest.get(c.instrument) ?? 0;
          const ratio = open >= 1 ? figures.volume / open : 0;
          return ranked(c, ratio >= UNUSUAL_RATIO ? ratio : 0);
        });
  return rows
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value || byName(a, b))
    .slice(0, n);
}
