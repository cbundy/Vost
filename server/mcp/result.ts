/** Cuts a job result down to what a model can read. */
import { isRecord } from './args.ts';

/** Per-bar series of a job result: never returned, they are candles or as long as the candles. */
const SERIES_KEYS = new Set(['candles', 'bars', 'equity', 'buyHold', 'signals']);
/** Items kept of any list (a trade list, optimizer rows: these come best first), tried in turn until the result fits. */
const LIST_CAPS = [20, 5, 1];
const MAX_RESULT_CHARS = 40_000;
const MAX_TEXT_CHARS = 500;
const MAX_NOTES = 20;

function prune(value: unknown, cap: number, path: string, notes: string[]): unknown {
  if (typeof value === 'string') return value.length > MAX_TEXT_CHARS ? `${value.slice(0, MAX_TEXT_CHARS)}… (${value.length} characters)` : value;
  if (Array.isArray(value)) {
    if (value.length > cap) notes.push(`${path}: first ${cap} of ${value.length}`);
    return value.slice(0, cap).map((v, i) => prune(v, cap, `${path}[${i}]`, notes));
  }
  if (!isRecord(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    if (SERIES_KEYS.has(key) && Array.isArray(v)) notes.push(`${path}.${key}: ${v.length} entries left out`);
    else out[key] = prune(v, cap, `${path}.${key}`, notes);
  }
  return out;
}

/** A job result small enough for a model to read: metrics stay, per-bar series go, long lists are cut. */
export function boundResult(result: unknown): { result?: unknown; shortened?: string[] } {
  for (const cap of LIST_CAPS) {
    const notes: string[] = [];
    const bounded = prune(result, cap, 'result', notes);
    if (JSON.stringify(bounded).length > MAX_RESULT_CHARS) continue;
    if (notes.length === 0) return { result: bounded };
    const more = notes.length - MAX_NOTES;
    return { result: bounded, shortened: more > 0 ? [...notes.slice(0, MAX_NOTES), `and ${more} more`] : notes };
  }
  return { shortened: ['result: too large to return; open it in Vost'] };
}
