/** The crosshair, click and double click subscribers of the chart, told from TapeDelta's pointer events. */
import type { ISeriesApi, MouseEventHandler, MouseEventParams, SeriesType, Time } from 'lightweight-charts';
import type { ChartEngine as Engine, ChartPointerEvent } from 'kline-orderbook-chart';
import type { Bars } from './mainSeries';

/** TapeDelta's `zone` of the plot; the others are its axes. */
const PLOT = 0;

export function makePointerEvents(
  canvas: HTMLCanvasElement,
  bars: Bars,
  barTime: (ts: number) => number,
  main: () => ISeriesApi<SeriesType, Time> | undefined,
) {
  const subscribers = () => new Set<MouseEventHandler<Time>>();
  const heard = { crosshair: subscribers(), click: subscribers(), dblclick: subscribers() };
  let off: (() => void)[] = [];

  // The engine reports only the pointer's own moves here, without the browser event; the app tells a person's move from
  // its own by there being one.
  function sourceEvent(x: number, y: number) {
    const rect = canvas.getBoundingClientRect();
    const [clientX, clientY] = [rect.left + x, rect.top + y];
    return {
      clientX,
      clientY,
      pageX: clientX + window.scrollX,
      pageY: clientY + window.scrollY,
      localX: x,
      localY: y,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      metaKey: false,
    };
  }

  function tell(handlers: Set<MouseEventHandler<Time>>, event: ChartPointerEvent): void {
    const visible = event.visible !== false;
    const i = visible ? bars.times.indexOf(barTime(event.time)) : -1;
    const bar = i >= 0 ? bars.items[i] : undefined;
    const series = main();
    const param = {
      time: bar?.time,
      logical: bar ? i : undefined,
      point: visible ? { x: event.x, y: event.y } : undefined,
      paneIndex: visible ? 0 : undefined,
      seriesData: new Map(bar && series ? [[series, bar]] : []),
      sourceEvent: visible ? sourceEvent(event.x, event.y) : undefined,
    } as unknown as MouseEventParams<Time>;
    for (const handler of [...handlers]) handler(param);
  }

  const subscribe = (set: Set<MouseEventHandler<Time>>) => (handler: MouseEventHandler<Time>) => void set.add(handler);
  const unsubscribe = (set: Set<MouseEventHandler<Time>>) => (handler: MouseEventHandler<Time>) => void set.delete(handler);

  return {
    api: {
      subscribeCrosshairMove: subscribe(heard.crosshair),
      unsubscribeCrosshairMove: unsubscribe(heard.crosshair),
      subscribeClick: subscribe(heard.click),
      unsubscribeClick: unsubscribe(heard.click),
      subscribeDblClick: subscribe(heard.dblclick),
      unsubscribeDblClick: unsubscribe(heard.dblclick),
    },
    listen(engine: Engine): void {
      off = [
        engine.addChartListener('crosshair', (event) => tell(heard.crosshair, event)),
        // A click on an axis is none of the library's.
        ...(['click', 'dblclick'] as const).map((type) =>
          engine.addChartListener(type, (event) => void (event.zone === PLOT && tell(heard[type], event))),
        ),
      ];
    },
    clear(): void {
      for (const remove of off) remove();
      off = [];
      for (const set of Object.values(heard)) set.clear();
    },
  };
}
