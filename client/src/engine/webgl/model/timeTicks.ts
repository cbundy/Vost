/** Time axis tick marks: how much each bar time matters, which of them get a label, and what it says. */
import { TickMarkType, type Time, type TimeScaleOptions } from './types.ts';

export enum TickMarkWeight {
  LessThanSecond = 0,
  Second = 10,
  Minute1 = 20,
  Minute5 = 21,
  Minute30 = 22,
  Hour1 = 30,
  Hour3 = 31,
  Hour6 = 32,
  Hour12 = 33,
  Day = 50,
  Month = 60,
  Year = 70,
}

const INTRADAY: ReadonlyArray<[seconds: number, weight: TickMarkWeight]> = [
  [43200, TickMarkWeight.Hour12],
  [21600, TickMarkWeight.Hour6],
  [10800, TickMarkWeight.Hour3],
  [3600, TickMarkWeight.Hour1],
  [1800, TickMarkWeight.Minute30],
  [300, TickMarkWeight.Minute5],
  [60, TickMarkWeight.Minute1],
  [1, TickMarkWeight.Second],
];

/** The largest calendar boundary (UTC) crossed between `prev` and `time`. */
export function weightByTime(time: Time, prev: Time): TickMarkWeight {
  const a = new Date(time * 1000);
  const b = new Date(prev * 1000);
  if (a.getUTCFullYear() !== b.getUTCFullYear()) return TickMarkWeight.Year;
  if (a.getUTCMonth() !== b.getUTCMonth()) return TickMarkWeight.Month;
  if (a.getUTCDate() !== b.getUTCDate()) return TickMarkWeight.Day;
  for (const [seconds, weight] of INTRADAY) {
    if (Math.floor(prev / seconds) !== Math.floor(time / seconds)) return weight;
  }
  return TickMarkWeight.LessThanSecond;
}

/** Sets `weights[i]` for every time from `start` on. The first time of all is weighed against the average step before it. */
export function fillWeights(times: readonly Time[], weights: number[], start = 0): void {
  weights.length = times.length;
  if (times.length === 0) return;
  let prev = start === 0 ? null : times[start - 1];
  let total = 0;
  for (let i = start; i < times.length; i++) {
    const time = times[i];
    if (prev !== null) weights[i] = weightByTime(time, prev);
    else weights[i] = 0;
    total += time - (prev || time);
    prev = time;
  }
  if (start === 0 && times.length > 1) {
    weights[0] = weightByTime(times[0], times[0] - Math.ceil(total / (times.length - 1)));
  }
}

/** The bar indexes that get a tick mark: heavier times first, none closer than `minGap` indexes to another. Ascending. */
export function selectTickIndexes(weights: readonly number[], minGap: number): number[] {
  const byWeight = new Map<number, number[]>();
  weights.forEach((weight, index) => {
    const list = byWeight.get(weight);
    if (list) list.push(index);
    else byWeight.set(weight, [index]);
  });
  let marks: number[] = [];
  for (const weight of [...byWeight.keys()].sort((a, b) => b - a)) {
    const heavier = marks;
    marks = [];
    let next = 0;
    let right = Infinity;
    let left = -Infinity;
    for (const index of byWeight.get(weight)!) {
      while (next < heavier.length) {
        const mark = heavier[next];
        if (mark < index) {
          next++;
          marks.push(mark);
          left = mark;
          right = Infinity;
        } else {
          right = mark;
          break;
        }
      }
      if (right - index >= minGap && index - left >= minGap) {
        marks.push(index);
        left = index;
      }
    }
    for (; next < heavier.length; next++) marks.push(heavier[next]);
  }
  return marks;
}

/** The widest a time label is taken to be, in pixels, which spaces the marks apart. */
export function maxTickLabelWidth(fontSize: number, maxCharacters = 8): number {
  return (((fontSize + 4) * 5) / 8) * (maxCharacters || 8);
}

export function tickMarkType(weight: number, timeVisible: boolean, secondsVisible: boolean): TickMarkType {
  if (weight >= TickMarkWeight.Year) return TickMarkType.Year;
  if (weight >= TickMarkWeight.Month) return TickMarkType.Month;
  if (weight >= TickMarkWeight.Day || !timeVisible) return TickMarkType.DayOfMonth;
  if (weight >= TickMarkWeight.Minute1) return TickMarkType.Time;
  return secondsVisible ? TickMarkType.TimeWithSeconds : TickMarkType.Time;
}

const FORMATS: Record<TickMarkType, Intl.DateTimeFormatOptions> = {
  [TickMarkType.Year]: { year: 'numeric' },
  [TickMarkType.Month]: { month: 'short' },
  [TickMarkType.DayOfMonth]: { day: 'numeric' },
  [TickMarkType.Time]: { hour12: false, hour: '2-digit', minute: '2-digit' },
  [TickMarkType.TimeWithSeconds]: { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' },
};

/** The label of a tick mark: what `tickMarkFormatter` says, else the UTC date or time in `locale`. */
export function formatTickMark(
  time: Time,
  weight: number,
  options: Pick<TimeScaleOptions, 'timeVisible' | 'secondsVisible' | 'tickMarkFormatter'>,
  locale: string,
): string {
  const type = tickMarkType(weight, options.timeVisible, options.secondsVisible);
  const own = options.tickMarkFormatter?.(time, type, locale);
  if (own !== undefined && own !== null) return own;
  return new Date(time * 1000).toLocaleString(locale, { ...FORMATS[type], timeZone: 'UTC' });
}

/** The weight from which a mark is drawn bold; intraday, nothing above the hour stands out from it. */
export function boldWeight(weights: readonly number[]): number {
  const max = Math.max(...weights);
  return max > TickMarkWeight.Hour1 && max < TickMarkWeight.Day ? TickMarkWeight.Hour1 : max;
}
