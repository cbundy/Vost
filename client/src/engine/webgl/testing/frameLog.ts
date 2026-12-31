/**
 * What one frame put on the WebGL canvas, in order, named: a geometry draw by the colour of its first vertex, a 2D
 * layer by the fills and texts on its canvas.
 */
import type { testChart } from './testChart';
import type { Draw } from './fakeHost';

type Test = ReturnType<typeof testChart>;

const hex = (channel: number) => Math.round(channel * 255).toString(16).padStart(2, '0');

/** What was drawn on a canvas since it was last cleared. */
export function sinceClear(draws: readonly Draw[]): Draw[] {
  return draws.slice(draws.map((d) => d.op).lastIndexOf('clearRect') + 1);
}

/** The fills of a layer's canvas, which the fake primitives name themselves by. */
export const marks = (draws: readonly Draw[]) =>
  sinceClear(draws)
    .filter((d) => d.op === 'fillRect')
    .map((d) => d.fillStyle)
    .join('+');

export function frameLog(t: Test, names: Record<string, string> = {}): string[] {
  t.gl.take();
  t.chart.applyOptions({});
  t.runFrames();
  return t.gl.calls.flatMap((call) => {
    if (call.name === 'textureSource') return [`layer:${marks(t.contextOf(call.source as object).draws)}`];
    if (call.name !== 'draw') return [];
    const [, , r, g, b] = t.gl.contents(call.id!);
    const colour = `#${hex(r)}${hex(g)}${hex(b)}`;
    return [names[colour] ?? colour];
  });
}
