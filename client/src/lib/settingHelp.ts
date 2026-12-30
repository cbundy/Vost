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
  'param.vwap.anchor': h('Anchor period', 'Where the average starts again. Every period is in UTC.', 'vwap-anchor-period'),
  'param.vwap.source': h('Source', 'The price of each bar that is averaged, weighted by the bar’s volume.', 'vwap-source'),
  'param.vwap.rolling': h('Bars', 'Custom: the average restarts every this many candles. Auto: on daily and longer charts it runs over this many bars.', 'vwap-anchor-period'),
  'param.vwap.lookback': h('Lookback', 'How many bars back to look for the bar the average starts from.', 'vwap-anchor-period'),
  'param.vwap.display': h('Style', 'Line draws the VWAP alone. Momentum fill also shades the area between it and its value a momentum length earlier.', 'vwap-momentum-and-direction'),
  'param.vwap.momentum': h('Momentum length', 'How many bars back the VWAP is compared with to say whether it is rising or falling.', 'vwap-momentum-and-direction'),
  'param.vwap.byDirection': h('Color by direction', 'Draws the line in the Rising colour where the VWAP is at or above its earlier value, else in the Falling colour.', 'vwap-momentum-and-direction'),
  'param.vwap.rising': h('Rising', 'The colour where the VWAP is at or above its value a momentum length earlier.', 'vwap-momentum-and-direction'),
  'param.vwap.falling': h('Falling', 'The colour where the VWAP is below its value a momentum length earlier.', 'vwap-momentum-and-direction'),
  'param.vwap.bands': h('Show bands', 'Turns the standard deviation bands on. Only the Line style draws them.', 'vwap-bands'),
  'param.vwap.band1': h('Band 1', 'How many standard deviations the first pair of bands sits from the VWAP. 0 draws none.', 'vwap-bands'),
  'param.vwap.band2': h('Band 2', 'How many standard deviations the second pair of bands sits from the VWAP. 0 draws none.', 'vwap-bands'),
  'param.vwap.band3': h('Band 3', 'How many standard deviations the third pair of bands sits from the VWAP. 0 draws none.', 'vwap-bands'),
  'section.vwap.bands': h('Bands', 'Lines at a set distance above and below the VWAP, showing how far price has stretched from its average. Only the Line style draws them.', 'vwap-bands'),
  'param.rsi.length': h('Length', 'How many bars the gains and losses are smoothed over. Shorter swings more; longer stays nearer 50.', 'rsi-length'),
  'param.macd.fast': h('Fast', 'The span of the quicker moving average. The MACD line is the fast average minus the slow one.', 'macd-periods'),
  'param.macd.slow': h('Slow', 'The span of the slower moving average that is taken from the fast one.', 'macd-periods'),
  'param.macd.signal': h('Signal', 'The span of the average of the MACD line. The histogram is the MACD line minus this signal line.', 'macd-periods'),
  'param.gex-profile.expiry': h('Expiry', 'Which options the bars count: every expiry together, or only the next one to expire.', 'options-study-expiry'),
  'param.expected-move.expiry': h('Expiry', 'Nearest expiry draws the move to the next expiry. All expiries draws one step for each expiry, a widening cone.', 'options-study-expiry'),
  'param.gex-curve.expiry': h('Expiry', 'Which options the curve counts: every expiry together, or only the next one to expire.', 'options-study-expiry'),
  'param.spot-exposures.expiry': h('Expiry', 'Which options the heat map counts: every expiry together, or only the next one to expire.', 'options-study-expiry'),
  'param.greek-exposure.greek': h('Greek', 'Which dealer exposure the bars show at each strike: delta, gamma, vanna or charm.', 'greek-exposure-greek'),
  'param.greek-exposure.expiry': h('Expiry', 'Which options the bars count: every expiry together, or only the next one to expire.', 'options-study-expiry'),
  'param.options-dashboard.position': h('Position', 'The corner of the chart the table of figures stands in.', 'options-dashboard-position'),
  'param.odds-cloud.expiry': h('Expiry', 'Nearest expiry draws the cloud to the next expiry. All expiries draws it through each expiry, to the last.', 'options-study-expiry'),
  'param.odds-cloud.inner': h('Inner band %', 'The chance, by the options market, of price ending inside this band at each expiry.', 'options-odds-cloud-bands'),
  'param.odds-cloud.middle': h('Middle band %', 'The chance of price ending inside this band. 68% is about one standard deviation.', 'options-odds-cloud-bands'),
  'param.odds-cloud.outer': h('Outer band %', 'The chance of price ending inside this band. A higher chance makes a wider band.', 'options-odds-cloud-bands'),

  'param.strike-breakdown.expiry': h('Expiry', 'The one expiry whose open calls, puts and max pain are drawn, counted from the nearest one.', 'strike-breakdown-expiry'),
  'param.strike-matrix.expiries': h('Expiries', 'How many columns the board has: the expiries nearest today, each in its own.', 'strike-matrix-expiries'),
  'param.volatility-surface.expiries': h('Expiries', 'How many columns the grid has: the expiries nearest today, each in its own.', 'volatility-surface-expiries'),
  'param.strike-lanes.merge': h('Merge calls and puts', 'On: one band for calls and puts together, centred on the strike. Off: calls above the line and puts below it.', 'strike-lanes-merge'),

  'param.iv-term-structure.position': h('Position', 'The corner of the chart the small volatility chart stands in.', 'iv-term-structure-position'),
  'param.iv-rank.position': h('Position', 'The corner of the chart the IV Rank gauge stands in.', 'iv-rank-position'),
  'param.iv-smile.expiry': h('Expiry', 'The one expiry whose smile is drawn, counted from the nearest one.', 'iv-smile-expiry'),
  'param.flow-by-strike.side': h('Side', 'Which edge of the chart the bars grow from. Move to in the legend row’s menu changes it too.', 'flow-by-strike-side'),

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

/** The id of a settings section's help for a built-in kind, or undefined when the table has none. */
export function sectionHelpId(kind: IndicatorKind, section: string): SettingId | undefined {
  const id = `section.${kind}.${section.toLowerCase()}`;
  return Object.prototype.hasOwnProperty.call(SETTING_HELP, id) ? (id as SettingId) : undefined;
}

/** The built-in manual's page of the guide section (see scripts/docs). */
export const helpHref = (anchor: string): string => `/docs/charts.html#${anchor}`;
