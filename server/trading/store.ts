/**
 * The Paper account file: `paper.json` = `{ version: 1, account, orders, fills,
 * positions, settings, agentUsage? }` under the data dir. Saves are serialized and atomic
 * (temp file, then rename). A bad file is moved aside, never overwritten.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_TRADE_SETTINGS, type AgentUsage, type TradingState } from '../../shared/trading.ts';
import { canWrite } from '../fsutil.ts';
import { newState, parseSettings } from './model.ts';

export const FILE_VERSION = 1;
export const LAZY_FLUSH_MS = 60_000;

export interface TradingStore {
  /** Reads the file; a missing file is a fresh account, a bad one is moved aside. */
  load(): Promise<TradingState>;
  /** False when the data dir cannot be written (checked on load). */
  readonly writable: boolean;
  /** Writes now (serialized). Rejects when the dir cannot be written. */
  save(state: TradingState): Promise<void>;
  /** For price-only changes: written at most once a minute, the rest on `flush`. */
  saveLazy(state: TradingState): void;
  /** Writes a held lazy change. */
  flush(): Promise<void>;
}

export interface TradingStoreDeps {
  dir: string;
  now?: () => number;
  log?: (line: string) => void;
}

/** A missing or bad value means nothing was used. */
function parseAgentUsage(v: unknown): AgentUsage | undefined {
  const { day, value } = (v ?? {}) as Partial<AgentUsage>;
  return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && typeof value === 'number' && Number.isFinite(value) && value >= 0 ? { day, value } : undefined;
}

function parseFile(text: string): TradingState {
  const data = JSON.parse(text) as Partial<TradingState> & { version?: unknown };
  const { account, orders, fills, positions } = data ?? {};
  const ok =
    data?.version === FILE_VERSION &&
    Number.isFinite(account?.cash) &&
    Number.isFinite(account?.startingBalance) &&
    Number.isFinite(account?.feeRate) &&
    Array.isArray(orders) &&
    Array.isArray(fills) &&
    Array.isArray(positions);
  if (!ok) throw new Error('unexpected version or shape');
  // A setting added by a later build takes its default.
  const agentUsage = parseAgentUsage(data.agentUsage);
  return {
    account: account!,
    orders: orders!,
    fills: fills!,
    positions: positions!,
    settings: parseSettings(data.settings ?? {}, DEFAULT_TRADE_SETTINGS),
    ...(agentUsage ? { agentUsage } : {}),
  };
}

export function createTradingStore(deps: TradingStoreDeps): TradingStore {
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((line: string) => console.log(line));
  const file = path.join(deps.dir, 'paper.json');
  let writable = true;
  let queue: Promise<void> = Promise.resolve();
  let held: TradingState | null = null;
  let lastWrite = -Infinity;

  const write = (state: TradingState): Promise<void> => {
    // Every write holds the whole account, so it replaces any held older one.
    held = null;
    lastWrite = now();
    const text = JSON.stringify({ version: FILE_VERSION, ...state }, null, 2);
    const result = queue.then(async () => {
      await mkdir(deps.dir, { recursive: true });
      const tmp = `${file}.tmp-${process.pid}`;
      await writeFile(tmp, text);
      await rename(tmp, file);
    });
    queue = result.catch(() => undefined);
    return result;
  };
  const failed = (err: unknown): void => log(`[trading] save failed: ${(err as Error).message}`);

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
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
          log(`[trading] cannot read ${file}: ${(err as Error).message}`);
          // A file that is there but unreadable must not be replaced by a fresh account.
          writable = false;
        }
        return newState();
      }
      try {
        return parseFile(text);
      } catch (err) {
        const name = `paper.json.bad-${now()}`;
        try {
          await rename(file, path.join(deps.dir, name));
          log(`[trading] moved bad file to ${name} (${(err as Error).message})`);
        } catch (moveErr) {
          log(`[trading] bad paper file could not be moved aside: ${(moveErr as Error).message}`);
          writable = false;
        }
        return newState();
      }
    },
    save: write,
    saveLazy(state) {
      if (!writable) return;
      if (now() - lastWrite >= LAZY_FLUSH_MS) void write(state).catch(failed);
      else held = state;
    },
    async flush() {
      if (held && writable) await write(held).catch(failed);
      await queue;
    },
  };
}
