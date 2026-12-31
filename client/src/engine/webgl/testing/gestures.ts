/** Synthetic mouse, wheel and touch input on a test chart. Positions are within the chart's root. */
import type { fakeHost, FakeElement } from './fakeHost';

export interface Finger {
  id: number;
  x: number;
  y: number;
}

export function gestures(t: ReturnType<typeof fakeHost>) {
  const root = () => t.parts().root;
  /** Events are later than each other, and a gesture well apart from the one before it. */
  let time = 10_000;
  const at = (x: number, y: number) => ({ clientX: x, clientY: y, pageX: x, pageY: y, screenX: x, screenY: y });
  const touch = ({ id, x, y }: Finger) => ({ identifier: id, ...at(x, y) });

  const mouse = (type: string, x: number, y: number, on: FakeElement = root(), extra: object = {}) =>
    on.dispatch(type, { ...at(x, y), button: 0, timeStamp: (time += 10), ...extra });

  const touches = (type: string, changed: Finger[], down: Finger[] = changed, on: FakeElement = root()) =>
    on.dispatch(type, {
      changedTouches: changed.map(touch),
      touches: (type === 'touchend' || type === 'touchcancel' ? down.filter((d) => !changed.some((c) => c.id === d.id)) : down).map(touch),
      timeStamp: (time += 10),
    });

  return {
    mouse,
    touches,
    /** Long enough for clicks, taps and touches to be forgotten. */
    pause: () => void (time += 1000),
    move: (x: number, y: number) => mouse('mousemove', x, y),
    leave: () => mouse('mouseleave', -1, -1),
    down: (x: number, y: number) => mouse('mousedown', x, y),
    up: (x: number, y: number) => mouse('mouseup', x, y),
    click(x: number, y: number): void {
      mouse('mousedown', x, y);
      mouse('mouseup', x, y);
    },
    /** A press at the first point, moved through the rest and released at the last. */
    drag(...points: [number, number][]): void {
      time += 1000;
      mouse('mousedown', ...points[0]);
      for (const point of points.slice(1)) mouse('mousemove', ...point);
      mouse('mouseup', ...points[points.length - 1]);
    },
    wheel: (x: number, y: number, deltaX: number, deltaY: number, extra: object = {}) =>
      root().dispatch('wheel', { ...at(x, y), deltaX, deltaY, deltaMode: 0, shiftKey: false, timeStamp: (time += 10), ...extra }),
    /** One finger through the points, `step` ms of the chart's clock between them. */
    swipe(points: [number, number][], step = 0) {
      time += 1000;
      const events = [touches('touchstart', [{ id: 1, x: points[0][0], y: points[0][1] }])];
      for (const [x, y] of points.slice(1)) {
        t.advance(step);
        events.push(touches('touchmove', [{ id: 1, x, y }]));
      }
      const [x, y] = points[points.length - 1];
      events.push(touches('touchend', [{ id: 1, x, y }]));
      return events;
    },
  };
}
