/**
 * Synthetic offline dataset — a deterministic random walk with volatility
 * clustering. Great for trying charts and backtests with zero network access.
 */
import type { Candle, Interval } from '../../types';
import { DEMO_CATALOG } from '../../../../shared/demoCatalog.ts';
import { MAX_BARS, intervalSeconds, rangeBarCount } from '../../../../shared/market.ts';
import { mulberry32 } from '../random.ts';
import type { DataProvider, HistoryRequest, SymbolSuggestion } from './http';

export function generateDemoCandles(opts: {
  bars?: number;
  timeframe?: Interval;
  seed?: number;
  startPrice?: number;
  /** Unix seconds of the last bar's slot (floored to the timeframe); defaults to now. */
  end?: number;
  /** With `start`, the span [start, end] decides the bar count (no 50-bar floor, `bars` is ignored). */
  start?: number;
}): Candle[] {
  const tf = opts.timeframe ?? '1d';
  const step = intervalSeconds(tf);
  const rand = mulberry32(opts.seed ?? 1337);
  const now = Math.floor(Date.now() / 1000);
  const end = Math.floor((opts.end ?? now) / step) * step;
  const bars =
    opts.start != null
      ? Math.max(0, Math.floor((end - Math.ceil(opts.start / step) * step) / step) + 1)
      : Math.max(50, Math.min(opts.bars ?? 2000, 100000));
  let price = opts.startPrice ?? 100;
  let vol = 0.012;
  const candles: Candle[] = [];

  for (let i = 0; i < bars; i++) {
    const t = end - (bars - 1 - i) * step;
    // Drift cycles slowly over time (trending / ranging regimes) + vol clustering.
    const drift = Math.sin(i / 90) * 0.00025 + Math.sin(i / 330) * 0.0004;
    const shock = (rand() - 0.5) * 2;
    if (rand() < 0.04) vol = Math.max(0.004, Math.min(0.06, vol * (0.8 + rand() * 0.6)));
    const ret = drift + shock * vol;
    const open = price;
    const close = Math.max(0.01, open * (1 + ret));
    const wick = Math.abs(shock) * vol * open * (0.6 + rand() * 1.8);
    const high = Math.max(open, close) + wick * rand();
    const low = Math.min(open, close) - wick * rand();
    const volume = Math.round((800 + rand() * 1200) * (1 + Math.abs(ret) * 90) * (tf === '1d' ? 10 : 1));
    candles.push({
      time: t,
      open: round(open),
      high: round(Math.max(high, open, close)),
      low: round(Math.max(0.01, Math.min(low, open, close))),
      close: round(close),
      volume,
    });
    price = close;
  }
  return candles;
}

function round(v: number): number {
  return Math.round(v * 1e6) / 1e6;
}

/**
 * Each bar cut into bars of `seconds` that open, close, reach and trade what it does, the newest `max` in all. The same
 * bar is always cut the same way. The demo's timeframes are separate random walks, so its lower bars come from here.
 */
export function splitDemoBars(bars: readonly Candle[], interval: Interval, seconds: number, max: number): Candle[] {
  const newest: Candle[][] = [];
  let held = 0;
  for (let i = bars.length - 1; i >= 0 && held < max; i--) {
    const bar = bars[i];
    const parts = Math.max(1, Math.round(intervalSeconds(interval) / seconds));
    const rand = mulberry32(bar.time ^ Math.round(bar.open * 1000));
    const range = bar.high - bar.low;
    const inside = (price: number) => round(Math.max(bar.low, Math.min(bar.high, price)));
    // A walk from the open that is pulled to end on the close.
    let walk = 0;
    const steps = Array.from({ length: parts }, () => (walk += (rand() - 0.5) * range * (2 / Math.sqrt(parts))));
    const edges = [bar.open, ...steps.map((w, k) => (k === parts - 1 ? bar.close : inside(bar.open + ((bar.close - bar.open) * (k + 1)) / parts + w - (walk * (k + 1)) / parts)))];
    const share = Math.floor(bar.volume / parts);
    const cut: Candle[] = Array.from({ length: parts }, (_, k) => {
      const open = edges[k];
      const close = edges[k + 1];
      return {
        time: bar.time + k * seconds,
        open,
        high: inside(Math.max(open, close) + rand() * range * 0.15),
        low: inside(Math.min(open, close) - rand() * range * 0.15),
        close,
        volume: k === parts - 1 ? bar.volume - share * (parts - 1) : share,
      };
    });
    cut[Math.floor(rand() * parts)].high = bar.high;
    cut[Math.floor(rand() * parts)].low = bar.low;
    newest.push(cut.slice(-(max - held)));
    held += newest[newest.length - 1].length;
  }
  return newest.reverse().flat();
}

const DEMO_SYMBOLS: SymbolSuggestion[] = DEMO_CATALOG.popularSymbols;

export const demoProvider: DataProvider = {
  id: DEMO_CATALOG.id,
  name: DEMO_CATALOG.name,
  description: 'Deterministic synthetic candles — no network required. Perfect for testing.',
  offline: true,
  timeframes: ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w', '1M'],
  defaultTimeframe: '1d',
  defaultSymbol: 'DEMO',
  popularSymbols: DEMO_SYMBOLS,
  splitBars: splitDemoBars,

  async listSymbols(): Promise<SymbolSuggestion[]> {
    return DEMO_SYMBOLS;
  },

  async fetchHistory(req: HistoryRequest): Promise<Candle[]> {
    const seedMap: Record<string, number> = { DEMO: 1337, 'DEMO-BEAR': 4242, 'DEMO-CHOP': 2024 };
    const seed = seedMap[req.symbol.toUpperCase()] ?? 1337;
    const now = Math.floor(Date.now() / 1000);
    let span: { start?: number; end?: number } = {};
    if (req.from != null) {
      const to = Math.min(req.to ?? now, now);
      if (req.from > to) throw new Error('from must not be after to (or in the future)');
      const count = rangeBarCount(req.timeframe, req.from, to);
      if (count > MAX_BARS) {
        throw new Error(`That span is about ${count} ${req.timeframe} bars, above the limit of ${MAX_BARS}; pick a shorter span or a larger timeframe`);
      }
      span = { start: req.from, end: to };
    } else if (req.to != null) {
      span = { end: Math.min(req.to, now) };
    }
    const candles = generateDemoCandles({ bars: req.bars, timeframe: req.timeframe, seed, ...span });
    const sym = req.symbol.toUpperCase();
    if (sym === 'DEMO-BEAR') {
      // Mirror the series around its last close to get an exact downtrend
      // (highs and lows swap under mirroring).
      const last = candles[candles.length - 1].close;
      const m = (p: number): number => round(Math.max(0.01, last * 2 - p));
      return candles.map((c) => ({
        time: c.time,
        open: m(c.open),
        high: m(c.low),
        low: m(c.high),
        close: m(c.close),
        volume: c.volume,
      }));
    }
    return candles;
  },
};
