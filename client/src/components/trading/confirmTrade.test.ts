import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_TRADE_SETTINGS, type TradeSettings } from '../../../../shared/trading.ts';
import { confirmTrade, needsConfirm, useTradeConfirm, type TradeAction } from './confirmTrade';

const settings = (over: Partial<TradeSettings>): TradeSettings => ({ ...DEFAULT_TRADE_SETTINGS, askCancels: false, askFlatten: false, askChanges: false, ...over });
const asking = (s: TradeSettings): TradeAction[] =>
  (['cancel', 'cancel-all', 'close', 'reverse', 'flatten-all', 'edit', 'reset'] as TradeAction[]).filter((a) => needsConfirm(a, s));
const question = { title: 't', text: 'x', confirmLabel: 'ok' };

beforeEach(() => useTradeConfirm.setState({ pending: null }));

describe('needsConfirm', () => {
  it('follows each setting, and always asks for a reset', () => {
    expect(asking(settings({}))).toEqual(['reset']);
    expect(asking(settings({ askCancels: true }))).toEqual(['cancel', 'cancel-all', 'reset']);
    expect(asking(settings({ askFlatten: true }))).toEqual(['close', 'reverse', 'flatten-all', 'reset']);
    expect(asking(settings({ askChanges: true }))).toEqual(['edit', 'reset']);
  });
});

describe('confirmTrade', () => {
  it('goes ahead without a question when none is needed', async () => {
    await expect(confirmTrade('cancel', settings({}), question)).resolves.toBe(true);
    expect(useTradeConfirm.getState().pending).toBeNull();
  });

  it('waits for the answer and clears the question', async () => {
    for (const yes of [true, false]) {
      const answer = confirmTrade('reset', settings({}), question);
      useTradeConfirm.getState().pending!.answer(yes);
      await expect(answer).resolves.toBe(yes);
      expect(useTradeConfirm.getState().pending).toBeNull();
    }
  });

  it('declines a question that a newer one replaces', async () => {
    const first = confirmTrade('reset', settings({}), question);
    const second = confirmTrade('reset', settings({}), question);
    await expect(first).resolves.toBe(false);
    useTradeConfirm.getState().pending!.answer(true);
    await expect(second).resolves.toBe(true);
  });
});
