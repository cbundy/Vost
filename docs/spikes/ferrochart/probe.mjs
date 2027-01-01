// The real @ferrochart/core 0.9.0 in Node, with happy-dom and a WebGL2 context that draws nothing. Prints what the
// README records. Run from the repo root: node docs/spikes/ferrochart/probe.mjs
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Window } from 'happy-dom';

const win = new Window();
globalThis.window = globalThis.self = win;
globalThis.document = win.document;
for (const key of ['HTMLCanvasElement', 'HTMLElement', 'HTMLAnchorElement', 'Event', 'MouseEvent', 'PointerEvent', 'KeyboardEvent', 'Node', 'Element']) {
  globalThis[key] = win[key];
}
// FerroChart takes the global object as its window only if it is a `Window`.
globalThis.Window = class { static [Symbol.hasInstance](value) { return value === globalThis || value === win; } };
globalThis.WebGL2RenderingContext = class {};
const frames = [];
globalThis.requestAnimationFrame = win.requestAnimationFrame = (callback) => frames.push(callback);
globalThis.cancelAnimationFrame = win.cancelAnimationFrame = () => {};
const run = () => {
  while (frames.length) for (const callback of frames.splice(0)) callback(performance.now());
};
globalThis.ResizeObserver = win.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
globalThis.getComputedStyle = (element) => win.getComputedStyle(element);

const parameters = {
  0x1f00: 'stub', 0x1f01: 'stub', 0x1f02: 'WebGL 2.0', 0x8b8c: 'WebGL GLSL ES 3.00',
  0x8a34: 256, 0x8a30: 65536, 0x8cdf: 8, 0x8824: 8, 0x8869: 16, 0x8d57: 4,
};
const asked = new Set();
const stub = (canvas) =>
  new Proxy(Object.assign(Object.create(WebGL2RenderingContext.prototype), { canvas }), {
    get(target, key) {
      if (Object.hasOwn(target, key)) return target[key];
      asked.add(key);
      return (...args) => {
        if (key === 'getParameter') return parameters[args[0]] ?? 16384;
        if (key === 'getSupportedExtensions') return [];
        if (key === 'getShaderParameter' || key === 'getProgramParameter') return true;
        return String(key).startsWith('create') || key === 'fenceSync' ? {} : null;
      };
    },
  });
const contexts2d = [];
win.HTMLCanvasElement.prototype.getContext = function (type) {
  if (type !== 'webgl2') contexts2d.push(type);
  return type === 'webgl2' ? (this.gl ??= stub(this)) : null;
};
win.HTMLCanvasElement.prototype.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, width: 800, height: 400 });

const { initSync, FerroChart, indicatorNames } = await import('@ferrochart/core');
const wasm = createRequire(import.meta.url).resolve('@ferrochart/core').replace(/index\.js$/, 'ferrochart_wasm_bg.wasm');
initSync({ module: readFileSync(wasm) });
console.log('indicators', indicatorNames().length);

const canvas = document.createElement('canvas');
document.body.appendChild(canvas);
const chart = await FerroChart.create(canvas, { renderer: 'webgl2' });
console.log('created', chart.renderer, 'pending frames', frames.length);

let plot, pane;
chart.addLayer({ build: (ctx) => ((plot = ctx.rect), []) });
chart.addLayer({ pane: chart.mainPane, build: (ctx) => ((pane = ctx.rect), []) });
const series = chart.addSeries('candlestick');
const bars = (from, count) => {
  const time = Float64Array.from({ length: count }, (_, i) => (1_700_000_040 + (from + i) * 60) * 1000);
  const close = Float64Array.from({ length: count }, (_, i) => 100 + (i % 10));
  return { time, open: close.map((v) => v - 1), high: close.map((v) => v + 2), low: close.map((v) => v - 2), close };
};
const state = (label) =>
  console.log(label, JSON.stringify({ data: chart.dataRange(), view: chart.visibleLogicalRange(), y105: series.priceToCoordinate(105) }));

series.setData(bars(0, 100));
state('data, before the first frame');
run();
state('after it');
console.log('plot of all panes', JSON.stringify(plot), 'first pane', JSON.stringify(pane));
console.log('x of the last bar', chart.logicalToCoordinate(99), 'bar spacing', chart.barSpacing);

const other = chart.addSeries('line');
other.setData({ time: bars(100, 5).time, value: bars(100, 5).close });
run();
other.remove();
run();
state('a second series added and removed: its times stay');
series.setData(bars(0, 100));
run();
state('after the first is given its data again');

for (const [label, call] of [
  ['a high below the open', () => series.setData({ time: [0], open: [5], high: [4], low: [1], close: [2] })],
  ['a colour name', () => series.applyOptions({ color: 'red' })],
  ['a second price scale', () => chart.applyPriceScaleOptions({ mode: 'normal' }, 99)],
]) {
  try {
    call();
    console.log(label, 'taken');
  } catch (error) {
    console.log(label, 'refused:', error.message);
  }
}
console.log('2D contexts asked for (FerroChart writes its text inside the WASM):', contexts2d.length);
console.log('WebGL2 calls made:', asked.size);
process.exit(0);
