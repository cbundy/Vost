import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_TRADE_SETTINGS, type TradeSettings } from '../../../../shared/trading.ts';
import { newState, parseSettings } from '../../../../server/trading/model.ts';
import { useTrading } from '../../state/trading';
import { saveSettings } from './settingsSave';

/** A server that checks and keeps the settings as the real one does, answering a turn later. */
let stored: TradeSettings;
const server = async (patch: object): Promise<TradeSettings> => {
  await new Promise((r) => setTimeout(r, 1));
  stored = parseSettings(patch, stored);
  return stored;
};
const shown = () => useTrading.getState().snapshot!.settings;

beforeEach(() => {
  stored = DEFAULT_TRADE_SETTINGS;
  useTrading.setState({ snapshot: { ...newState(), writable: true } });
});

describe('saveSettings', () => {
  it('saves and shows the saved values', async () => {
    await saveSettings(() => ({ askCancels: true }), server);
    expect(shown().askCancels).toBe(true);
    expect(stored.askCancels).toBe(true);
  });

  it('works each patch out from what the one before saved', async () => {
    const preset = (i: number, v: number) => saveSettings((s) => ({ sizePresets: s.sizePresets.map((old, j) => (j === i ? v : old)) }), server);
    await Promise.all([preset(0, 10), preset(1, 20), saveSettings((s) => ({ askNewOrders: !s.askNewOrders }), server), saveSettings((s) => ({ askNewOrders: !s.askNewOrders }), server)]);
    expect(stored.sizePresets).toEqual([10, 20, 100, 250]);
    expect(stored.askNewOrders).toBe(true);
    expect(shown()).toEqual(stored);
  });

  it('rejects with the reason of a refused value, keeps the saved one and goes on', async () => {
    const bad = saveSettings(() => ({ slippageCapPct: 500 }), server);
    const good = saveSettings(() => ({ slippageCapPct: 2 }), server);
    await expect(bad).rejects.toThrow('slippageCapPct must be a percentage');
    await good;
    expect(shown().slippageCapPct).toBe(2);
  });
});
