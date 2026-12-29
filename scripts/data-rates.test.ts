import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HEARTBEAT_MS } from '../server/live/route.ts';
import { SWEEP_MS } from '../server/candles/recorder.ts';
import { DEFAULT_POLL_SECONDS } from '../server/live/priceWatch.ts';
import { SYMBOL_CACHE_MS } from '../server/providers/symbolCache.ts';
import { QUOTE_MIN_AGE_MS } from '../client/src/lib/quotes.ts';
import { PERP_STATS_CACHE_MS } from '../server/providers/perpStatsCache.ts';
import { OPTIONS_RECORD_MS } from '../server/options/recorder.ts';

// These client modules pull in the browser provider registry, so their constants are read from source.
const fromSource = (file: string, name: string): number => Number(new RegExp(`export const ${name} = ([\\d_]+);`).exec(readFileSync(file, 'utf8'))?.[1].replace(/_/g, ''));
const TICK_MS = fromSource('client/src/state/quotes.ts', 'TICK_MS');
const PERP_STATS_POLL_MS = fromSource('client/src/components/usePerpStats.ts', 'PERP_STATS_POLL_MS');

const guide = readFileSync('docs/guide/data.md', 'utf8');
const start = guide.indexOf('## How often data updates');
const section = guide.slice(start, guide.indexOf('\n## ', start + 1));

describe('guide: How often data updates', () => {
  it('has the section', () => expect(start).toBeGreaterThan(-1));
  it.each([
    ['HEARTBEAT_MS', `${HEARTBEAT_MS / 1000} s`],
    ['TICK_MS', `${TICK_MS / 1000} s`],
    ['QUOTE_MIN_AGE_MS', `${QUOTE_MIN_AGE_MS / 1000} s`],
    ['SWEEP_MS', `${SWEEP_MS / 60_000} minutes`],
    ['DEFAULT_POLL_SECONDS', `(${DEFAULT_POLL_SECONDS} by default)`],
    ['SYMBOL_CACHE_MS', `${SYMBOL_CACHE_MS / 3_600_000} hours`],
    ['PERP_STATS_POLL_MS', `every ${PERP_STATS_POLL_MS / 1000} s`],
    ['PERP_STATS_CACHE_MS', `cached for ${PERP_STATS_CACHE_MS / 1000} s`],
    ['OPTIONS_RECORD_MS', `every ${OPTIONS_RECORD_MS / 60_000} minutes`],
  ])('states %s as "%s"', (_name, text) => {
    expect(section).toContain(text);
  });
});
