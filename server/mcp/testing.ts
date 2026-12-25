/** Test helpers: tool dependencies over a fake fetch and in-memory stores. Not imported by server code. */
import type { Alert } from '../../shared/alerts.ts';
import type { StatusResponse } from '../../shared/status.ts';
import { createApiDeps } from '../api.ts';
import type { JobSummary } from '../jobs/jobs.ts';
import { fakeFetch } from '../providers/testing.ts';
import type { ToolDeps } from './tools.ts';

export interface FakeWorld {
  upstream: (url: URL) => unknown;
  alerts: Alert[];
  settings: Record<string, unknown>;
  jobs: Array<JobSummary & { result?: unknown }>;
}

export const fakeStatus: StatusResponse = { server: { state: 'ok', version: '9.9.9', uptimeSeconds: 5 }, intervalSeconds: 0, checks: [] };

export function fakeToolDeps(): { deps: ToolDeps; world: FakeWorld; urls: string[] } {
  const world: FakeWorld = {
    upstream: () => {
      throw new Error('unexpected upstream call');
    },
    alerts: [],
    settings: {},
    jobs: [],
  };
  const fake = fakeFetch((u) => world.upstream(u));
  const deps: ToolDeps = {
    api: createApiDeps({ fetch: fake.fetch }),
    alerts: { list: () => world.alerts },
    settings: { get: async (name) => world.settings[name] },
    status: { response: () => fakeStatus },
    jobs: {
      list: () => world.jobs.map(({ result: _result, ...summary }) => summary),
      get: async (id) => world.jobs.find((j) => j.id === id),
    },
  };
  return { deps, world, urls: fake.urls };
}

/** A Binance kline for the fake upstream, opening at `ms`. */
export const kline = (ms: number): unknown[] => [ms, '1', '3', '0.5', '2', '9'];
