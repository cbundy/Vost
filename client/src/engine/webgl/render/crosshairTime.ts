/** What the crosshair writes on the time axis: the app's `localization.timeFormatter`, else the library's format. */
import type { TimeScaleOptions } from '../model/types';
import type { ChartState } from '../options';

const two = (n: number) => String(n).padStart(2, '0');

export function formatCrosshairTime(
  time: number,
  { locale, dateFormat, timeFormatter }: ChartState['localization'],
  { timeVisible, secondsVisible }: Pick<TimeScaleOptions, 'timeVisible' | 'secondsVisible'>,
): string {
  if (timeFormatter) return timeFormatter(time);
  const date = new Date(time * 1000);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const monthName = (style: 'short' | 'long') => new Date(year, month, 1).toLocaleString(locale, { month: style });
  const day = dateFormat
    .replace(/yyyy/g, String(year).padStart(4, '0'))
    .replace(/yy/g, two(year % 100))
    .replace(/MMMM/g, () => monthName('long'))
    .replace(/MMM/g, () => monthName('short'))
    .replace(/MM/g, two(month + 1))
    .replace(/dd/g, two(date.getUTCDate()));
  if (!timeVisible) return day;
  const clock = [date.getUTCHours(), date.getUTCMinutes(), ...(secondsVisible ? [date.getUTCSeconds()] : [])].map(two).join(':');
  return `${day}   ${clock}`;
}
