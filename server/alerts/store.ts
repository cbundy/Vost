/**
 * The alerts file: `alerts.json` = `{ version: 2, alerts }` under the data dir.
 * A version 1 file is converted on load and written as version 2 by the next
 * save. Saves are serialized and atomic (temp file, then rename). A bad file is
 * moved aside, never overwritten.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ALERT_CONDITIONS, DEFAULT_NOTIFY, LEGACY_CONDITION_KIND, type Alert, type LegacyAlertCondition } from '../../shared/alerts.ts';
import { catalogEntry } from '../../shared/providerCatalog.ts';
import { canWrite } from '../fsutil.ts';

export const FILE_VERSION = 2;
export const LAZY_FLUSH_MS = 60_000;

export interface AlertStore {
  /** Reads the file; a missing file is an empty list, a bad one is moved aside. */
  load(): Promise<Alert[]>;
  /** False when the data dir cannot be written (checked on load). */
  readonly writable: boolean;
  /** Writes now (serialized). Rejects when the dir cannot be written. */
  save(alerts: Alert[]): Promise<void>;
  /** For `lastPrice`-only changes: written at most once a minute, the rest on `flush`. */
  saveLazy(alerts: Alert[]): void;
  /** Writes a held lazy change. */
  flush(): Promise<void>;
}

export interface StoreDeps {
  dir: string;
  now?: () => number;
  log?: (line: string) => void;
}

/** A version 1 alert (one `condition` and `level`, fired once) as it is stored now; null when it cannot be converted. */
export function migrateV1(entry: unknown): Alert | null {
  if (typeof entry !== 'object' || entry === null) return null;
  const a = entry as Record<string, unknown>;
  const { id, provider, symbol, condition, level, status } = a;
  if (typeof id !== 'string' || typeof provider !== 'string' || typeof symbol !== 'string') return null;
  if (!ALERT_CONDITIONS.includes(condition as LegacyAlertCondition) || typeof level !== 'number' || !Number.isFinite(level) || level <= 0) return null;
  if (status !== 'active' && status !== 'triggered') return null;
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const alert: Alert = {
    id,
    provider,
    symbol,
    conditions: [{ kind: LEGACY_CONDITION_KIND[condition as LegacyAlertCondition], level }],
    interval: catalogEntry(provider)?.timeframes[0] ?? '1m',
    check: 'instant',
    trigger: 'once',
    expiresAt: null,
    notify: { ...DEFAULT_NOTIFY },
    note: typeof a.note === 'string' ? a.note : '',
    createdAt: num(a.createdAt) ?? 0,
    status,
    fireCount: status === 'triggered' ? 1 : 0,
    lastFiredAt: num(a.triggeredAt),
    lastPrice: num(a.lastPrice),
    lastBarTime: null,
    lastFiredBar: null,
    held: false,
    triggeredAt: num(a.triggeredAt),
    triggerPrice: num(a.triggerPrice),
  };
  if (a.telegram === 'sent' || a.telegram === 'failed' || a.telegram === 'off') alert.telegram = a.telegram;
  if (typeof a.telegramError === 'string') alert.telegramError = a.telegramError;
  return alert;
}

export function createAlertStore(deps: StoreDeps): AlertStore {
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((line: string) => console.log(line));
  const file = path.join(deps.dir, 'alerts.json');
  let writable = true;
  let queue: Promise<void> = Promise.resolve();
  let held: Alert[] | null = null;
  let lastWrite = -Infinity;

  const write = (alerts: Alert[]): Promise<void> => {
    const run = async (): Promise<void> => {
      await mkdir(deps.dir, { recursive: true });
      const tmp = `${file}.tmp-${process.pid}`;
      await writeFile(tmp, JSON.stringify({ version: FILE_VERSION, alerts }, null, 2));
      await rename(tmp, file);
      lastWrite = now();
      if (held === alerts) held = null;
    };
    const result = queue.then(run);
    queue = result.catch(() => undefined);
    return result;
  };

  return {
    get writable() {
      return writable;
    },
    async load() {
      writable = await canWrite(deps.dir);
      let text: string;
      try {
        text = await readFile(file, 'utf8');
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log(`[alerts] cannot read ${file}: ${(err as Error).message}`);
        return [];
      }
      try {
        const data = JSON.parse(text) as { version?: unknown; alerts?: unknown };
        if ((data?.version !== 1 && data?.version !== FILE_VERSION) || !Array.isArray(data.alerts)) throw new Error('unexpected version or shape');
        if (data.version === FILE_VERSION) return data.alerts as Alert[];
        return data.alerts.flatMap((entry: unknown) => {
          const alert = migrateV1(entry);
          if (alert) return [alert];
          log(`[alerts] dropped an alert that could not be converted (id ${String((entry as { id?: unknown } | null)?.id)})`);
          return [];
        });
      } catch (err) {
        const name = `alerts.json.bad-${now()}`;
        try {
          await rename(file, path.join(deps.dir, name));
          log(`[alerts] moved bad file to ${name} (${(err as Error).message})`);
        } catch (moveErr) {
          log(`[alerts] bad alerts file could not be moved aside: ${(moveErr as Error).message}`);
          writable = false;
        }
        return [];
      }
    },
    save: write,
    saveLazy(alerts) {
      if (!writable) return;
      held = alerts;
      if (now() - lastWrite >= LAZY_FLUSH_MS) void write(alerts).catch((err) => log(`[alerts] save failed: ${(err as Error).message}`));
    },
    async flush() {
      if (held && writable) await write(held).catch((err) => log(`[alerts] save failed: ${(err as Error).message}`));
      await queue;
    },
  };
}
