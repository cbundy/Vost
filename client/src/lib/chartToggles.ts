/** The chart's on/off settings, shown on Settings > Charts and in the command palette. */
import type { AppState } from '../state/store';

export type ChartToggleState = Pick<AppState, 'barCountdown' | 'highLowLabels' | 'setBarCountdown' | 'setHighLowLabels'>;

export const CHART_TOGGLES = [
  {
    key: 'barCountdown',
    label: 'Countdown to bar close',
    hint: 'Shows the time left in the current bar under the last price.',
    keywords: ['Bar countdown', 'Charts'],
    set: (s: ChartToggleState, on: boolean) => s.setBarCountdown(on),
  },
  {
    key: 'highLowLabels',
    label: 'High and low price labels',
    hint: 'Shows the highest and lowest price of the bars on screen on the price scale.',
    keywords: ['Charts'],
    set: (s: ChartToggleState, on: boolean) => s.setHighLowLabels(on),
  },
] as const;
