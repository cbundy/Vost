/**
 * Indicator metadata shown in the sidebar, and defaults for new indicators.
 */
import type { Series } from '../types';
import { bollinger, ema, macd, rsi, sma, type MacdResult } from './indicators';
import { anchoredVwapSeries, VWAP_ANCHOR, VWAP_ANCHOR_CHOICES, VWAP_DISPLAY, VWAP_SOURCE, VWAP_SOURCE_CHOICES, vwapRising } from './vwap';
import type { PineFillData } from '../components/pineFillPrimitive';
import type { Candle } from '../types';
import type { PineCalculation, PineInputValue } from './pine/types';
import type { Interval } from '../../../shared/market.ts';
import type { IndicatorStyle, PlotType } from './plotStyle';
import { dvolSeries } from '../components/options/dvol';
import { exposureSeries } from '../components/options/exposureHistory';
import { volHistorySeries } from '../components/options/volHistory';
import { netFlowSeries } from '../components/options/netFlow';
import { NO_OPTIONS_INPUTS, type OptionsInputs } from '../components/options/optionsInputs';
import { EXPIRY_ALL, EXPIRY_NEAREST, DASHBOARD_POSITION, FLOW_SIDE, GREEK } from './optionsStudies';
import { volumeDownColor, volumeUpColor } from './theme';

export type IndicatorKind = 'sma' | 'ema' | 'bb' | 'vwap' | 'volume' | 'rsi' | 'macd' | 'gex-profile' | 'expected-move' | 'gex-curve' | 'greek-exposure' | 'options-heatmap' | 'exposure-history' | 'implied-volatility' | 'risk-reversal-skew' | 'flow-by-strike' | 'net-flow' | 'options-dashboard' | 'odds-cloud' | 'strike-breakdown' | 'strike-matrix' | 'strike-lanes' | 'iv-term-structure' | 'iv-smile' | 'dvol' | 'volatility-surface' | 'iv-rank' | 'spot-exposures' | 'order-book-heatmap' | 'pine';

export interface IndicatorParamSpec {
  key: string;
  label: string;
  /** A bool is stored as 0 or 1, a color as an integer from 0x000000 to 0xFFFFFF. */
  type: 'int' | 'float' | 'bool' | 'color';
  default: number;
  min?: number;
  max?: number;
  step?: number;
  /** The only values the param takes; the settings show them as a list. */
  choices?: Array<{ value: number; label: string; description?: string }>;
  /** The settings heading it is listed under; absent = "Inputs". */
  section?: string;
  /** Whether the row applies, given every param's value; absent = always. */
  showWhen?: (params: Record<string, number>) => boolean;
  /** Whether a row that applies is also listed in the legend; absent = yes. */
  legendWhen?: (params: Record<string, number>) => boolean;
  /** The value of a saved spec that lacks the key, when it is not the default of a new one. */
  absent?: number;
}

export interface IndicatorMeta {
  kind: IndicatorKind;
  name: string;
  pane: 'main' | 'sub';
  params: IndicatorParamSpec[];
  defaultColor: string;
  description: string;
}

export const PALETTE = ['#f59e0b', '#8b5cf6', '#06b6d4', '#ec4899', '#84cc16', '#f97316', '#14b8a6', '#eab308'];

function expiryParam(value: number): IndicatorParamSpec {
  return {
    key: 'expiry',
    label: 'Expiry',
    type: 'int',
    default: value,
    choices: [
      { value: EXPIRY_NEAREST, label: 'Nearest expiry' },
      { value: EXPIRY_ALL, label: 'All expiries' },
    ],
  };
}

/** One expiry by its place among those ahead, the nearest first. */
function nthExpiryParam(): IndicatorParamSpec {
  return {
    key: 'expiry',
    label: 'Expiry',
    type: 'int',
    default: EXPIRY_NEAREST,
    choices: ['Nearest', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'].map((nth, value) => ({ value, label: `${nth} expiry` })),
  };
}

/** The corner of the chart a boxed study stands in. */
function positionParam(value: number): IndicatorParamSpec {
  return {
    key: 'position',
    label: 'Position',
    type: 'int',
    default: value,
    choices: [
      { value: DASHBOARD_POSITION.topLeft, label: 'Top left' },
      { value: DASHBOARD_POSITION.topRight, label: 'Top right' },
      { value: DASHBOARD_POSITION.bottomLeft, label: 'Bottom left' },
      { value: DASHBOARD_POSITION.bottomRight, label: 'Bottom right' },
    ],
    // Where the box stands is not part of what it says.
    legendWhen: () => false,
  };
}

/** One of the Odds Cloud's three chances, in percent. */
function bandParam(key: string, label: string, value: number): IndicatorParamSpec {
  return { key, label, type: 'int', default: value, min: 1, max: 99, step: 1 };
}

function vwapParams(): IndicatorParamSpec[] {
  const extreme = [VWAP_ANCHOR.highestHigh, VWAP_ANCHOR.lowestLow, VWAP_ANCHOR.highestVolume] as number[];
  const momentumFill = (v: Record<string, number>) => v.display === VWAP_DISPLAY.momentumFill;
  const directional = (v: Record<string, number>) => momentumFill(v) || v.byDirection === 1;
  const bool = (key: string, label: string, section: string): IndicatorParamSpec => ({ key, label, section, type: 'bool', default: 0, min: 0, max: 1 });
  const color = (key: string, label: string, value: number): IndicatorParamSpec => ({ key, label, section: 'Colors', type: 'color', default: value, min: 0, max: 0xffffff, showWhen: directional });
  const band = (k: number, value: number): IndicatorParamSpec => ({
    key: `band${k}`,
    label: `Band ${k}`,
    section: 'Bands',
    type: 'float',
    default: value,
    min: 0,
    max: 6,
    step: 0.1,
    showWhen: (v) => v.bands === 1,
  });
  return [
    { key: 'anchor', label: 'Anchor period', section: 'Calculation', type: 'int', default: VWAP_ANCHOR.session, absent: VWAP_ANCHOR.auto, choices: VWAP_ANCHOR_CHOICES },
    {
      key: 'source',
      label: 'Source',
      section: 'Calculation',
      type: 'int',
      default: VWAP_SOURCE.typical,
      choices: VWAP_SOURCE_CHOICES,
      // A VWAP from before it had settings reads "VWAP Auto 20".
      legendWhen: (v) => v.anchor !== VWAP_ANCHOR.auto || v.source !== VWAP_SOURCE.typical,
    },
    { key: 'rolling', label: 'Bars', section: 'Calculation', type: 'int', default: 20, min: 2, max: 2000, showWhen: (v) => v.anchor === VWAP_ANCHOR.auto || v.anchor === VWAP_ANCHOR.custom },
    { key: 'lookback', label: 'Lookback', section: 'Calculation', type: 'int', default: 50, min: 2, max: 2000, showWhen: (v) => extreme.includes(v.anchor) },
    {
      key: 'display',
      label: 'Style',
      section: 'Display',
      type: 'int',
      default: VWAP_DISPLAY.line,
      choices: [
        { value: VWAP_DISPLAY.line, label: 'Line' },
        { value: VWAP_DISPLAY.momentumFill, label: 'Momentum fill' },
      ],
      legendWhen: () => false,
    },
    { key: 'momentum', label: 'Momentum length', section: 'Display', type: 'int', default: 9, min: 1, max: 500, showWhen: directional },
    bool('byDirection', 'Color by direction', 'Display'),
    color('rising', 'Rising', 0x22c55e),
    color('falling', 'Falling', 0xef4444),
    bool('bands', 'Show bands', 'Bands'),
    band(1, 1),
    band(2, 2),
    band(3, 0),
  ];
}

/** A param's value in a saved set: its own, else what a set saved without it means. */
export const paramValue = (p: IndicatorParamSpec, params: Record<string, number>): number => params[p.key] ?? p.absent ?? p.default;

/** `params` with every param of the kind filled in. */
export function resolvedParams(kind: IndicatorKind, params: Record<string, number>): Record<string, number> {
  return { ...params, ...Object.fromEntries(INDICATOR_META[kind].params.map((p) => [p.key, paramValue(p, params)])) };
}

/** The params of a new (or reset) indicator: a saved default's own, else the built-in ones. */
export function startingParams(kind: IndicatorKind, saved?: { params: Record<string, number> } | null): Record<string, number> {
  return saved ? resolvedParams(kind, saved.params) : Object.fromEntries(INDICATOR_META[kind].params.map((p) => [p.key, p.default]));
}

/** The params whose rows apply to these values. */
export function shownParams(kind: IndicatorKind, params: Record<string, number>): IndicatorParamSpec[] {
  const values = resolvedParams(kind, params);
  return INDICATOR_META[kind].params.filter((p) => p.showWhen?.(values) !== false);
}

/** The param values a legend lists: a choice by its label; bools, colours and hidden params are left out. */
export function legendParams(kind: IndicatorKind, params: Record<string, number>): string[] {
  const values = resolvedParams(kind, params);
  return shownParams(kind, params)
    .filter((p) => p.type !== 'bool' && p.type !== 'color' && p.legendWhen?.(values) !== false)
    .map((p) => p.choices?.find((c) => c.value === values[p.key])?.label ?? String(values[p.key]));
}

/** `#rrggbb` of a color param's stored integer. */
export const colorParamHex = (value: number): string => `#${Math.round(value).toString(16).padStart(6, '0').slice(-6)}`;

export const INDICATOR_META: Record<IndicatorKind, IndicatorMeta> = {
  sma: {
    kind: 'sma',
    name: 'Simple moving average',
    pane: 'main',
    params: [{ key: 'length', label: 'Length', type: 'int', default: 50, min: 1, max: 1000 }],
    defaultColor: '#f59e0b',
    description: 'Average close over N bars',
  },
  ema: {
    kind: 'ema',
    name: 'Exponential moving average',
    pane: 'main',
    params: [{ key: 'length', label: 'Length', type: 'int', default: 200, min: 1, max: 2000 }],
    defaultColor: '#8b5cf6',
    description: 'Exponentially weighted moving average',
  },
  bb: {
    kind: 'bb',
    name: 'Bollinger Bands',
    pane: 'main',
    params: [
      { key: 'length', label: 'Length', type: 'int', default: 20, min: 2, max: 400 },
      { key: 'mult', label: 'Std dev', type: 'float', default: 2, min: 0.1, max: 6, step: 0.1 },
    ],
    defaultColor: '#06b6d4',
    description: 'Rolling mean ± N standard deviations',
  },
  vwap: {
    kind: 'vwap',
    name: 'VWAP',
    pane: 'main',
    params: vwapParams(),
    defaultColor: '#ec4899',
    description: 'Volume weighted average price from an anchor you choose',
  },
  volume: {
    kind: 'volume',
    name: 'Volume',
    pane: 'main',
    params: [],
    defaultColor: '#64748b',
    description: 'Bar volume histogram',
  },
  rsi: {
    kind: 'rsi',
    name: 'RSI',
    pane: 'sub',
    params: [{ key: 'length', label: 'Length', type: 'int', default: 14, min: 2, max: 200 }],
    defaultColor: '#eab308',
    description: 'Relative strength index (0-100)',
  },
  macd: {
    kind: 'macd',
    name: 'MACD',
    pane: 'sub',
    params: [
      { key: 'fast', label: 'Fast', type: 'int', default: 12, min: 1, max: 200 },
      { key: 'slow', label: 'Slow', type: 'int', default: 26, min: 2, max: 400 },
      { key: 'signal', label: 'Signal', type: 'int', default: 9, min: 1, max: 200 },
    ],
    defaultColor: '#3b82f6',
    description: 'Moving average convergence/divergence',
  },
  'gex-profile': {
    kind: 'gex-profile',
    name: 'GEX Profile',
    pane: 'main',
    params: [expiryParam(EXPIRY_ALL)],
    defaultColor: '#23d18b',
    description: 'Gamma exposure per options strike (BTC and ETH)',
  },
  'expected-move': {
    kind: 'expected-move',
    name: 'Expected Move',
    pane: 'main',
    params: [expiryParam(EXPIRY_NEAREST)],
    defaultColor: '#3b82f6',
    description: 'How far the options market thinks price can move (BTC and ETH)',
  },
  'gex-curve': {
    kind: 'gex-curve',
    name: 'GEX Curve',
    pane: 'main',
    params: [expiryParam(EXPIRY_ALL)],
    defaultColor: '#a855f7',
    description: 'Net gamma exposure over hypothetical spot prices, with the gamma flip (BTC and ETH)',
  },
  'spot-exposures': {
    kind: 'spot-exposures',
    name: 'Spot Exposures',
    pane: 'main',
    params: [expiryParam(EXPIRY_ALL)],
    defaultColor: '#23d18b',
    description: "Dealer gamma exposure at each price, bar by bar, from today's open interest (BTC and ETH)",
  },
  'greek-exposure': {
    kind: 'greek-exposure',
    name: 'Greek Exposure',
    pane: 'main',
    params: [
      {
        key: 'greek',
        label: 'Greek',
        type: 'int',
        default: GREEK.delta,
        choices: [
          { value: GREEK.delta, label: 'Delta' },
          { value: GREEK.gamma, label: 'Gamma' },
          { value: GREEK.vanna, label: 'Vanna' },
          { value: GREEK.charm, label: 'Charm' },
        ],
      },
      expiryParam(EXPIRY_ALL),
    ],
    defaultColor: '#23d18b',
    description: 'Dealer delta, gamma, vanna or charm exposure per options strike (BTC and ETH)',
  },
  'options-heatmap': {
    kind: 'options-heatmap',
    name: 'Options Heatmap',
    pane: 'main',
    params: [],
    defaultColor: '#23d18b',
    description: 'Recorded gamma exposure per strike over time, behind the candles (BTC and ETH)',
  },
  'exposure-history': {
    kind: 'exposure-history',
    name: 'Exposure History',
    pane: 'sub',
    params: [],
    defaultColor: '#a855f7',
    description: 'Recorded total, above-spot and below-spot gamma exposure over time (BTC and ETH)',
  },
  'implied-volatility': {
    kind: 'implied-volatility',
    name: 'Implied Volatility',
    pane: 'sub',
    params: [],
    defaultColor: '#a855f7',
    description: 'Recorded 30-day at-the-money implied volatility over time, in percent (BTC and ETH)',
  },
  'risk-reversal-skew': {
    kind: 'risk-reversal-skew',
    name: 'Risk Reversal Skew',
    pane: 'sub',
    params: [],
    defaultColor: '#06b6d4',
    description: 'Recorded 30-day 25 delta risk reversal (call minus put) over time, in volatility points (BTC and ETH)',
  },
  'flow-by-strike': {
    kind: 'flow-by-strike',
    name: 'Flow by Strike',
    pane: 'main',
    params: [
      {
        key: 'side',
        label: 'Side',
        type: 'int',
        default: FLOW_SIDE.right,
        choices: [
          { value: FLOW_SIDE.right, label: 'Right' },
          { value: FLOW_SIDE.left, label: 'Left' },
        ],
      },
    ],
    defaultColor: '#23d18b',
    description: 'Net bullish minus bearish option premium per strike over the last 24 hours (BTC and ETH)',
  },
  'net-flow': {
    kind: 'net-flow',
    name: 'Net Flow',
    pane: 'sub',
    params: [],
    defaultColor: '#3b82f6',
    description: 'Running net option premium over the last 24 hours (BTC and ETH)',
  },
  'options-dashboard': {
    kind: 'options-dashboard',
    name: 'Options Dashboard',
    pane: 'main',
    params: [positionParam(DASHBOARD_POSITION.bottomLeft)],
    defaultColor: '#23d18b',
    description: 'Nine figures of the options market in a table on the chart (BTC and ETH)',
  },
  'odds-cloud': {
    kind: 'odds-cloud',
    name: 'Options Odds Cloud',
    pane: 'main',
    params: [expiryParam(EXPIRY_ALL), bandParam('inner', 'Inner band %', 50), bandParam('middle', 'Middle band %', 68), bandParam('outer', 'Outer band %', 95)],
    defaultColor: '#06b6d4',
    description: 'The odds the options market gives each price range by each expiry (BTC and ETH)',
  },
  'strike-breakdown': {
    kind: 'strike-breakdown',
    name: 'Strike Breakdown',
    pane: 'main',
    params: [nthExpiryParam()],
    defaultColor: '#f59e0b',
    description: "Open interest of each strike's calls and puts for one expiry, with its max pain (BTC and ETH)",
  },
  'strike-matrix': {
    kind: 'strike-matrix',
    name: 'Strike Matrix',
    pane: 'main',
    params: [{ key: 'expiries', label: 'Expiries', type: 'int', default: 4, min: 1, max: 8, step: 1 }],
    defaultColor: '#23d18b',
    description: 'Dealer gamma exposure per strike and expiry, as a board on the price axis (BTC and ETH)',
  },
  'volatility-surface': {
    kind: 'volatility-surface',
    name: 'Volatility Surface',
    pane: 'main',
    params: [{ key: 'expiries', label: 'Expiries', type: 'int', default: 4, min: 1, max: 8, step: 1 }],
    defaultColor: '#3b82f6',
    description: 'Implied volatility per strike and expiry, as a board on the price axis (BTC and ETH)',
  },
  'strike-lanes': {
    kind: 'strike-lanes',
    name: 'Strike Lanes',
    pane: 'main',
    params: [{ key: 'merge', label: 'Merge calls and puts', type: 'bool', default: 0, min: 0, max: 1 }],
    defaultColor: '#3b82f6',
    description: 'Contracts traded at each options strike, bar by bar over the last 24 hours (BTC and ETH)',
  },
  'iv-term-structure': {
    kind: 'iv-term-structure',
    name: 'IV Term Structure',
    pane: 'main',
    params: [positionParam(DASHBOARD_POSITION.topRight)],
    defaultColor: '#3b82f6',
    description: 'ATM implied volatility and the 25 delta risk reversal of each expiry (BTC and ETH)',
  },
  'iv-smile': {
    kind: 'iv-smile',
    name: 'IV Smile',
    pane: 'main',
    params: [nthExpiryParam()],
    defaultColor: '#06b6d4',
    description: 'Implied volatility across the strikes of one expiry, against the price axis (BTC and ETH)',
  },
  dvol: {
    kind: 'dvol',
    name: 'DVOL',
    pane: 'sub',
    params: [],
    defaultColor: '#f97316',
    description: "Deribit's DVOL volatility index over time (BTC and ETH)",
  },
  'iv-rank': {
    kind: 'iv-rank',
    name: 'IV Rank',
    pane: 'main',
    params: [positionParam(DASHBOARD_POSITION.bottomRight)],
    defaultColor: '#3b82f6',
    description: "Where today's DVOL sits between its one-year low and high (BTC and ETH)",
  },
  'order-book-heatmap': {
    kind: 'order-book-heatmap',
    name: 'Order Book Heatmap',
    pane: 'main',
    params: [],
    defaultColor: '#f59e0b',
    description: 'Resting order book size over time, behind the candles',
  },
  pine: {
    kind: 'pine',
    name: 'Pine indicator',
    pane: 'main',
    params: [],
    defaultColor: '#22d3ee',
    description: 'Run Pine Script source (indicator or strategy) on the chart',
  },
};

export const DEFAULT_PINE_SOURCE = `//@version=6
indicator("EMA cross", overlay=true)
fast = input.int(9, "Fast")
slow = input.int(21, "Slow")
plot(ta.ema(close, fast), "Fast", color.orange)
plot(ta.ema(close, slow), "Slow", color.blue)
`;

/** Whether an indicator of this kind draws in a pane of its own under the price pane. */
export const isSubPaneKind = (kind: IndicatorKind): boolean => INDICATOR_META[kind].pane === 'sub';

export interface IndicatorSpec {
  id: string;
  kind: IndicatorKind;
  params: Record<string, number>;
  color: string;
  visible: boolean;
  /** kind 'pine' only: the Pine Script source. */
  source?: string;
  /** kind 'pine' only: unapplied editor text, present only while it differs from `source`. */
  draft?: string;
  /** kind 'pine' only: input overrides keyed by input title. */
  inputs?: Record<string, PineInputValue>;
  /** Pine only: the user's Calculation overrides (timeframe, wait for timeframe closes). Absent = the script's own values. */
  calculation?: PineCalculation;
  /** The only intervals this indicator is drawn on (empty = none). Absent = all intervals. */
  showOn?: Interval[];
  /** The Style tab's settings. Absent = every plot drawn as it always was. */
  style?: IndicatorStyle;
}

let indicatorCounter = 0;

/** A saved default for a new indicator of a kind: its params and the intervals it shows on. */
export interface IndicatorDefault {
  params: Record<string, number>;
  showOn?: Interval[];
  style?: IndicatorStyle;
}

export function defaultIndicator(kind: IndicatorKind, saved?: IndicatorDefault | null): IndicatorSpec {
  return {
    id: `ind_${Date.now().toString(36)}_${(indicatorCounter++).toString(36)}`,
    kind,
    params: startingParams(kind, saved),
    ...(saved?.showOn && { showOn: [...saved.showOn] }),
    ...(saved?.style && { style: structuredClone(saved.style) }),
    color: PALETTE[indicatorCounter % PALETTE.length],
    visible: true,
    ...(kind === 'pine' && { source: DEFAULT_PINE_SOURCE, inputs: {} }),
  };
}

export function indicatorTitle(spec: IndicatorSpec): string {
  const meta = INDICATOR_META[spec.kind];
  switch (spec.kind) {
    case 'sma':
      return `SMA ${spec.params.length}`;
    case 'ema':
      return `EMA ${spec.params.length}`;
    case 'bb':
      return `BB ${spec.params.length}, ${spec.params.mult}`;
    case 'vwap':
      return ['VWAP', ...legendParams(spec.kind, spec.params)].join(' ');
    case 'greek-exposure':
      return [meta.name, ...legendParams(spec.kind, spec.params)].join(' ');
    case 'rsi':
      return `RSI ${spec.params.length}`;
    case 'macd':
      return `MACD ${spec.params.fast},${spec.params.slow},${spec.params.signal}`;
    case 'volume':
      return 'Volume';
    default:
      return meta.name;
  }
}

export interface ComputedSeries {
  key: string;
  title: string;
  kind: 'line' | 'histogram';
  color: string;
  lineWidth?: number;
  dashed?: boolean;
  pane: 'main' | 'sub' | 'volume';
  data: Array<{ time: number; value: number; color?: string }>;
  /** Levels across the pane. One with a key and title has a Style row of its own. */
  priceLines?: Array<{ value: number; color: string; dashed?: boolean; key?: string; title?: string }>;
  /** The points' own colours are the line's colour (VWAP's Color by direction): the Style tab's colour does not apply. */
  pointColors?: true;
  /** The plot type with no style choosing another; absent = the one of `kind`. */
  plotType?: PlotType;
  /** The values are USD: shown in compact money, on a scale that always holds zero. */
  money?: true;
  /** A scale that always holds zero, for values that are not money. */
  zeroScale?: true;
  /** Decimals of the values with no style choosing another; absent = the default format. */
  precision?: number;
  /** A band shaded between this series and a second set of values. */
  fill?: PineFillData;
}

function toPoints(candles: Candle[], values: Series): Array<{ time: number; value: number }> {
  const out: Array<{ time: number; value: number }> = [];
  for (let i = 0; i < candles.length; i++) {
    const v = values[i];
    if (v != null && Number.isFinite(v)) out.push({ time: candles[i].time, value: v });
  }
  return out;
}

/** Compute the drawable series for one indicator spec. `inputs` feed the studies that candles cannot. */
export function computeIndicator(spec: IndicatorSpec, candles: Candle[], inputs: OptionsInputs = NO_OPTIONS_INPUTS): ComputedSeries[] {
  const closes = candles.map((c) => c.close);
  switch (spec.kind) {
    case 'sma':
      return [line(spec, 'SMA', toPoints(candles, sma(closes, Math.max(1, spec.params.length))))];
    case 'ema':
      return [line(spec, 'EMA', toPoints(candles, ema(closes, Math.max(1, spec.params.length))))];
    case 'bb': {
      const { upper, middle, lower } = bollinger(closes, Math.max(2, spec.params.length), Math.max(0.1, spec.params.mult));
      return [
        line(spec, 'Upper', toPoints(candles, upper), { alpha: 0.55, width: 1 }),
        line(spec, 'Middle', toPoints(candles, middle), { dashed: true, width: 1 }),
        line(spec, 'Lower', toPoints(candles, lower), { alpha: 0.55, width: 1 }),
      ];
    }
    case 'vwap':
      return vwapSeries(spec, candles);
    case 'rsi': {
      const values = rsi(closes, Math.max(2, spec.params.length));
      return [
        {
          ...line(spec, 'RSI', toPoints(candles, values)),
          pane: 'sub',
          priceLines: [
            { value: 70, color: 'rgba(239,68,68,0.5)', dashed: true },
            { value: 30, color: 'rgba(34,197,94,0.5)', dashed: true },
          ],
        },
      ];
    }
    case 'macd': {
      const m: MacdResult = macd(closes, Math.max(1, spec.params.fast), Math.max(2, spec.params.slow), Math.max(1, spec.params.signal));
      const hist = toPoints(candles, m.histogram).map((p) => ({
        ...p,
        color: p.value >= 0 ? 'rgba(34,197,94,0.55)' : 'rgba(239,68,68,0.55)',
      }));
      return [
        {
          key: 'macd_hist',
          title: 'Histogram',
          kind: 'histogram',
          color: spec.color,
          pane: 'sub',
          data: hist,
        },
        { ...line(spec, 'MACD', toPoints(candles, m.macd)), pane: 'sub', color: spec.color },
        { ...line(spec, 'Signal', toPoints(candles, m.signal), { width: 1 }), pane: 'sub', color: '#f97316' },
      ];
    }
    case 'exposure-history':
      return exposureSeries(inputs.optionsRows, candles, inputs.step);
    case 'implied-volatility':
    case 'risk-reversal-skew':
      return volHistorySeries(spec.kind, inputs.optionsRows, candles, inputs.step);
    case 'dvol':
      return dvolSeries(inputs.dvolRows, candles, inputs.dvolResolution);
    case 'net-flow':
      return netFlowSeries(inputs.flow, candles, inputs.barSeconds);
    case 'volume': {
      const data = candles
        .filter((c) => Number.isFinite(c.volume))
        .map((c) => ({
          time: c.time,
          value: Math.max(0, c.volume),
          color: c.close >= c.open ? volumeUpColor() : volumeDownColor(),
        }));
      return [
        {
          key: 'volume',
          title: 'Volume',
          kind: 'histogram',
          color: spec.color,
          pane: 'volume',
          data,
        },
      ];
    }
    default:
      return [];
  }
}

const FILL_ALPHA = 0.25;

/** The VWAP line, then its Momentum fill (Momentum fill style) or its deviation bands (Line style). */
function vwapSeries(spec: IndicatorSpec, candles: Candle[]): ComputedSeries[] {
  const params = resolvedParams('vwap', spec.params);
  const { vwap, sigma } = anchoredVwapSeries(candles, { anchor: params.anchor, source: params.source, rolling: params.rolling, lookback: params.lookback });
  const main = line(spec, 'VWAP', toPoints(candles, vwap), { dashed: true });
  const filled = params.display === VWAP_DISPLAY.momentumFill;
  const byDirection = params.byDirection === 1;
  if (filled || byDirection) {
    const rising = colorParamHex(params.rising);
    const falling = colorParamHex(params.falling);
    const up = vwapRising(vwap, params.momentum);
    if (byDirection) {
      const colorAt = new Map(candles.map((c, i) => [c.time, up[i] === null ? undefined : up[i] ? rising : falling]));
      main.pointColors = true;
      main.data = main.data.map((p) => {
        const color = colorAt.get(p.time);
        return color ? { ...p, color } : p;
      });
    }
    if (filled) {
      const length = Math.max(1, Math.round(params.momentum));
      main.fill = {
        times: candles.map((c) => c.time),
        v1: vwap,
        v2: vwap.map((_v, i) => (i >= length ? vwap[i - length] : null)),
        color: hexToRgba(rising, FILL_ALPHA),
        colors: up.map((u) => (u === null ? null : hexToRgba(u ? rising : falling, FILL_ALPHA))),
      };
    }
  }
  if (filled || params.bands !== 1) return [main];
  const bands = [1, 2, 3].flatMap((k) => {
    const m = params[`band${k}`];
    if (!(m > 0)) return [];
    const at = (sign: 1 | -1) => vwap.map((v, i) => (v == null || sigma[i] == null ? null : v + sign * m * sigma[i]!));
    const opts = { alpha: 0.55, width: 1 };
    return [line(spec, `Upper ${k}`, toPoints(candles, at(1)), opts), line(spec, `Lower ${k}`, toPoints(candles, at(-1)), opts)];
  });
  return [main, ...bands];
}

function line(
  spec: IndicatorSpec,
  title: string,
  data: Array<{ time: number; value: number }>,
  opts: { alpha?: number; width?: number; dashed?: boolean } = {},
): ComputedSeries {
  return {
    key: `${spec.kind}_${title}`,
    title,
    kind: 'line',
    color: opts.alpha != null ? hexToRgba(spec.color, opts.alpha) : spec.color,
    lineWidth: opts.width ?? 2,
    dashed: opts.dashed,
    pane: INDICATOR_META[spec.kind].pane,
    data,
  };
}

export function hexToRgba(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r},${g},${b},${alpha})`;
}
