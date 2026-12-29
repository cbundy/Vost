/** The Greek Exposure study's figures: each strike's dealer exposure for one greek. The formulas are in the user guide. */
import type { GexRow, OptionInstrument, OptionsSnapshot } from '../../../../shared/options.ts';
import { charm, vanna, YEAR_MS } from '../../../../shared/optionsMath.ts';
import { GREEK } from '../../lib/optionsStudies';
import { counted } from './gexCurve';

/** One option's exposure in USD, before the dealer's side; null when the option lacks the greek. */
export function exposure(o: OptionInstrument, greek: number, spot: number, years: number): number | null {
  const size = o.openInterest * o.contractSize;
  switch (greek) {
    case GREEK.delta:
      return o.delta === null ? null : o.delta * size * spot;
    case GREEK.gamma:
      // Per 1% move, multiplied in the order of the server's `gexByStrike` so the two agree to the last bit.
      return o.gamma === null ? null : o.gamma * o.openInterest * o.contractSize * spot * spot * 0.01;
    case GREEK.vanna: {
      // Per 1 vol point.
      const v = vanna(o.forward, o.strike, o.markIv ?? 0, years);
      return v === null ? null : v * size * spot * 0.01;
    }
    default: {
      // Per day passing: `charm` is per year of time to expiry growing.
      const c = charm(o.forward, o.strike, o.markIv ?? 0, years);
      return c === null ? null : (-c / 365) * size * spot;
    }
  }
}

const cache = new WeakMap<OptionsSnapshot, Map<string, GexRow[]>>();

/**
 * The exposure of every strike, ascending, over the options the expiry param counts. Dealers are taken as long calls and
 * short puts. Worked out once per snapshot, expiry and greek: every repaint reads it.
 */
export function greekRows(snapshot: OptionsSnapshot, expiry: number, greek: number): GexRow[] {
  let held = cache.get(snapshot);
  if (!held) cache.set(snapshot, (held = new Map()));
  const key = `${expiry}:${greek}`;
  let rows = held.get(key);
  if (!rows) {
    const byStrike = new Map<number, GexRow>();
    for (const o of counted(snapshot, expiry)) {
      const value = exposure(o, greek, snapshot.spot, (o.expiry - snapshot.asOf) / YEAR_MS);
      if (value === null) continue;
      let row = byStrike.get(o.strike);
      if (!row) byStrike.set(o.strike, (row = { strike: o.strike, call: 0, put: 0, net: 0 }));
      if (o.type === 'call') row.call += value;
      else row.put -= value;
      row.net = row.call + row.put;
    }
    held.set(key, (rows = [...byStrike.values()].sort((a, b) => a.strike - b.strike)));
  }
  return rows;
}
