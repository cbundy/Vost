/** The Time Price Opportunity chart type's settings: what it draws with. There is no dialog yet, so they are fixed. */

export interface TpoSettings {
  /** One profile per session; a session is a day of the market (see `tpoCalendar`). */
  session: 'daily';
  /** The time one letter stands for. */
  blockMinutes: number;
  /** A fixed row size in ticks, or null for the automatic one. */
  rowTicks: number | null;
  /** The share of a session's letters inside its value area, in percent. */
  valueAreaPct: number;
}

export const DEFAULT_TPO_SETTINGS: Readonly<TpoSettings> = { session: 'daily', blockMinutes: 30, rowTicks: null, valueAreaPct: 70 };
