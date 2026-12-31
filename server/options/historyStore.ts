/**
 * The options history store: `options-history.sqlite` under the data dir
 * (`node:sqlite`, WAL), one row per currency and recording time. Deribit has no
 * history, so these rows cannot be fetched again: a file that is broken, from
 * another schema version or not writable is left as it is and turns the store
 * off (every call a no-op); it never stops the server.
 */
import { DatabaseSync, backup } from 'node:sqlite';
import { mkdir } from 'node:fs/promises';
import { statSync } from 'node:fs';
import path from 'node:path';
import { OPTIONS_CURRENCIES, type OptionsCurrency, type OptionsHistoryRow } from '../../shared/options.ts';
import { canWrite } from '../fsutil.ts';

export const SCHEMA_VERSION = 1;
export const FILE_NAME = 'options-history.sqlite';

export interface OptionsHistoryStats {
  on: boolean;
  rows: number;
  bytes: number;
}

export interface OptionsHistoryStore {
  readonly on: boolean;
  readonly file: string;
  /** Writes the row of `(currency, row.time)`, replacing the one already there. */
  upsert(currency: OptionsCurrency, row: OptionsHistoryRow): void;
  /**
   * At most `limit` rows with `from <= time <= to`, ascending. Of each `step` seconds
   * (counted from the unix epoch) only the last row in the range is kept.
   */
  range(currency: OptionsCurrency, from: number, to: number, step: number, limit: number): OptionsHistoryRow[];
  /** The oldest recorded time of the currency, or null. */
  oldest(currency: OptionsCurrency): number | null;
  /** Deletes the rows older than `olderThan`. */
  prune(olderThan: number): void;
  stats(): OptionsHistoryStats;
  /** Writes a consistent copy of the open database to `target` without stopping the server; false when the store is off. */
  snapshot(target: string): Promise<boolean>;
  close(): void;
}

export interface OptionsHistoryStoreDeps {
  dir: string;
  log?: (line: string) => void;
}

// A rowid table: a row is a few KB, which a WITHOUT ROWID table would spill into overflow pages.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS history (
  currency TEXT NOT NULL, time INTEGER NOT NULL,
  spot REAL NOT NULL, total REAL NOT NULL, above REAL NOT NULL, below REAL NOT NULL, strikes TEXT NOT NULL,
  atm_iv REAL, rr25 REAL,
  PRIMARY KEY (currency, time)
);
`;

/**
 * Columns a file of this version may lack, added in place. They are nullable and the version stays, so no row is lost
 * and an older server, which names its columns, still reads and writes the file.
 */
const ADDED_COLUMNS = ['atm_iv', 'rr25'];

function addMissingColumns(db: DatabaseSync): void {
  const present = new Set((db.prepare('PRAGMA table_info(history)').all() as Array<{ name: string }>).map((c) => c.name));
  for (const column of ADDED_COLUMNS) if (!present.has(column)) db.exec(`ALTER TABLE history ADD COLUMN ${column} REAL`);
}

const figure = (value: unknown): number | null => (value === null ? null : Number(value));

function offStore(file: string): OptionsHistoryStore {
  return {
    on: false,
    file,
    upsert() {},
    range: () => [],
    oldest: () => null,
    prune() {},
    stats: () => ({ on: false, rows: 0, bytes: 0 }),
    snapshot: async () => false,
    close() {},
  };
}

/** Opens the file, creating it at `SCHEMA_VERSION`; throws when it is corrupt, from another version or read-only. */
function openDb(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  try {
    const version = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
    const tables = (db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table'").get() as { n: number }).n;
    // Checked before anything is written, so another version's file stays as it was.
    if (!(version === 0 && tables === 0) && version !== SCHEMA_VERSION) {
      throw new Error(`schema version ${version}, expected ${SCHEMA_VERSION}`);
    }
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA synchronous = NORMAL');
    db.exec(SCHEMA);
    addMissingColumns(db);
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`); // a write: a read-only file fails here, not at the first tick
    return db;
  } catch (err) {
    try {
      db.close();
    } catch {
      /* already unusable */
    }
    throw err;
  }
}

function openStore(file: string): OptionsHistoryStore {
  const db = openDb(file);
  const insert = db.prepare('INSERT OR REPLACE INTO history (currency, time, spot, total, above, below, strikes, atm_iv, rr25) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  // The CAST keeps the bucket an integer division: node:sqlite may bind a number as a float.
  const select = db.prepare(
    'SELECT time, spot, total, above, below, strikes, atm_iv, rr25 FROM history WHERE currency = ? AND time IN ' +
      '(SELECT max(time) FROM history WHERE currency = ? AND time >= ? AND time <= ? GROUP BY time / CAST(? AS INTEGER)) ' +
      'ORDER BY time ASC LIMIT ?',
  );
  const oldest = db.prepare('SELECT min(time) AS time FROM history WHERE currency = ?');
  const remove = db.prepare('DELETE FROM history WHERE currency = ? AND time < ?');
  let open = true;

  return {
    on: true,
    file,
    upsert(currency, r) {
      if (!open) return;
      insert.run(currency, r.time, r.spot, r.total, r.above, r.below, JSON.stringify(r.strikes), r.atmIv, r.rr25);
    },
    range(currency, from, to, step, limit) {
      if (!open) return [];
      return (select.all(currency, currency, from, to, step, limit) as Record<string, unknown>[]).map((r) => ({
        time: Number(r.time),
        spot: Number(r.spot),
        total: Number(r.total),
        above: Number(r.above),
        below: Number(r.below),
        strikes: JSON.parse(String(r.strikes)) as Array<[number, number]>,
        atmIv: figure(r.atm_iv),
        rr25: figure(r.rr25),
      }));
    },
    oldest(currency) {
      if (!open) return null;
      const { time } = oldest.get(currency) as { time: number | null };
      return time === null ? null : Number(time);
    },
    prune(olderThan) {
      if (!open) return;
      for (const currency of OPTIONS_CURRENCIES) remove.run(currency, olderThan); // per currency, so the key's index is used
    },
    stats() {
      if (!open) return { on: false, rows: 0, bytes: 0 };
      const { n } = db.prepare('SELECT count(*) AS n FROM history').get() as { n: number };
      let bytes = 0;
      for (const suffix of ['', '-wal']) {
        try {
          bytes += statSync(file + suffix).size;
        } catch {
          /* no such file */
        }
      }
      return { on: true, rows: Number(n), bytes };
    },
    async snapshot(target) {
      if (!open) return false;
      await backup(db, target, { rate: 1000 }); // pages a step, so other work runs in between
      return true;
    },
    close() {
      if (!open) return;
      open = false;
      try {
        db.close();
      } catch {
        /* a failing disk */
      }
    },
  };
}

export async function openOptionsHistoryStore(deps: OptionsHistoryStoreDeps): Promise<OptionsHistoryStore> {
  const log = deps.log ?? ((line: string) => console.log(line));
  const file = path.join(deps.dir, FILE_NAME);
  const fail = (why: string): OptionsHistoryStore => {
    log(`[options-history] store off: ${why}`);
    return offStore(file);
  };

  if (!(await canWrite(deps.dir))) return fail(`${deps.dir} cannot be written`);
  try {
    await mkdir(deps.dir, { recursive: true });
    return openStore(file);
  } catch (err) {
    return fail(`${file}: ${(err as Error).message}`);
  }
}
