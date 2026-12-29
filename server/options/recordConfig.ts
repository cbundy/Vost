/**
 * `VOST_OPTIONS_RECORD` and `VOST_OPTIONS_RECORD_DAYS`: whether the server
 * records the options history and how long it keeps it. Read once at start.
 */
import { OPTIONS_CURRENCIES } from '../../shared/options.ts';
import { OPTIONS_RECORD_MS } from './recorder.ts';

export const DEFAULT_RECORD_DAYS = 30;

export interface OptionsRecordConfig {
  /** False for `VOST_OPTIONS_RECORD=off`. */
  on: boolean;
  days: number;
}

export function readOptionsRecordConfig(env: Record<string, string | undefined>, warn: (line: string) => void): OptionsRecordConfig {
  let days = DEFAULT_RECORD_DAYS;
  const raw = env.VOST_OPTIONS_RECORD_DAYS?.trim();
  if (raw) {
    const n = /^\d+$/.test(raw) ? Number(raw) : NaN;
    if (Number.isSafeInteger(n) && n >= 1) days = n;
    else warn(`[options-recorder] VOST_OPTIONS_RECORD_DAYS "${raw}" is not an integer of at least 1; using ${DEFAULT_RECORD_DAYS}`);
  }
  return { on: env.VOST_OPTIONS_RECORD?.trim().toLowerCase() !== 'off', days };
}

/** The one start line. */
export function describeOptionsRecord(config: OptionsRecordConfig, store: { on: boolean; file: string }): string {
  if (!config.on) return '[options-recorder] off (VOST_OPTIONS_RECORD=off)';
  if (!store.on) return '[options-recorder] off: options history store off';
  return `[options-recorder] on: ${OPTIONS_CURRENCIES.join(', ')} every ${OPTIONS_RECORD_MS / 60_000} minutes, kept ${config.days} days (${store.file})`;
}
