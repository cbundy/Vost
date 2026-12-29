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
  preset: h('Classic Presets', 'Puts display mode, rows, candle and stats rows back to the classic footprint. Unit, big trades, the inspector and the Profile tab stay.', 'footprint-display'),
  stats: h(
    'Stats rows',
    'Adds a strip of numbers to every bar, one row per chip you turn on, such as Volume, Delta (buying minus selling) and Cum Delta (its running total). All are off by default.',
    'footprint-stats-rows',
  ),
  showValue: h('Show Value', 'Writes the volume numbers in the cells. Off, the cells keep their shade without numbers.', 'footprint-profile'),
  totalProfile: h('Show total profile', 'Draws one volume profile of all the bars on screen at the right edge of the chart, with its point of control marked.', 'footprint-profile'),
  background: h('Background', 'Shades the column of each footprint bar over the prices it traded at.', 'footprint-profile'),
  valueArea: h('Value Area', 'The share of a bar’s volume, in percent, that its value area holds, gathered around the point of control. 1 to 100.', 'footprint-profile'),
  levelsOnScale: h('Show levels on price scale', 'Labels the latest bar’s point of control, value area high and value area low on the price scale.', 'footprint-profile'),
  poc: h('Point of Control (POC)', 'Marks the price row of each bar with the most volume.', 'footprint-profile'),
  pocThickness: h('Thickness', 'The width of the point of control line, 1 to 4 pixels.', 'footprint-profile'),
  pocOutline: h('Outline', 'On, frames the point of control’s row. Off, draws a line through it.', 'footprint-profile'),
  pocNaked: h('Naked extension', 'Extends a point of control to the right until a later bar trades in its row.', 'footprint-profile'),
  vah: h('Value Area High (VAH)', 'Draws a line at the top of each bar’s value area.', 'footprint-profile'),
  vahNaked: h('Naked extension', 'Extends a value area high to the right until a later bar trades at it.', 'footprint-profile'),
  val: h('Value Area Low (VAL)', 'Draws a line at the bottom of each bar’s value area.', 'footprint-profile'),
  valNaked: h('Naked extension', 'Extends a value area low to the right until a later bar trades at it.', 'footprint-profile'),
  unfinishedAuctions: h('Unfinished auctions', 'Marks the top or bottom of a bar where its highest or lowest price row had both buying and selling.', 'footprint-profile'),
  auctionColor: h('Color', 'The color of the unfinished auction marks.', 'footprint-profile'),
  highlightRows: h('Highlight', 'Picks out each bar’s price row with the most volume, the one with the least, or both.', 'footprint-profile'),
} satisfies Record<string, FootprintHelp>;

export type FootprintHelpId = keyof typeof FOOTPRINT_HELP;

/** The built-in manual's page of the guide section (see scripts/docs). */
export const footprintHelpHref = (anchor: string): string => `/docs/order-flow.html#${anchor}`;
