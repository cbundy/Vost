import { describe, expect, it } from 'vitest';
import { eyeClick, eyeState, HIDE_CHOICES, onChartIndicator, pickHide, type EyeFlags } from './hideMenu';
import type { PineRunState } from '../state/chart';

const eye = (patch: Partial<EyeFlags> = {}): EyeFlags => ({ indicatorsHidden: false, drawingsHidden: false, target: 'indicators', ...patch });
const run = (...panes: ('overlay' | 'separate')[]): PineRunState => ({ running: false, result: { plots: panes.map((pane) => ({ pane })) } }) as unknown as PineRunState;

describe('the eye', () => {
  it('rests struck through and not pressed, naming its target', () => {
    expect(eyeState(eye())).toEqual({ pressed: false, icon: 'eyeOff', tip: 'Hide onchart indicators', label: 'Hide onchart indicators' });
    expect(eyeState(eye({ target: 'drawings' }))).toEqual({ pressed: false, icon: 'eyeOff', tip: 'Hide all drawings', label: 'Hide all drawings' });
  });

  it('is pressed and open while anything is hidden, saying what a click shows and keeping its name', () => {
    expect(eyeState(eye({ indicatorsHidden: true }))).toEqual({ pressed: true, icon: 'eye', tip: 'Show onchart indicators', label: 'Hide onchart indicators' });
    expect(eyeState(eye({ drawingsHidden: true }))).toEqual({ pressed: true, icon: 'eye', tip: 'Show all drawings', label: 'Hide onchart indicators' });
    expect(eyeState(eye({ indicatorsHidden: true, drawingsHidden: true, target: 'drawings' }))).toEqual({
      pressed: true,
      icon: 'eye',
      tip: 'Show onchart indicators and drawings',
      label: 'Hide all drawings',
    });
  });

  it('hides only its target on a click at rest', () => {
    expect(eyeClick(eye())).toEqual({ indicatorsHidden: true, drawingsHidden: false });
    expect(eyeClick(eye({ target: 'drawings' }))).toEqual({ indicatorsHidden: false, drawingsHidden: true });
  });

  it('shows everything on a click while pressed', () => {
    const none = { indicatorsHidden: false, drawingsHidden: false };
    expect(eyeClick(eye({ indicatorsHidden: true }))).toEqual(none);
    expect(eyeClick(eye({ drawingsHidden: true }))).toEqual(none);
    expect(eyeClick(eye({ indicatorsHidden: true, drawingsHidden: true, target: 'drawings' }))).toEqual(none);
  });

  it('toggles the hide of a picked row and makes it the target, leaving the other', () => {
    expect(HIDE_CHOICES.map((c) => c.label)).toEqual(['Hide onchart indicators', 'Hide all drawings']);
    expect(pickHide(eye(), 'drawings')).toEqual(eye({ drawingsHidden: true, target: 'drawings' }));
    expect(pickHide(eye({ indicatorsHidden: true, drawingsHidden: true, target: 'drawings' }), 'indicators')).toEqual(eye({ drawingsHidden: true }));
  });
});

describe('on-chart indicators', () => {
  it('are the built-in kinds with no pane of their own', () => {
    for (const kind of ['ema', 'sma', 'bb', 'volume'] as const) expect(onChartIndicator({ kind }, undefined), kind).toBe(true);
    for (const kind of ['rsi', 'macd'] as const) expect(onChartIndicator({ kind }, undefined), kind).toBe(false);
  });

  it('are the Pine scripts with no plot in a pane of its own', () => {
    expect(onChartIndicator({ kind: 'pine' }, run('overlay', 'overlay'))).toBe(true);
    expect(onChartIndicator({ kind: 'pine' }, run('overlay', 'separate'))).toBe(false);
    expect(onChartIndicator({ kind: 'pine' }, run())).toBe(true);
    expect(onChartIndicator({ kind: 'pine' }, undefined)).toBe(true);
  });
});
