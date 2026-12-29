/** What the Options side panel reads out of a chart symbol and an options snapshot: the currency, the figures as text and the study list. */
import type { OptionsCurrency } from '../../../shared/options.ts';
import type { IndicatorKind } from './indicatorCompute';
import { fromPrefixed } from '../../../shared/symbolPrefixes.ts';

/** Quote assets and contract words that may follow the base of a pair. */
const QUOTES = ['FDUSD', 'PYUSD', 'USDT', 'USDC', 'TUSD', 'BUSD', 'USDE', 'DAI', 'USD', 'EUR', 'GBP', 'TRY', 'BRL', 'JPY', 'AUD', 'CAD', 'CHF', 'PLN', 'BTC', 'XBT', 'ETH', 'BNB', 'SOL'];
const CONTRACTS = ['PERP', 'PERPETUAL', 'SWAP'];

/** `UBTC` and `UETH` are Hyperliquid's spot bitcoin and ether. */
const BASES: Record<string, OptionsCurrency> = { BTC: 'BTC', XBT: 'BTC', UBTC: 'BTC', ETH: 'ETH', UETH: 'ETH' };

/** Providers that list stocks, where a bare `BTC` or `ETH` is a fund's ticker and not the coin. */
const STOCK_PROVIDERS = ['yahoo', 'cn-hk'];

/** The base of a native symbol: the part before the separator, or what is left before a quote or contract word. */
function baseOf(providerId: string, symbol: string): string | null {
  const s = symbol.replace(/\.P$/, '');
  const [base, ...rest] = s.split(/[-/_]/);
  if (rest.length > 0) return rest.every((part) => QUOTES.includes(part) || CONTRACTS.includes(part)) ? base : null;
  if (BASES[s]) return STOCK_PROVIDERS.includes(providerId) ? null : s;
  const ending = [...CONTRACTS, ...QUOTES].find((q) => s.endsWith(q) && BASES[s.slice(0, -q.length)]);
  return ending ? s.slice(0, -ending.length) : null;
}

const currencyOf = (providerId: string, symbol: string): OptionsCurrency | null => BASES[baseOf(providerId, symbol) ?? ''] ?? null;

/**
 * The currency whose options describe a chart's symbol, or null when there are none. Takes every provider's spelling
 * (`BTCUSDT`, `BTC-USD`, `XBTUSD`, `ETH-USDT-SWAP`, a bare Hyperliquid coin) and a `PREFIX:TICKER` name, including one
 * inside the name of a saved fetch.
 */
export function optionsCurrency(symbol: string, providerId = ''): OptionsCurrency | null {
  const text = symbol.trim().toUpperCase();
  const prefixed = /(?:^|· )([A-Z]{2,12}:[^\s·]+)/.exec(text)?.[1];
  if (!prefixed) return currencyOf(providerId, text);
  // A China or Hong Kong symbol stays prefixed, and names a stock or an index: no coin is found in it.
  const named = fromPrefixed(prefixed);
  return named && 'providerId' in named ? currencyOf(named.providerId, named.symbol.toUpperCase()) : null;
}

/** What a figure that does not exist reads as. */
export const NO_FIGURE = '-';

const finite = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v);
const grouped = (v: number, digits = 0): string => v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** Signed USD with one decimal and a unit: `+$54.4M`, `-$30.7M`, `+$1.2B`. */
export function compactMoney(v: number | null | undefined): string {
  if (!finite(v)) return NO_FIGURE;
  const abs = Math.abs(v);
  const units = ['', 'K', 'M', 'B', 'T'];
  let i = 0;
  let scaled = abs;
  // 999,950 rounds to 1000.0K, so it reads as 1.0M.
  while (i < units.length - 1 && Number(scaled.toFixed(i === 0 ? 0 : 1)) >= 1000) {
    scaled /= 1000;
    i++;
  }
  const amount = scaled.toFixed(i === 0 ? 0 : 1);
  const sign = Number(amount) === 0 ? '' : v > 0 ? '+' : '-';
  return `${sign}$${amount}${units[i]}`;
}

/** A strike in USD with thousands separators: `52,000`. */
export const formatStrike = (v: number | null | undefined): string => (finite(v) ? v.toLocaleString('en-US') : NO_FIGURE);

/** The expected move in USD: `±908`. */
export const formatMove = (v: number | null | undefined): string => (finite(v) ? `±${grouped(v)}` : NO_FIGURE);

/** A figure already in percent: `±1.8%`. */
export const formatMovePercent = (v: number | null | undefined): string => (finite(v) ? `±${v.toFixed(1)}%` : NO_FIGURE);

export const formatRatio = (v: number | null | undefined): string => (finite(v) ? v.toFixed(2) : NO_FIGURE);

/** A difference of implied volatilities (decimal) in signed vol points: `+4.4`. */
export function formatVolPoints(v: number | null | undefined): string {
  if (!finite(v)) return NO_FIGURE;
  const points = (v * 100).toFixed(1);
  if (Number(points) === 0) return '0.0';
  return v > 0 ? `+${points}` : points;
}

/** An implied volatility (decimal) in percent: `55.0%`. */
export const formatIv = (v: number | null | undefined): string => (finite(v) ? `${(v * 100).toFixed(1)}%` : NO_FIGURE);

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (n: number): string => String(n).padStart(2, '0');

/** `Mon 28 Dec, 08:00 UTC`, whatever zone the machine is in. */
export function formatExpiry(ms: number): string {
  const d = new Date(ms);
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${two(d.getUTCHours())}:${two(d.getUTCMinutes())} UTC`;
}

/** An expiry's date alone: `Dec 28`. */
export function formatExpiryDay(ms: number): string {
  const d = new Date(ms);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

/** An expiry's date, with the year when it is not `now`'s (UTC): `Dec 28`, `Jan 1, 2027`. */
export function formatExpiryDate(ms: number, now: number): string {
  const year = new Date(ms).getUTCFullYear();
  return year === new Date(now).getUTCFullYear() ? formatExpiryDay(ms) : `${formatExpiryDay(ms)}, ${year}`;
}

/** Time left, started hours counted whole: `23h`, and past 48 hours `2d 5h`. */
export function formatTimeLeft(expiry: number, now: number): string {
  const hours = Math.max(0, Math.ceil((expiry - now) / 3_600_000));
  return hours > 48 ? `${Math.floor(hours / 24)}d ${hours % 24}h` : `${hours}h`;
}

export type StudyId =
  | 'gex-profile'
  | 'expected-move'
  | 'gex-curve'
  | 'strike-lanes'
  | 'greek-exposure'
  | 'options-heatmap'
  | 'exposure-history'
  | 'options-dashboard'
  | 'odds-cloud'
  | 'spot-exposures'
  | 'strike-breakdown'
  | 'strike-matrix'
  | 'iv-term-structure'
  | 'risk-reversal-skew'
  | 'implied-volatility'
  | 'dvol'
  | 'iv-smile'
  | 'volatility-surface'
  | 'iv-rank';

export interface OptionsStudy {
  id: StudyId;
  name: string;
  description: string;
}

/** The studies of the Levels tab, in the order it lists them. The thumbnails are drawn by id (`StudyThumb`). */
export const OPTIONS_STUDIES: ReadonlyArray<OptionsStudy> = [
  { id: 'gex-profile', name: 'GEX Profile', description: 'Per-strike gamma exposure profile with Max Pain, the gamma flip and the walls.' },
  { id: 'expected-move', name: 'Expected Move', description: 'How far the options market thinks price can move, as lines on the chart.' },
  { id: 'gex-curve', name: 'GEX Curve', description: 'Net gamma exposure as a curve over a strike or hypothetical spot price.' },
  { id: 'strike-lanes', name: 'Strike Lanes', description: 'Strike lanes on the price chart: traded volume on every strike over time.' },
  { id: 'greek-exposure', name: 'Greek Exposure', description: 'A snapshot of now: where dealers (options market makers) are exposed, by greek.' },
  { id: 'options-heatmap', name: 'Options Heatmap', description: 'Strike-by-time map of options gamma exposure (GEX) filling the chart behind the candles.' },
  { id: 'exposure-history', name: 'Exposure History', description: 'Lines under the chart: total, above-spot and below-spot gamma exposure over time.' },
  { id: 'options-dashboard', name: 'Options Dashboard', description: 'Nine tiles sum up this symbol\'s options now, to judge if the day will be calm or wild.' },
  { id: 'odds-cloud', name: 'Options Odds Cloud', description: 'Where options traders think price will end by an expiry, drawn as a cloud of odds.' },
  { id: 'spot-exposures', name: 'Spot Exposures', description: 'Through the day, bar by bar: a heat map behind the candles of dealer exposure by price.' },
  { id: 'strike-breakdown', name: 'Strike Breakdown', description: 'Open it before an expiry (the day the option ends) to spot the strikes that matter.' },
  { id: 'strike-matrix', name: 'Strike Matrix', description: 'A price-axis board of how hard dealers (options market makers) must hedge each strike.' },
];

/** The studies of the Volatility tab, in the order the video lists them. */
export const VOL_STUDIES: ReadonlyArray<OptionsStudy> = [
  { id: 'iv-term-structure', name: 'IV Term Structure', description: 'ATM implied volatility and the 25Δ risk reversal (call minus put) of every expiry.' },
  { id: 'risk-reversal-skew', name: 'Risk Reversal Skew', description: 'Puts (bets on a fall) against calls (bets on a rise), right now and over time.' },
  { id: 'implied-volatility', name: 'Implied Volatility', description: 'Estimates future volatility of a specific asset based on the prices of its options.' },
  { id: 'dvol', name: 'DVOL', description: 'A measure of implied or historical price volatility for a specific asset: Deribit\'s DVOL index.' },
  { id: 'iv-smile', name: 'IV Smile', description: 'Implied-volatility smile across strikes for the nearest expiry.' },
  { id: 'volatility-surface', name: 'Volatility Surface', description: 'What this symbol\'s options cost at each strike (the option\'s price level) and expiry.' },
  { id: 'iv-rank', name: 'IV Rank', description: 'Are this symbol\'s options cheap or expensive next to the past year?' },
];

/** The studies of the lists that can be put on a chart, each with the indicator it adds. The others are yet to come. */
export const STUDY_KINDS: Partial<Record<StudyId, IndicatorKind>> = { 'gex-profile': 'gex-profile', 'expected-move': 'expected-move', 'gex-curve': 'gex-curve', 'greek-exposure': 'greek-exposure', 'options-heatmap': 'options-heatmap', 'exposure-history': 'exposure-history', 'implied-volatility': 'implied-volatility', 'risk-reversal-skew': 'risk-reversal-skew', 'options-dashboard': 'options-dashboard', 'odds-cloud': 'odds-cloud', 'strike-breakdown': 'strike-breakdown', 'strike-matrix': 'strike-matrix', 'strike-lanes': 'strike-lanes', 'iv-term-structure': 'iv-term-structure', 'iv-smile': 'iv-smile', dvol: 'dvol', 'volatility-surface': 'volatility-surface', 'iv-rank': 'iv-rank' };
