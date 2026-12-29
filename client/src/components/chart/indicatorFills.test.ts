import { describe, expect, it, vi } from 'vitest';
import type { ISeriesApi, SeriesType } from 'lightweight-charts';
import { PineFillPrimitive, type PineFillData } from '../pineFillPrimitive';
import { syncFill } from './indicatorFills';

const data: PineFillData = { times: [1], v1: [2], v2: [1], color: '#000000' };

function fakeSeries() {
  const attached: unknown[] = [];
  const series = {
    attachPrimitive: (p: unknown) => attached.push(p),
    detachPrimitive: (p: unknown) => attached.splice(attached.indexOf(p), 1),
  } as unknown as ISeriesApi<SeriesType>;
  return { series, attached };
}

describe('syncFill', () => {
  it('attaches one primitive, updates it and detaches it when the fill is gone', () => {
    const setData = vi.spyOn(PineFillPrimitive.prototype, 'setData');
    const { series, attached } = fakeSeries();
    syncFill(series);
    expect(attached).toEqual([]);
    syncFill(series, data);
    const next = { ...data, v1: [3] };
    syncFill(series, next);
    expect(attached).toHaveLength(1);
    expect(setData.mock.calls.map(([d]) => d)).toEqual([data, next]);
    syncFill(series);
    expect(attached).toEqual([]);
    syncFill(series, data);
    expect(attached).toHaveLength(1);
    setData.mockRestore();
  });
});
