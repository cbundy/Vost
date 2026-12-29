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
} satisfies Record<string, TpoHelp>;

export type TpoHelpId = keyof typeof TPO_HELP;

/** The built-in manual's page of the guide section (see scripts/docs). */
export const tpoHelpHref = (anchor: string): string => `/docs/charts.html#${anchor}`;
