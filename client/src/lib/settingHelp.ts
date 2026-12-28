/**
 * The help texts of the indicator settings dialog, one per setting it shows (a Pine input's own comes from its script's
 * `tooltip`). Each links to a heading of the charts guide page.
 */
import type { TimeframeKind } from './drawingStyle';
import type { IndicatorKind } from './indicatorCompute';

export interface SettingHelp {
  title: string;
  text: string;
  /** The heading anchor in docs/guide/charts.md. */
  anchor: string;
}

const h = (title: string, text: string, anchor: string): SettingHelp => ({ title, text, anchor });

const visibility = (name: string): SettingHelp =>
  h(name, `Draws the indicator on ${name.toLowerCase()} timeframes. Turned off, its lines, pane and legend are gone until you move to a timeframe that is on.`, 'visibility-by-timeframe');

export const SETTING_HELP = {
  template: h('Template', 'A named set of this indicator’s settings: inputs, style and visibility. Save the current ones, or apply a saved set.', 'templates'),

  'param.sma.length': h('Length', 'How many bars are averaged. A longer average is smoother and follows price more slowly.', 'moving-average-length'),
  'param.ema.length': h('Length', 'The span of the average in bars. Recent bars weigh more; a longer span is smoother and follows price more slowly.', 'moving-average-length'),
  'param.bb.length': h('Length', 'How many bars make the middle average and the standard deviation around it.', 'bollinger-bands-inputs'),
  'param.bb.mult': h('Std dev', 'How many standard deviations the upper and lower bands sit from the middle. Higher means wider bands.', 'bollinger-bands-inputs'),
  'param.vwap.rolling': h('Rolling bars', 'On daily and longer charts the average runs over this many bars. Intraday charts ignore it and restart each UTC day.', 'vwap-rolling-bars'),
  'param.rsi.length': h('Length', 'How many bars the gains and losses are smoothed over. Shorter swings more; longer stays nearer 50.', 'rsi-length'),
  'param.macd.fast': h('Fast', 'The span of the quicker moving average. The MACD line is the fast average minus the slow one.', 'macd-periods'),
  'param.macd.slow': h('Slow', 'The span of the slower moving average that is taken from the fast one.', 'macd-periods'),
  'param.macd.signal': h('Signal', 'The span of the average of the MACD line. The histogram is the MACD line minus this signal line.', 'macd-periods'),
  'param.gex-profile.expiry': h('Expiry', 'Which options the bars count: every expiry together, or only the next one to expire.', 'options-study-expiry'),
  'param.expected-move.expiry': h('Expiry', 'Nearest expiry draws the move to the next expiry. All expiries draws one step for each expiry, a widening cone.', 'options-study-expiry'),

  'calculation.timeframe': h('Timeframe', 'The timeframe whose bars the script runs on. Its values are shown on the chart’s own bars.', 'calculation-settings'),
  'calculation.gaps': h('Wait for timeframe closes', 'On: a value shows only where its higher bar closes. Off: the last value holds on every chart bar.', 'calculation-settings'),

  'style.plot': h('Plot', 'One line or shape of the indicator. The checkbox shows it, the colour button sets its look and the list its plot type.', 'plot-rows'),
  'style.priceLine': h('Price line', 'A horizontal line across the pane at the plot’s last value.', 'plot-rows'),
  'style.opacity': h('Opacity', 'How solid the plot is drawn. Alone it fades the plot’s own colours.', 'colour-and-line'),
  'style.thickness': h('Thickness', 'The width of the line.', 'colour-and-line'),
  'style.lineStyle': h('Line style', 'Solid, dashed or dotted.', 'colour-and-line'),
  'style.precision': h('Precision', 'How many decimals the values show on the price scale and in the legend.', 'output-and-input-values'),
  'style.labelsOnScale': h('Labels on price scale', 'Shows each plot’s last value as a label on the price scale.', 'output-and-input-values'),
  'style.valuesInStatusLine': h('Values in status line', 'Shows the plot values in the indicator’s legend row.', 'output-and-input-values'),
  'style.inputsInStatusLine': h('Inputs in status line', 'Shows the input values after the name in the legend row, as in EMA 20.', 'output-and-input-values'),

  'visibility.seconds': visibility('Seconds'),
  'visibility.minutes': visibility('Minutes'),
  'visibility.hours': visibility('Hours'),
  'visibility.days': visibility('Days'),
  'visibility.weeks': visibility('Weeks'),
  'visibility.months': visibility('Months'),
} satisfies Record<string, SettingHelp> & Record<`visibility.${TimeframeKind}`, SettingHelp>;

export type SettingId = keyof typeof SETTING_HELP;

/** The id of a built-in parameter's help, or undefined when the table has none. */
export function paramHelpId(kind: IndicatorKind, key: string): SettingId | undefined {
  const id = `param.${kind}.${key}`;
  return Object.prototype.hasOwnProperty.call(SETTING_HELP, id) ? (id as SettingId) : undefined;
}

/** The built-in manual's page of the guide section (see scripts/docs). */
export const helpHref = (anchor: string): string => `/docs/charts.html#${anchor}`;
