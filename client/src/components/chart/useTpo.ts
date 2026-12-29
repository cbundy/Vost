/** Feeds and draws the Time Price Opportunity chart type of one chart, and says what its legend row shows. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { IChartApi } from 'lightweight-charts';
import { MAX_BARS, intervalSeconds, type Interval, type MarketInfo } from '../../../../shared/market.ts';
import { barSeconds } from '../../lib/backtest/higherTimeframe';
import { defaultMarketFeed, intervalEndMs } from '../../lib/pine/marketFeed';
import { getProvider } from '../../lib/providers';
import { chartTheme, downColor, theme, themeFont, upColor } from '../../lib/theme';
import { sessionRule } from '../../lib/tpo';
import { tpoShown } from '../../lib/tpoSettings';
import { marketOf } from '../../state/chart';
import { useChart } from '../../state/chartContext';
import { useStore } from '../../state/store';
import type { Candle } from '../../types';
import type { MainSeriesApi } from './mainSeries';
import { TpoPrimitive, type TpoDrawing } from './tpoPrimitive';

/** How long after a block ends its bar is asked for: the exchange takes a moment to publish it. */
export const PUBLISH_DELAY_MS = 5000;

/**
 * Where a chart's blocks come from: `chart` its own bars, `split` its bars cut finer by the provider, `fetch` the
 * provider's bars of a block or a part of one, `own` its own longer bars, there being nothing finer.
 */
export type BlockSource = 'chart' | 'split' | 'fetch' | 'own';

/** The provider's longest interval that divides a block, or null when it has none. */
export function blockInterval(blockSeconds: number, provider: { timeframes: readonly string[] }): Interval | null {
  let best: Interval | null = null;
  for (const tf of provider.timeframes as readonly Interval[]) {
    const seconds = intervalSeconds(tf);
    if (blockSeconds % seconds === 0 && (best === null || seconds > intervalSeconds(best))) best = tf;
  }
  return best;
}

export function blockSource(chartSeconds: number, blockSeconds: number, dataset: boolean, provider: { timeframes: readonly string[]; splitBars?: unknown }): BlockSource {
  if (chartSeconds <= blockSeconds && blockSeconds % chartSeconds === 0) return 'chart';
  if (dataset) return 'own';
  if (provider.splitBars) return 'split';
  return blockInterval(blockSeconds, provider) ? 'fetch' : 'own';
}

/** The longest bar that divides both a chart's bar and a block: what a bar is cut into. */
const commonSeconds = (a: number, b: number): number => (b === 0 ? a : commonSeconds(b, a % b));

/** A number of seconds as a bar length: `1h`, `45m`, `1d`. */
function lengthName(seconds: number): string {
  for (const [unit, size] of [['w', 604_800], ['d', 86_400], ['h', 3600], ['m', 60]] as const) {
    if (seconds >= size && seconds % size === 0) return `${seconds / size}${unit}`;
  }
  return `${seconds}s`;
}

export interface Tpoing {
  /** The legend row while the chart type is Time Price Opportunity, else null. */
  legend: { note: string | null } | null;
  /** The automatic row size in ticks at the chart's present scale, or null before a price step is known. */
  autoTicks(): number | null;
}

interface Fetched {
  key: string;
  bars: Candle[];
  failed: boolean;
}

export function useTpo(
  chart: IChartApi | null,
  series: MainSeriesApi | null,
  candles: readonly Candle[],
  info: Pick<MarketInfo, 'timeZone' | 'sessionStart' | 'sessionEnd'> | null,
): Tpoing {
  const providerId = useChart((s) => s.providerId);
  const symbol = useChart((s) => s.symbol);
  const timeframe = useChart((s) => s.timeframe);
  const activeDatasetId = useChart((s) => s.activeDatasetId);
  const active = useChart((s) => s.chartType === 'tpo');
  const settings = useChart((s) => s.tpoSettings);
  /** The chart type is TPO, but not on this interval: plain candles stand in (see mainSeries). */
  const hidden = active && !tpoShown(settings, timeframe);
  /** Whether there are profiles to feed and draw. */
  const drawn = active && !hidden;
  const blockSeconds = settings.blockMinutes * 60;
  const datasets = useStore((s) => s.datasets);
  const buildTimeframes = useStore((s) => s.buildTimeframes);
  const market = marketOf({ providerId, symbol, timeframe, activeDatasetId }, datasets);
  const provider = getProvider(market.providerId);
  // `marketOf` names only intervals that parse.
  const interval = market.interval as Interval | undefined;
  const chartSeconds = interval ? intervalSeconds(interval) : (market.barSeconds ?? barSeconds(candles as Candle[]));
  const from = blockSource(chartSeconds, blockSeconds, market.dataset === true, provider);
  const fetchInterval = from === 'fetch' ? blockInterval(blockSeconds, provider)! : null;
  /** The length of the bars the blocks are made of, where they are not the chart's own. */
  const sourceSeconds = fetchInterval ? intervalSeconds(fetchInterval) : from === 'split' ? commonSeconds(chartSeconds, blockSeconds) : blockSeconds;
  const built = buildTimeframes && !provider.offline;
  const key = `${market.providerId}|${market.symbol}|${built ? 'built' : ''}|${fetchInterval}`;

  const first = candles[0]?.time;
  const last = candles.at(-1)?.time;
  /** The end of the chart's newest bar, in seconds: no block past it is shown, so that a replay shows no later price. */
  const end = last === undefined ? undefined : interval ? intervalEndMs(last * 1000, interval) / 1000 : last + chartSeconds;

  const [fetched, setFetched] = useState<Fetched | null>(null);
  /** Counts the blocks that ended while waiting, each a reason to ask again. */
  const [round, setRound] = useState(0);
  const wanted = drawn && from === 'fetch' && first !== undefined && end !== undefined;

  useEffect(() => {
    if (!wanted) return;
    let stale = false;
    const toMs = Math.min(Date.now(), end * 1000 - 1);
    const fromMs = Math.max(first, Math.floor(toMs / 1000) - (MAX_BARS - 1) * sourceSeconds) * 1000;
    defaultMarketFeed()
      .bars({ providerId: market.providerId, symbol: market.symbol, interval: fetchInterval!, ...(built && { source: 'built' as const }), fromMs, toMs })
      .then(
        (bars) => {
          if (!stale) setFetched({ key, bars, failed: false });
        },
        (err: unknown) => {
          if (stale) return;
          console.warn(`The ${fetchInterval} bars of ${key} could not be loaded:`, err);
          setFetched((held) => ({ key, bars: held?.key === key ? held.bars : [], failed: true }));
        },
      );
    return () => {
      stale = true;
    };
    // `key` names the market and how its bars are asked for.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, key, first, end, round]);

  useEffect(() => {
    if (!drawn || from !== 'fetch') return;
    const block = sourceSeconds * 1000;
    const timer = setTimeout(() => setRound((n) => n + 1), block - ((Date.now() - PUBLISH_DELAY_MS) % block));
    return () => clearTimeout(timer);
  }, [drawn, from, sourceSeconds, round]);

  const held = fetched?.key === key ? fetched : null;
  /** A failed fetch with nothing held falls back to the chart's own bars. */
  const fallback = from === 'own' || (from === 'fetch' && held?.failed === true && held.bars.length === 0);
  const blocks = useMemo((): readonly Candle[] => {
    if (!drawn) return [];
    if (from === 'chart' || fallback) return candles;
    if (from === 'split') return provider.splitBars!(candles, interval!, sourceSeconds, MAX_BARS);
    if (first === undefined || end === undefined) return [];
    return (held?.bars ?? []).filter((c) => c.time >= first && c.time + sourceSeconds <= end);
  }, [drawn, from, fallback, candles, provider, interval, held, first, end, sourceSeconds]);
  /** The time one letter stands for: the chart's own bar where nothing finer is had. */
  const letterSeconds = fallback ? chartSeconds : blockSeconds;
  const rule = useMemo(() => sessionRule(settings, info, letterSeconds), [settings, info, letterSeconds]);

  const drawing = useRef<Omit<TpoDrawing, 'colors' | 'font'>>(null!);
  drawing.current = { blocks, blockSeconds: letterSeconds, rule, candles, barSeconds: chartSeconds, settings };
  const primRef = useRef<TpoPrimitive | null>(null);

  useEffect(() => {
    if (!chart || !series || !drawn) return;
    const prim = new TpoPrimitive(() => ({
      ...drawing.current,
      colors: { text: theme.text, muted: chartTheme.text, background: chartTheme.background, up: upColor(), down: downColor() },
      font: themeFont().ui,
    }));
    series.attachPrimitive(prim);
    primRef.current = prim;
    return () => {
      primRef.current = null;
      try {
        series.detachPrimitive(prim);
      } catch {
        /* the chart is already removed */
      }
    };
  }, [chart, series, drawn]);

  useEffect(() => {
    if (!series || !hidden) return;
    series.applyOptions({ tpoHidden: true });
    return () => {
      try {
        series.applyOptions({ tpoHidden: false });
      } catch {
        /* the chart is already removed */
      }
    };
  }, [series, hidden]);

  useEffect(() => {
    primRef.current?.update();
  }, [blocks, rule, settings]);

  let note: string | null = null;
  if (hidden) note = 'Hidden on this interval';
  else if (from === 'fetch' && held?.failed) note = `${fetchInterval} bars could not be loaded${fallback ? `: blocks are ${lengthName(chartSeconds)} bars` : ''}`;
  else if (from === 'fetch' && !held) note = `Loading ${lengthName(blockSeconds)} blocks`;
  else if (from === 'own') note = `Blocks are ${lengthName(chartSeconds)} bars, the finest here`;
  const legend = useMemo(() => (active ? { note } : null), [active, note]);
  const autoTicks = useCallback(() => primRef.current?.autoTicks() ?? null, []);
  return { legend, autoTicks };
}
