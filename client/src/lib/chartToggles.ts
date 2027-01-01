/** The chart's on/off settings, shown on Settings > Charts and in the command palette. */
import type { AppState } from '../state/store';

export type ChartToggleState = Pick<
  AppState,
  'barCountdown' | 'highLowLabels' | 'drawByHoldingIntro' | 'setBarCountdown' | 'setHighLowLabels' | 'setDrawByHoldingIntro'
>;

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
  {
    key: 'drawByHoldingIntro',
    label: 'Show Draw by holding at start',
    hint: 'Opens the Draw by holding box each time Vost opens.',
    keywords: ['Charts', 'Drawing'],
    set: (s: ChartToggleState, on: boolean) => s.setDrawByHoldingIntro(on),
  },
] as const;
