/** The help texts of the Volume Footprint settings dialog, each linking to a heading of the order flow guide page. */

export interface FootprintHelp {
  title: string;
  text: string;
  /** The heading anchor in docs/guide/order-flow.md. */
  anchor: string;
}

const h = (title: string, text: string, anchor: string): FootprintHelp => ({ title, text, anchor });

export const FOOTPRINT_HELP = {
  unit: h('Unit', 'What volume is counted in: the base coin, or its value in USD (price times size).', 'footprint-data'),
  bigTrades: h('Big trades only', 'Counts only the trades at or over a size you set. Turning it off brings every trade back.', 'footprint-data'),
  minVolume: h('Min cell volume', 'The smallest single trade that is counted. 0 counts every trade.', 'footprint-data'),
  thresholdUnit: h('Threshold unit', 'Whether the smallest trade is measured by its value in USD or by its size in the base coin.', 'footprint-data'),
  display: h(
    'Display mode',
    'How each bar’s buying and selling at every price draws. Buying counts trades where the buyer crossed the spread, selling where the seller did. Split, the default, puts the two side by side. The grid modes print the numbers in shaded cells.',
    'footprint-display',
  ),
  splitRows: h('Split rows by', 'Time divides each row into four parts, left to right, by when in the bar its trades happened.', 'footprint-display'),
  rowSize: h('Row size', 'The price range of one row in ticks. Auto follows the zoom so that rows stay readable.', 'footprint-display'),
  inspector: h('Show hover inspector', 'Shows the figures of the row under the pointer in a card.', 'footprint-display'),
  candle: h('Candle', 'How the candle beside each footprint draws: as on the chart, thin, or not at all.', 'footprint-display'),
  candlePosition: h('Candle Position', 'Where the candle stands: left or right of the rows, or faintly behind them.', 'footprint-display'),
  preset: h('Classic Presets', 'Puts display mode, rows, candle and stats rows back to the classic footprint. Unit, big trades and the inspector stay.', 'footprint-display'),
  stats: h(
    'Stats rows',
    'Adds a strip of numbers to every bar, one row per chip you turn on, such as Volume, Delta (buying minus selling) and Cum Delta (its running total). All are off by default.',
    'footprint-stats-rows',
  ),
} satisfies Record<string, FootprintHelp>;

export type FootprintHelpId = keyof typeof FOOTPRINT_HELP;

/** The built-in manual's page of the guide section (see scripts/docs). */
export const footprintHelpHref = (anchor: string): string => `/docs/order-flow.html#${anchor}`;
