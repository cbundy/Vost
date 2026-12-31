/** A chart on the fake browser, for the tests of the chart object's parts. */
import type { ChartOptions, DeepPartial, UTCTimestamp } from 'lightweight-charts';
import { createChartOn } from '../chart';
import { bars } from '../model/testData';
import { fakeHost } from './fakeHost';

export const at = (seconds: number) => seconds as UTCTimestamp;
export const ohlc = (n: number) => bars(n).map((b) => ({ ...b, time: at(b.time) }));
export const values = (n: number) => bars(n).map((b) => ({ time: at(b.time), value: b.close }));

export function testChart(options: DeepPartial<ChartOptions> = { autoSize: true }, setup: Parameters<typeof fakeHost>[0] = {}) {
  const fake = fakeHost(setup);
  const chart = createChartOn(fake.host, fake.element, options);
  return { ...fake, chart };
}
