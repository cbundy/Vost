/** A data folder as a running server leaves it, for the backup tests. */
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Candle } from '../../shared/market.ts';
import { openCandleStore, type Series } from '../candles/store.ts';
import { openOptionsHistoryStore } from '../options/historyStore.ts';
import { packTar, type TarSource } from './tar.ts';

export const SERIES: Series = { provider: 'binance', symbol: 'BTCUSDT', timeframe: '1h' };
export const CANDLE: Candle = { time: 3600, open: 1, high: 2, low: 0.5, close: 1.5, volume: 3 };
export const OPTIONS_ROW = { time: 300, spot: 95_000, total: 1, above: 7, below: -6, strikes: [[90_000, -6]] as Array<[number, number]>, atmIv: 0.5, rr25: -0.1 };

export const tempDir = (name: string): Promise<string> => mkdtemp(path.join(tmpdir(), `vost-backup-${name}-`));

export async function write(dir: string, name: string, text: string): Promise<void> {
  await mkdir(path.dirname(path.join(dir, name)), { recursive: true });
  await writeFile(path.join(dir, name), text);
}

/** Open stores holding one row each, still only in their write-ahead logs. */
export async function openDatabases(dir: string) {
  const candles = await openCandleStore({ dir, log: () => undefined });
  const optionsHistory = await openOptionsHistoryStore({ dir, log: () => undefined });
  candles.upsert(SERIES, [CANDLE]);
  optionsHistory.upsert('BTC', OPTIONS_ROW);
  return { candles, optionsHistory };
}

export const manifest = (over: Record<string, unknown> = {}): string =>
  JSON.stringify({ format: 1, app: 'vost', version: '1.2.3', created: '2026-01-02T03:04:05.000Z', files: 1, bytes: 2, ...over });

export const tarOf = (files: Array<[name: string, content: string | Buffer]>): AsyncGenerator<Buffer> =>
  packTar(files.map(([name, content]): TarSource => ({ name, size: Buffer.byteLength(content), body: [Buffer.from(content)] })));

export async function bytesOf(source: AsyncIterable<Buffer>): Promise<Buffer> {
  const parts: Buffer[] = [];
  for await (const part of source) parts.push(part);
  return Buffer.concat(parts);
}
