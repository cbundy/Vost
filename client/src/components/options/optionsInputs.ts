/** What the series studies fed by the server (Exposure History, Net Flow, DVOL) are computed from, beside the candles. */
import type { OptionsDvol, OptionsFlow, OptionsHistoryRow } from '../../../../shared/options.ts';

export interface OptionsInputs {
  /** The recorded history, ascending by time. */
  optionsRows: readonly OptionsHistoryRow[];
  /** The seconds between the rows asked for (`historyStep` of the bar size). */
  step: number;
  /** The flow of the last 24 hours, from the snapshot; null while there is none. */
  flow: OptionsFlow | null;
  /** The length of the chart's bars. */
  barSeconds: number;
  /** `[time, DVOL close]`, ascending by time, and the seconds each row's candle lasts. */
  dvolRows: OptionsDvol['rows'];
  dvolResolution: number;
}

export const NO_OPTIONS_INPUTS: OptionsInputs = { optionsRows: [], step: 300, flow: null, barSeconds: 60, dvolRows: [], dvolResolution: 60 };
