/** Pins the MCP server's copy of the built-in strategies and backtest defaults (the server cannot import `client/`). */
import { expect, it } from 'vitest';
import { CONFIG_DEFAULTS, STRATEGY_CATALOG } from '../../../../server/mcp/strategies.ts';
import { strategies } from './strategies';
import { defaultBacktestConfig } from './types';

it('copies the client registry, without custom JavaScript and composed', () => {
  const pick = (s: { id: string; name: string; description: string; params: Array<object> }) => ({
    id: s.id,
    name: s.name,
    params: s.params.map((p) => {
      const { key, type, default: fallback, min, max, options } = p as Record<string, unknown>;
      return { key, type, default: fallback, min, max, options };
    }),
  });
  const client = strategies.filter((s) => s.id !== 'custom' && s.id !== 'composed');
  const byId = <T extends { id: string }>(list: T[]) => [...list].sort((a, b) => a.id.localeCompare(b.id));
  expect(byId(STRATEGY_CATALOG.map(pick))).toStrictEqual(byId(client.map(pick)));
  for (const s of client.filter((c) => c.id !== 'pine')) expect(STRATEGY_CATALOG.find((e) => e.id === s.id)!.description).toBe(s.description.replaceAll('\u2014', '-'));
});

it('copies the backtest defaults', () => {
  const { strategyId: _id, params: _params, ...rest } = defaultBacktestConfig();
  expect(CONFIG_DEFAULTS).toStrictEqual(rest);
});
