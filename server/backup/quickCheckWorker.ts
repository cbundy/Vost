/** Runs `PRAGMA quick_check` on the database named in `workerData`, off the server's thread: a large file takes long. */
import { DatabaseSync } from 'node:sqlite';
import { parentPort, workerData } from 'node:worker_threads';
import type { QuickCheckResult } from './quickCheck.ts';

let result: QuickCheckResult = null;
try {
  const db = new DatabaseSync(workerData as string, { readOnly: true });
  try {
    const row = db.prepare('PRAGMA quick_check').get() as { quick_check: string };
    if (row.quick_check !== 'ok') result = { message: row.quick_check };
  } finally {
    db.close();
  }
} catch (err) {
  result = { message: (err as Error).message, errcode: (err as { errcode?: number }).errcode };
}
parentPort?.postMessage(result);
