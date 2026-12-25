import { describe, expect, it } from 'vitest';
import { DEMO_CATALOG } from '../../../../shared/demoCatalog.ts';
import { PROVIDER_CATALOG } from '../../../../shared/providerCatalog.ts';
import { providers } from './index';

describe('provider live contract', () => {
  it('supportsLive matches startLive for every provider, and the catalog', () => {
    for (const p of providers) {
      expect(Boolean(p.supportsLive), p.id).toBe(typeof p.startLive === 'function');
    }
    for (const info of PROVIDER_CATALOG) {
      expect(typeof providers.find((p) => p.id === info.id)?.startLive === 'function', info.id).toBe(info.supportsLive);
    }
  });
});


it('seeds from the same providers as the server: the catalog, then the demo', () => {
  const shape = (p: { id: string; name: string; popularSymbols: unknown }) => [p.id, p.name, p.popularSymbols];
  expect(providers.map(shape)).toEqual([...PROVIDER_CATALOG, DEMO_CATALOG].map(shape));
});
