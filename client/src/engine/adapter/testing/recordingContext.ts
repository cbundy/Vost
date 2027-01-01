/** A 2D context that records the calls that shape a drawing and what each drawing call paints, with which style. */

export interface Draw {
  op: 'stroke' | 'fill' | 'fillRect' | 'fillText';
  /** The points of the path drawn, or of the rectangle's top left. */
  path: [number, number][];
  text?: string;
  width?: number;
  height?: number;
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
  dash: number[];
  /** The last `setTransform` before it. */
  transform: number[];
}

/** A linear gradient a fill took as its style: its ends and colour stops. */
export interface RecordedGradient {
  from: [number, number];
  to: [number, number];
  stops: [number, string][];
  addColorStop(offset: number, color: string): void;
}

export interface ContextCall {
  name: string;
  args: unknown[];
}

export function recordingContext() {
  const log: ContextCall[] = [];
  const draws: Draw[] = [];
  const initial = { fillStyle: '#000000', strokeStyle: '#000000', lineWidth: 1, font: '10px sans-serif', textAlign: 'start', textBaseline: 'alphabetic' };
  let state = { ...initial, dash: [] as number[], transform: [1, 0, 0, 1, 0, 0] };
  const saved: (typeof state)[] = [];
  let path: [number, number][] = [];
  const note = (name: string, ...args: unknown[]) => void log.push({ name, args });
  const record = (draw: Pick<Draw, 'op' | 'path'> & Partial<Draw>) => {
    const { fillStyle, strokeStyle, lineWidth, dash, transform } = state;
    draws.push({ fillStyle, strokeStyle, lineWidth, dash, transform, ...draw });
  };
  const context = {
    log,
    draws,
    save() {
      note('save');
      saved.push({ ...state });
    },
    restore() {
      note('restore');
      state = saved.pop() ?? state;
    },
    setTransform(...transform: number[]) {
      note('setTransform', ...transform);
      state.transform = transform;
    },
    scale(x: number, y: number) {
      note('scale', x, y);
      const [a, b, c, d, e, f] = state.transform;
      state.transform = [a * x, b * x, c * y, d * y, e, f];
    },
    translate(x: number, y: number) {
      note('translate', x, y);
      const [a, b, c, d, e, f] = state.transform;
      state.transform = [a, b, c, d, e + a * x + c * y, f + b * x + d * y];
    },
    rect(x: number, y: number, width: number, height: number) {
      note('rect', x, y, width, height);
      path.push([x, y]);
    },
    clip: () => note('clip'),
    clearRect: (...args: number[]) => note('clearRect', ...args),
    beginPath: () => void (path = []),
    moveTo: (x: number, y: number) => void path.push([x, y]),
    lineTo: (x: number, y: number) => void path.push([x, y]),
    arc: (x: number, y: number) => void path.push([x, y]),
    setLineDash: (dash: number[]) => void (state.dash = dash),
    stroke: () => record({ op: 'stroke', path: [...path] }),
    fill: () => record({ op: 'fill', path: [...path] }),
    fillRect: (x: number, y: number, width: number, height: number) => record({ op: 'fillRect', path: [[x, y]], width, height }),
    fillText: (text: string, x: number, y: number) => record({ op: 'fillText', path: [[x, y]], text }),
    measureText: (text: string) => ({ width: text.length * 7 }),
    createLinearGradient(x0: number, y0: number, x1: number, y1: number): RecordedGradient {
      const stops: [number, string][] = [];
      return { from: [x0, y0], to: [x1, y1], stops, addColorStop: (offset, color) => void stops.push([offset, color]) };
    },
  };
  for (const key of Object.keys(initial) as (keyof typeof initial)[]) {
    Object.defineProperty(context, key, { get: () => state[key], set: (value) => void ((state as Record<string, unknown>)[key] = value) });
  }
  return context as typeof context & typeof initial;
}
