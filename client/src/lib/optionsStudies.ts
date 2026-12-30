/**
 * The options studies: indicators fed by the options figures (the live snapshot, or the recorded history for the
 * heatmap) and not by candles. They build no series; the chart draws them with primitives of its own (components/options).
 */
import type { IndicatorKind, IndicatorSpec } from './indicatorCompute';
import { downColor, theme, upColor } from './theme';

export type OptionsStudyKind = Extract<IndicatorKind, 'gex-profile' | 'expected-move' | 'gex-curve' | 'greek-exposure' | 'options-heatmap' | 'flow-by-strike' | 'options-dashboard' | 'odds-cloud' | 'strike-breakdown' | 'strike-matrix' | 'strike-lanes' | 'iv-term-structure' | 'iv-smile' | 'volatility-surface' | 'iv-rank' | 'spot-exposures'>;

/** The values of a study's `expiry` param. */
export const EXPIRY_NEAREST = 0;
export const EXPIRY_ALL = 1;

/** The values of Flow by Strike's `side` param: the chart edge its bars grow from. */
export const FLOW_SIDE = { right: 0, left: 1 } as const;

/** The values of Greek Exposure's `greek` param. */
export const GREEK = { delta: 0, gamma: 1, vanna: 2, charm: 3 } as const;

/** The values of the `position` param of the boxed studies: Options Dashboard, IV Term Structure and IV Rank. */
export const DASHBOARD_POSITION = { topLeft: 0, topRight: 1, bottomLeft: 2, bottomRight: 3 } as const;

export interface StudyPlot {
  /** The key of the plot's settings in `style.plots`. */
  key: string;
  title: string;
  /** The colour with no style, from the active theme. */
  color: () => string;
}

export const STUDY_PLOTS = {
  'gex-profile': {
    positive: { key: 'gex-profile_Positive', title: 'Positive', color: () => theme.green },
    negative: { key: 'gex-profile_Negative', title: 'Negative', color: () => theme.red },
    top: { key: 'gex-profile_Top node', title: 'Top node', color: () => theme.amber },
  },
  'expected-move': {
    band: { key: 'expected-move_Band', title: 'Band', color: () => '#3b82f6' },
  },
  'gex-curve': {
    positive: { key: 'gex-curve_Positive', title: 'Positive', color: () => theme.green },
    negative: { key: 'gex-curve_Negative', title: 'Negative', color: () => theme.red },
    flip: { key: 'gex-curve_Flip', title: 'Flip', color: () => '#a855f7' },
  },
  'spot-exposures': {
    positive: { key: 'spot-exposures_Positive', title: 'Positive', color: () => theme.green },
    negative: { key: 'spot-exposures_Negative', title: 'Negative', color: () => theme.red },
    spot: { key: 'spot-exposures_Spot', title: 'Spot', color: () => theme.amber },
  },
  'greek-exposure': {
    positive: { key: 'greek-exposure_Positive', title: 'Positive', color: () => theme.green },
    negative: { key: 'greek-exposure_Negative', title: 'Negative', color: () => theme.red },
    top: { key: 'greek-exposure_Top node', title: 'Top node', color: () => theme.amber },
  },
  'options-heatmap': {
    positive: { key: 'options-heatmap_Positive', title: 'Positive', color: () => theme.green },
    negative: { key: 'options-heatmap_Negative', title: 'Negative', color: () => theme.red },
  },
  'flow-by-strike': {
    bullish: { key: 'flow-by-strike_Bullish', title: 'Bullish', color: () => upColor() },
    bearish: { key: 'flow-by-strike_Bearish', title: 'Bearish', color: () => downColor() },
  },
  'options-dashboard': {
    background: { key: 'options-dashboard_Background', title: 'Background', color: () => theme.panel2 },
    text: { key: 'options-dashboard_Text', title: 'Text', color: () => theme.text },
  },
  'odds-cloud': {
    cloud: { key: 'odds-cloud_Cloud', title: 'Cloud', color: () => '#06b6d4' },
  },
  'strike-breakdown': {
    calls: { key: 'strike-breakdown_Calls', title: 'Calls', color: () => upColor() },
    puts: { key: 'strike-breakdown_Puts', title: 'Puts', color: () => downColor() },
    pain: { key: 'strike-breakdown_Max pain', title: 'Max pain', color: () => theme.amber },
  },
  'strike-matrix': {
    positive: { key: 'strike-matrix_Positive', title: 'Positive', color: () => theme.green },
    negative: { key: 'strike-matrix_Negative', title: 'Negative', color: () => theme.red },
  },
  'strike-lanes': {
    calls: { key: 'strike-lanes_Calls', title: 'Calls', color: () => upColor() },
    puts: { key: 'strike-lanes_Puts', title: 'Puts', color: () => downColor() },
    total: { key: 'strike-lanes_Total', title: 'Total', color: () => '#3b82f6' },
  },
  'iv-term-structure': {
    atm: { key: 'iv-term-structure_ATM IV', title: 'ATM IV', color: () => '#3b82f6' },
    reversal: { key: 'iv-term-structure_Risk reversal', title: 'Risk reversal', color: () => '#a855f7' },
    background: { key: 'iv-term-structure_Background', title: 'Background', color: () => theme.panel2 },
  },
  'iv-smile': {
    smile: { key: 'iv-smile_Smile', title: 'Smile', color: () => '#06b6d4' },
    forward: { key: 'iv-smile_Forward', title: 'Forward', color: () => theme.amber },
  },
  'volatility-surface': {
    low: { key: 'volatility-surface_Low', title: 'Low', color: () => '#3b82f6' },
    high: { key: 'volatility-surface_High', title: 'High', color: () => theme.amber },
  },
  'iv-rank': {
    gauge: { key: 'iv-rank_Gauge', title: 'Gauge', color: () => '#3b82f6' },
    background: { key: 'iv-rank_Background', title: 'Background', color: () => theme.panel2 },
  },
} satisfies Record<OptionsStudyKind, Record<string, StudyPlot>>;

export const isOptionsStudy = (kind: IndicatorKind): kind is OptionsStudyKind => Object.prototype.hasOwnProperty.call(STUDY_PLOTS, kind);

export type OptionsStudySpec = IndicatorSpec & { kind: OptionsStudyKind };

export const optionsStudies = (specs: readonly IndicatorSpec[]): OptionsStudySpec[] => specs.filter((s): s is OptionsStudySpec => isOptionsStudy(s.kind));
