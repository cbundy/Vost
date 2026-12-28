/**
 * Saving trade settings. Saves run one at a time and each patch is worked out from the settings as saved when its
 * turn comes, so two quick changes (two size presets, a toggle pressed twice) never undo each other.
 */
import type { TradeSettings } from '../../../../shared/trading.ts';
import { saveTradeSettings } from '../../lib/trading';
import { useTrading } from '../../state/trading';

/** What to change, given what is saved. Values are unchecked: the server refuses a bad one with its reason. */
export type SettingsPatch = (current: TradeSettings) => Partial<Record<keyof TradeSettings, unknown>>;

let queue: Promise<unknown> = Promise.resolve();

export function saveSettings(patch: SettingsPatch, save: typeof saveTradeSettings = saveTradeSettings): Promise<void> {
  const run = async (): Promise<void> => {
    const before = useTrading.getState().snapshot;
    if (!before) throw new Error('The Paper account is not loaded yet');
    const settings = await save(patch(before.settings));
    const now = useTrading.getState().snapshot ?? before;
    useTrading.getState().replace({ ...now, settings });
  };
  const result = queue.then(run);
  queue = result.catch(() => undefined);
  return result;
}
