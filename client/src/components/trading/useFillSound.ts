import { useEffect } from 'react';
import { useTrading } from '../../state/trading';
import { newFills, playFillSound } from './fillSound';

/** Plays the chosen sound once for each snapshot that brings new fills, while the setting is on. */
export function useFillSound(): void {
  useEffect(() => {
    const due = newFills();
    due(useTrading.getState());
    return useTrading.subscribe((state) => {
      if (!due(state)) return;
      const { soundOnFill, fillSound, soundVolume } = state.snapshot!.settings;
      if (soundOnFill) playFillSound(fillSound, soundVolume);
    });
  }, []);
}
