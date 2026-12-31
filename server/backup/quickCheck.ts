import { Worker } from 'node:worker_threads';

/** Null when the database is sound, else what SQLite said (with its result code when it could not read it at all). */
export type QuickCheckResult = { message: string; errcode?: number } | null;

export function quickCheck(file: string): Promise<QuickCheckResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./quickCheckWorker.ts', import.meta.url), { workerData: file });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', (code) => reject(new Error(`the database check stopped (${code})`))); // ignored after a message
  });
}
