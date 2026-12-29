/** Test helpers: tool dependencies over a fake fetch and in-memory stores. Not imported by server code. */
import type { Alert } from '../../shared/alerts.ts';
import { editAlert, newAlert, parseAlertEdit, parseAlertInput } from '../alerts/model.ts';
import type { StatusResponse } from '../../shared/status.ts';
import { createApiDeps } from '../api.ts';
import type { CreateResult, JobInput, JobSummary } from '../jobs/jobs.ts';
import { adapters } from '../providers/index.ts';
import { fakeFetch } from '../providers/testing.ts';
import type { ProviderAdapter } from '../providers/types.ts';
import { tradingOver, type TradingService } from '../trading/index.ts';
import { newState } from '../trading/model.ts';
import type { ToolDeps } from './tools.ts';

export interface FakeWorld {
  upstream: (url: URL) => unknown;
  alerts: Alert[];
  settings: Record<string, unknown>;
  /** False: the settings folder cannot be written. */
  settingsWritable: boolean;
  /** Set to make every settings write fail. */
  settingsSaveError?: string;
  /** The settings changes the tools reported. */
  changes: Array<{ name: string; writer: string | null }>;
  jobs: Array<JobSummary & { result?: unknown }>;
  /** What was asked of `jobs.create`. */
  created: JobInput[];
  /** Set to make `jobs.create` refuse. */
  refuseJobs?: CreateResult & { ok: false };
  /** Called for each created job, to end it at once or later. */
  onJob?: (id: string) => void;
  listeners: Set<(summary: JobSummary) => void>;
  /** Changes a job and tells the subscribers, as the job manager does. */
  updateJob(id: string, patch: Partial<JobSummary> & { result?: unknown }): void;
  /** False: the alert store cannot be written. */
  writable: boolean;
  /** Set to make every alert change fail to save. */
  saveError?: string;
  /** The Paper account's clock, unix ms. */
  now: number;
  /** The latest price of each Binance symbol the Paper account can fetch. */
  prices: Record<string, number>;
  /** False: the Paper account file cannot be written. */
  paperWritable: boolean;
  /** Set to make every Paper account save fail. */
  paperSaveError?: string;
}

export const fakeStatus: StatusResponse = { server: { state: 'ok', version: '9.9.9', uptimeSeconds: 5 }, intervalSeconds: 0, checks: [] };

export function fakeToolDeps(): { deps: ToolDeps; world: FakeWorld; urls: string[]; paper: TradingService } {
  const world: FakeWorld = {
    upstream: () => {
      throw new Error('unexpected upstream call');
    },
    alerts: [],
    settings: {},
    settingsWritable: true,
    changes: [],
    jobs: [],
    created: [],
    listeners: new Set(),
    updateJob(id, patch) {
      const job = world.jobs.find((j) => j.id === id)!;
      Object.assign(job, patch);
      const { result: _result, ...summary } = job;
      for (const listener of [...world.listeners]) listener(summary);
    },
    writable: true,
    now: Date.UTC(2026, 0, 5, 12),
    prices: {},
    paperWritable: true,
  };
  // The real service and engine; only its prices, clock and file are fakes.
  const priced: ProviderAdapter = {
    ...adapters.get('binance')!,
    history: async (_ctx, { symbol }) => {
      const close = world.prices[symbol];
      return close === undefined ? [] : [{ time: world.now / 1000, open: close, high: close, low: close, close, volume: 1 }];
    },
  };
  const paper = tradingOver(
    { dataDir: 'unused', relay: { subscribe: () => ({ unsubscribe: () => undefined }) } as never, adapters: new Map([['binance', priced]]), now: () => world.now, log: () => undefined },
    {
      get writable() {
        return world.paperWritable;
      },
      load: async () => newState(),
      save: async () => {
        if (world.paperSaveError) throw new Error(world.paperSaveError);
      },
      saveLazy: () => undefined,
      flush: async () => undefined,
    },
    newState(),
  );
  const fake = fakeFetch((u) => world.upstream(u));
  const save = (alerts: Alert[]): void => {
    if (world.saveError) throw Object.assign(new Error(world.saveError), { name: 'StoreError' });
    world.alerts = alerts;
  };
  let alertIds = 0;
  const deps: ToolDeps = {
    trading: paper.service,
    api: createApiDeps({ fetch: fake.fetch }),
    // The service's own validation (`model.ts`) over `world.alerts`.
    alerts: {
      list: () => world.alerts,
      get writable() {
        return world.writable;
      },
      async create(body) {
        const alert = newAlert(parseAlertInput(body, world.alerts.length), `alert-${++alertIds}`, 1);
        save([...world.alerts, alert]);
        return alert;
      },
      async edit(id, body) {
        const edit = parseAlertEdit(body);
        const before = world.alerts.find((a) => a.id === id);
        if (!before) return null;
        const after = editAlert(before, edit, 1);
        save(world.alerts.map((a) => (a.id === id ? after : a)));
        return after;
      },
      async remove(id) {
        if (!world.alerts.some((a) => a.id === id)) return false;
        save(world.alerts.filter((a) => a.id !== id));
        return true;
      },
    },
    // Like the store: the document is copied in and out, and nothing is written when `fn` gives undefined or throws.
    settings: {
      get: async (name) => structuredClone(world.settings[name]),
      update: async (name, fn) => {
        const next = fn(structuredClone(world.settings[name]));
        if (next === undefined) return false;
        if (world.settingsSaveError) throw new Error(world.settingsSaveError);
        world.settings[name] = structuredClone(next);
        return true;
      },
      get writable() {
        return Promise.resolve(world.settingsWritable);
      },
    },
    settingsChanges: { emit: (name, writer) => void world.changes.push({ name, writer }) },
    status: { response: () => fakeStatus },
    jobs: {
      list: () => world.jobs.map(({ result: _result, ...summary }) => summary),
      get: async (id) => {
        const job = world.jobs.find((j) => j.id === id);
        return job && { ...job };
      },
      create: async (input) => {
        if (world.refuseJobs) return world.refuseJobs;
        world.created.push(input);
        const summary: JobSummary = { id: `job-${world.created.length}`, kind: 'run', scope: String(input.scope), state: 'running', progress: 0, created: 1 };
        world.jobs.push({ ...summary });
        world.onJob?.(summary.id);
        return { ok: true, summary };
      },
      subscribe: (listener) => {
        world.listeners.add(listener);
        return () => void world.listeners.delete(listener);
      },
    },
  };
  return { deps, world, urls: fake.urls, paper: paper.service };
}

/** A Binance kline for the fake upstream, opening at `ms`. */
export const kline = (ms: number): unknown[] => [ms, '1', '3', '0.5', '2', '9'];
