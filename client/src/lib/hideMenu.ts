/** The rail's eye: it hides the indicators on the price chart and/or every drawing. */
import { isSubPaneKind, type IndicatorSpec } from './indicatorCompute';
import type { PineRunState } from '../state/chart';

/** What a plain click on the eye hides: the last choice picked in its menu. */
export type HideTarget = 'indicators' | 'drawings';

export interface HideFlags {
  /** The indicators on the price chart are not drawn. */
  indicatorsHidden: boolean;
  /** No drawing is drawn. */
  drawingsHidden: boolean;
}

export type EyeFlags = HideFlags & { target: HideTarget };

export const HIDE_CHOICES: readonly { target: HideTarget; label: string }[] = [
  { target: 'indicators', label: 'Hide onchart indicators' },
  { target: 'drawings', label: 'Hide all drawings' },
];

const flagOf = (target: HideTarget): keyof HideFlags => (target === 'indicators' ? 'indicatorsHidden' : 'drawingsHidden');

/** Whether a choice of the menu is on. */
export const isHiding = (flags: HideFlags, target: HideTarget): boolean => flags[flagOf(target)];

export interface EyeState {
  pressed: boolean;
  /** Struck through at rest, open while something is hidden. */
  icon: 'eye' | 'eyeOff';
  tip: string;
  /** The accessible name: what a click does at rest, whatever the state (which `aria-pressed` carries). */
  label: string;
}

export function eyeState({ indicatorsHidden, drawingsHidden, target }: EyeFlags): EyeState {
  const label = HIDE_CHOICES.find((c) => c.target === target)!.label;
  if (!indicatorsHidden && !drawingsHidden) return { pressed: false, icon: 'eyeOff', tip: label, label };
  const what = indicatorsHidden && drawingsHidden ? 'onchart indicators and drawings' : indicatorsHidden ? 'onchart indicators' : 'all drawings';
  return { pressed: true, icon: 'eye', tip: `Show ${what}`, label };
}

/** A click on the eye: with anything hidden everything shows again, else the target is hidden. */
export function eyeClick({ indicatorsHidden, drawingsHidden, target }: EyeFlags): HideFlags {
  const rest = { indicatorsHidden: false, drawingsHidden: false };
  return indicatorsHidden || drawingsHidden ? rest : { ...rest, [flagOf(target)]: true };
}

/** A row of the eye's menu: its hide toggles and becomes the eye's target. */
export function pickHide({ indicatorsHidden, drawingsHidden }: HideFlags, target: HideTarget): EyeFlags {
  const flags = { indicatorsHidden, drawingsHidden };
  return { ...flags, [flagOf(target)]: !isHiding(flags, target), target };
}

/**
 * Whether an indicator draws nothing in a pane of its own: a built-in kind that is not a sub-pane kind, or a Pine script
 * none of whose plots go to a separate pane (a script with no result yet has none).
 */
export function onChartIndicator(spec: Pick<IndicatorSpec, 'kind'>, run: PineRunState | undefined): boolean {
  if (spec.kind === 'pine') return !run?.result?.plots.some((p) => p.pane === 'separate');
  return !isSubPaneKind(spec.kind);
}
