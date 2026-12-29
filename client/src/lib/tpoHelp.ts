/** The help texts of the Time Price Opportunity settings dialog, each linking to a heading of the charts guide page. */

export interface TpoHelp {
  title: string;
  text: string;
  /** The heading anchor in docs/guide/charts.md. */
  anchor: string;
}

const h = (title: string, text: string, anchor: string): TpoHelp => ({ title, text, anchor });

export const TPO_HELP = {
  session: h('Session type', 'How long one profile covers: a day, a week from Monday, or a calendar month.', 'tpo-sessions'),
  profileLength: h('Profile length', 'Cuts each session into profiles of this many blocks, counted from its open. 0 keeps one profile per session.', 'tpo-sessions'),
  customSessions: h('Custom sessions', 'Takes only the trading hours below as the session. What trades outside them is left out.', 'tpo-sessions'),
  dayEvening: h('Day / evening sessions (RTH / ETH)', 'Gives the time outside the trading hours a profile of its own instead of leaving it out. Daily custom sessions only.', 'tpo-sessions'),
  tradingHour: h('Trading hour', 'The hours of a custom session. Chart session is the exchange’s regular hours, or the whole UTC day on a market that never closes.', 'tpo-sessions'),
  startTime: h('Start time', 'When a custom session opens, as hh:mm in the time zone below.', 'tpo-sessions'),
  endTime: h('End time', 'When a custom session ends. The same as the start is a full day; earlier than the start runs past midnight.', 'tpo-sessions'),
  timeZone: h('Timezone', 'The zone the start and end times are read in: UTC, the exchange’s own or this browser’s.', 'tpo-sessions'),
  blockSize: h('Block size', 'The time one letter stands for.', 'tpo-calculation'),
  rowSize: h('Row size', 'The price range of one row in ticks. Auto follows the price scale so that rows stay readable.', 'tpo-calculation'),
  composite: h('Rolling composite sessions', 'Merges this many profiles in a row into one, counted back from the newest. 0 is off.', 'tpo-calculation'),
  colorScheme: h('Color scheme', 'The four colours of the value area’s blocks.', 'tpo-colors'),
  customColors: h('Custom colors', 'Uses four colours of your own instead of the scheme’s.', 'tpo-colors'),
  customSwatches: h('Colors', 'Your four colours, in the order the scheme’s are used.', 'tpo-colors'),
  blockDisplay: h('Block display', 'Filled blocks with their letters, the letters alone, or blocks without letters.', 'tpo-colors'),
  font: h('Font', 'The font of the letters.', 'tpo-colors'),
  fontWeight: h('Font weight', 'How heavy the letters are.', 'tpo-colors'),
  colorMode: h('Color mode', 'Period colours a block by when in the session it is. Gradient colours a row by how far it is from the POC.', 'tpo-colors'),
  colorPerSession: h('Color each session differently', 'Starts each profile one colour further along the scheme than the one before.', 'tpo-colors'),
  outsideVa: h('Outside VA colors', 'Gives the rows outside the value area one colour of their own.', 'tpo-colors'),
  outsideColor: h('Color', 'The colour of the rows outside the value area.', 'tpo-colors'),
  highlightStartEnd: h('Highlight start/end', 'Outlines the cells of each profile’s first and last block.', 'tpo-colors'),
  highlightOpen: h('Highlight open', 'Fills the first block’s cell at the opening price in the up colour.', 'tpo-colors'),
  highlightClose: h('Highlight close', 'Fills the last block’s cell at the closing price in the down colour.', 'tpo-colors'),
  levelLineStyle: h('Line style', 'How the POC, VAH, VAL and midpoint lines are drawn.', 'tpo-level-lines'),
  valueAreaPct: h('Value Area', 'The share of each profile’s letters, or volume, that the value area holds, from 1 to 100 percent.', 'tpo-profile'),
  valueAreaMethod: h('Value area method', 'Two rows grows the value area from the POC by the pair of rows above or below that holds more. One row adds the larger neighbouring row at a time.', 'tpo-profile'),
  valueAreaFromVolume: h('Value area from volume', 'Reads the POC and value area off each row’s traded volume instead of its letters. A session without volume uses its letters.', 'tpo-profile'),
  extendLines: h('Extend lines', 'How far the POC, VAH, VAL and midpoint lines run: across the profile, to the end of its session, to the right edge of the chart, or not drawn at all.', 'tpo-profile'),
  midpoint: h('Midpoint', 'A line at the middle of the profile’s price range.', 'tpo-profile'),
  pocOn: h('Point of Control (POC)', 'Shows the POC line and its label.', 'tpo-profile'),
  pocColor: h('Color', 'The colour of the POC line and label.', 'tpo-profile'),
  pocThickness: h('Thickness', 'The width of the POC line in pixels, from 0 to 10. 0 is the thinnest line the screen can draw.', 'tpo-profile'),
  pocLabel: h('Show label', 'Writes the POC price left of the profile.', 'tpo-profile'),
  vahOn: h('Value Area High (VAH)', 'Shows the VAH line and its label.', 'tpo-profile'),
  vahColor: h('Color', 'The colour of the VAH line and label.', 'tpo-profile'),
  vahThickness: h('Thickness', 'The width of the VAH line in pixels, from 0 to 10. 0 is the thinnest line the screen can draw.', 'tpo-profile'),
  vahLabel: h('Show label', 'Writes the VAH price left of the profile.', 'tpo-profile'),
  valOn: h('Value Area Low (VAL)', 'Shows the VAL line and its label.', 'tpo-profile'),
  valColor: h('Color', 'The colour of the VAL line and label.', 'tpo-profile'),
  valThickness: h('Thickness', 'The width of the VAL line in pixels, from 0 to 10. 0 is the thinnest line the screen can draw.', 'tpo-profile'),
  valLabel: h('Show label', 'Writes the VAL price left of the profile.', 'tpo-profile'),
  initialBalance: h('Initial balance', 'A bar left of the profile over the price range of its first two blocks.', 'tpo-profile'),
  singlePrints: h('Single prints', 'Marks the rows only one block traded.', 'tpo-profile'),
  volumeProfile: h('Volume profile', 'A bar of each row’s traded volume beside every profile. The row with the most is the brightest.', 'tpo-volume'),
  volumeThreshold: h('Volume threshold', 'Rows with less volume than this draw no bar. 0 shows every row that has volume.', 'tpo-volume'),
  pocAxisLabel: h('Axis label', 'The newest profile’s POC price on the price scale.', 'tpo-style'),
  pocNameLabel: h('Name label', 'Writes POC at the right edge of the chart, level with the axis label. Needs the axis label.', 'tpo-style'),
  pocPriceLine: h('Price line', 'A dotted line across the chart at the newest profile’s POC.', 'tpo-style'),
  allIntervals: h('All intervals', 'Shows the TPO whatever the chart’s interval. Off, only on the intervals you tick.', 'tpo-visibility'),
  intervals: h('Intervals', 'The chart intervals the TPO shows on. On any other the chart shows plain candles.', 'tpo-visibility'),
} satisfies Record<string, TpoHelp>;

export type TpoHelpId = keyof typeof TPO_HELP;

/** The built-in manual's page of the guide section (see scripts/docs). */
export const tpoHelpHref = (anchor: string): string => `/docs/charts.html#${anchor}`;
