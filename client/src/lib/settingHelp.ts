/**
 * The help texts of the indicator settings dialog, one per setting it shows (a Pine input's own comes from its script's
 * `tooltip`). Each links to a heading of the charts guide page.
 */
import type { IndicatorKind } from './indicatorCompute';

export interface SettingHelp {
  title: string;
  text: string;
  /** The heading anchor in docs/guide/charts.md. */
  anchor: string;
}

const h = (title: string, text: string, anchor: string): SettingHelp => ({ title, text, anchor });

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

  'style.width': h('Width', 'The width of every line of the indicator, from 1 to 4. Blank when its plots differ.', 'line'),
  'style.smoothing': h('Smoothing effect', 'Smooth draws lines and areas as a curve through their values. Raw joins them with straight segments.', 'line'),
  'style.plot': h('Plot', 'One line or shape of the indicator. The checkbox shows it, the colour button sets its look and the list its plot type.', 'plot-rows'),
  'style.priceLine': h('Price line', 'A horizontal line across the pane at the plot’s last value.', 'plot-rows'),
  'style.opacity': h('Opacity', 'How solid the plot is drawn. Alone it fades the plot’s own colours.', 'colour-and-line'),
  'style.thickness': h('Thickness', 'The width of the line.', 'colour-and-line'),
  'style.lineStyle': h('Line style', 'Solid, dashed or dotted.', 'colour-and-line'),
  'style.precision': h('Precision', 'How many decimals the values show on the price scale and in the legend.', 'output-and-input-values'),
  'style.hideWeekends': h('Hide weekends', 'Leaves the indicator out on Saturday and Sunday bars (UTC). The candles stay.', 'plot-settings'),
  'style.nameInLegend': h('Show indicator name in legend', 'Shows the indicator’s name in its legend row. Its values and buttons stay either way.', 'plot-settings'),
  'style.valuesInStatusLine': h('Show indicator values in legend', 'Shows the plot values in the indicator’s legend row.', 'plot-settings'),
  'style.labelsOnScale': h('Axis label', 'Shows each plot’s last value as a label on the price scale.', 'price-marker'),
  'style.nameLabel': h('Name label', 'Shows the indicator’s name beside its value on the price scale. It needs Axis label.', 'price-marker'),
  'style.priceLines': h('Price line', 'A horizontal line at the last value of every plot. Each plot row also has its own.', 'price-marker'),
  'style.inputsInStatusLine': h('Inputs in status line', 'Shows the input values after the name in the legend row, as in EMA 20.', 'output-and-input-values'),

  'visibility.allIntervals': h('All intervals', 'On: the indicator is drawn on every interval. Off: only on the intervals ticked under Intervals.', 'visibility-by-timeframe'),
  'visibility.intervals': h('Intervals', 'The intervals the indicator is drawn on. On any other, its lines, pane and legend are gone until you move to one that is ticked.', 'visibility-by-timeframe'),
} satisfies Record<string, SettingHelp>;

export type SettingId = keyof typeof SETTING_HELP;

/** The id of a built-in parameter's help, or undefined when the table has none. */
export function paramHelpId(kind: IndicatorKind, key: string): SettingId | undefined {
  const id = `param.${kind}.${key}`;
  return Object.prototype.hasOwnProperty.call(SETTING_HELP, id) ? (id as SettingId) : undefined;
}

/** The built-in manual's page of the guide section (see scripts/docs). */
export const helpHref = (anchor: string): string => `/docs/charts.html#${anchor}`;
