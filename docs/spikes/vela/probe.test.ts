// @vitest-environment happy-dom
/**
 * The probe behind README.md: what Vela gives for one more series than its market's, where its coordinates can be read,
 * and whether it runs in a DOM emulator. Run it with
 * `npx vitest run --config docs/spikes/vela/vitest.config.ts --silent=false`: it prints the findings it measured.
 */
import {
  NativeRenderer,
  Vela,
  registerNativeIndicator,
  registerRendererLayer,
  unregisterNativeIndicator,
  unregisterRendererLayer,
  type NativeIndicatorContext,
  type NativeIndicatorOutput,
  type RendererLayerArgs,
} from '@luxalgo/vela';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { setupChartDom } from '../../../client/src/engine/adapter/testing/chartDom';

const TYPE = 'probe-series';
const WIDTH = 800;
const HEIGHT = 400;
const bars = Array.from({ length: 100 }, (_, i) => {
  const close = 100 + (i % 10);
  return { time: (1_700_000_040 + i * 60) * 1000, open: close - 1, high: close + 2, low: close - 2, close };
});

/** The colours painted with, by every fill and stroke since the last `clear`. */
const painted = new Set<string>();
let dom: ReturnType<typeof setupChartDom>;

beforeAll(() => {
  dom = setupChartDom();
  const real = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, type: string) => any;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string) {
    const context = real.call(this, type);
    return context && new Proxy(context, {
      get(target, key) {
        const value = Reflect.get(target, key);
        if (key !== 'fill' && key !== 'fillRect' && key !== 'stroke' && key !== 'strokeRect') return value;
        return (...args: unknown[]) => {
          painted.add(String(String(key).startsWith('fill') ? target.fillStyle : target.strokeStyle));
          return value.apply(target, args);
        };
      },
      set: (target, key, value) => Reflect.set(target, key, value),
    });
  } as never;
});
afterAll(() => dom.restore());

/** What the next instance of the probe's indicator emits, from its bars. */
let output: (context: NativeIndicatorContext) => NativeIndicatorOutput;
/** What the baseline layer was handed at its last paint. */
let layered: RendererLayerArgs | undefined;

function register() {
  registerNativeIndicator({
    type: TYPE,
    title: 'Probe',
    paneHint: 'new',
    overlay: false,
    multiInstance: true,
    defaultInputs: () => ({}),
    inputsSchema: () => [],
    create() {
      let context: NativeIndicatorContext;
      const emit = () => {
        context.emit(output(context));
        context.pushData({ base: 104 });
      };
      return {
        start: (given) => {
          context = given;
          emit();
        },
        onBars: () => emit(),
        onViewport() {},
        setInputs() {},
        suspend() {},
        resume() {},
        stop() {},
      };
    },
  });
  // A baseline has no series kind of its own, so a layer paints it on the indicator's pane with that pane's scale.
  registerRendererLayer({
    id: TYPE,
    create() {
      let canvas: HTMLCanvasElement;
      return {
        mount: (given) => void (canvas = given),
        hasContent: (args) => args.data !== undefined,
        render(args) {
          layered = args;
          const context = canvas.getContext('2d')!;
          context.clearRect(0, 0, canvas.width, canvas.height);
          const { base } = args.data as { base: number };
          const y = (price: number) => args.coords.priceToY(price, args.scale, args.bounds);
          args.bars.forEach((bar, i) => {
            context.fillStyle = bar.close >= base ? '#0000a1' : '#0000a2';
            context.fillRect(args.coords.logicalToX(i), Math.min(y(bar.close), y(base)), 1, Math.abs(y(bar.close) - y(base)));
          });
        },
      };
    },
  });
}

afterAll(() => {
  unregisterNativeIndicator(TYPE);
  unregisterRendererLayer(TYPE);
});

async function mount(offline = true) {
  let renderer!: any;
  class Probed extends NativeRenderer {
    constructor(options: ConstructorParameters<typeof NativeRenderer>[0]) {
      super(options);
      renderer = this;
    }
    mount(container: HTMLElement, theme: Parameters<NativeRenderer['mount']>[1]) {
      super.mount(container, theme);
      // The emulator lays nothing out.
      const { wrapper, plot } = this as any;
      Object.defineProperties(wrapper, { clientWidth: { value: WIDTH }, clientHeight: { value: HEIGHT } });
      plot.getBoundingClientRect = () => ({ width: WIDTH, height: HEIGHT, left: 0, top: 0 });
      this.resize();
    }
  }
  const element = document.createElement('div');
  document.body.appendChild(element);
  const chart = new Vela(element, {
    renderer: Probed as never,
    nativeBackend: 'canvas2d',
    animations: false,
    volume: false,
    drawings: false,
    live: false,
    timeframe: '1',
    ...(offline ? { data: [...bars] } : {}),
  });
  chart.renderer.set('countdown', false);
  const core = (chart as any).orchestrator;
  await settle();
  // A chart made with no data gets its bars through the core, as the adapter hands them over.
  if (!offline) core.setBarSeries([...bars]);
  await settle();
  return { chart, renderer, core, element };
}

async function settle() {
  await vi.advanceTimersByTimeAsync(500);
}

const report = (finding: string, value: unknown) => process.stdout.write(`${finding}: ${JSON.stringify(value)}\n`);

it('runs under happy-dom on the canvas2d backend, and its market load waits for a provider for good', async () => {
  const { chart, renderer } = await mount(false);
  const ready = vi.fn();
  void chart.ready().then(ready);
  await settle();
  expect(dom.takeText().length).toBeGreaterThan(0);
  expect(renderer.coords.barCount).toBe(100);
  expect(ready).not.toHaveBeenCalled();
  report('plot, css px', [renderer.coords.width, renderer.coords.height]);
  chart.destroy();
});

const line = (context: NativeIndicatorContext, color: string, kind: 'line' | 'area' | 'histogram') => ({
  id: kind,
  title: kind,
  paneId: '',
  kind,
  points: context.bars().map((bar) => ({ time: bar.time, value: bar.close * 10 })),
  style: { color, width: 2, lineStyle: 'solid' as const },
});
const candles = (context: NativeIndicatorContext, color: string, kind: 'candle' | 'bar') => ({
  id: kind,
  title: kind,
  paneId: '',
  kind,
  bars: context.bars().map((bar) => ({ ...bar, open: bar.open * 10, high: bar.high * 10, low: bar.low * 10, close: bar.close * 10 })),
  style: { up: color, down: color },
});

it('draws line, area, histogram, bar and candle series natively, on the price pane and on a pane of their own', async () => {
  register();
  const kinds = ['line', 'area', 'histogram', 'bar', 'candle'] as const;
  for (const place of ['price', 'new'] as const) {
    for (const [i, kind] of kinds.entries()) {
      const color = `#11000${i}`;
      output = (context) => ({
        paneHint: place,
        ownScale: place === 'price',
        series: [kind === 'bar' || kind === 'candle' ? candles(context, color, kind) : line(context, color, kind)],
      });
      const { chart, renderer } = await mount();
      painted.clear();
      const handle = chart.addNativeIndicator(TYPE);
      await settle();
      const drew = [...painted].some((style) => style.toLowerCase().startsWith(color) || style.includes('17, 0, ' + i));
      const pane = renderer.scene.panes.get('price');
      const own = place === 'price' ? renderer.scene.indicatorScales.get(handle.id)?.scale : [...renderer.scene.panes.values()][1]?.scale;
      report(`${kind} on ${place === 'price' ? 'the price pane' : 'its own pane'}`, { drew, price: pane.scale, own });
      expect(drew).toBe(true);
      expect(own.max).toBeGreaterThan(pane.scale.max * 5);
      chart.destroy();
    }
  }
});

it('draws a baseline only through a renderer layer, which follows the pane and its scale on a pane of its own', async () => {
  register();
  output = () => ({ paneHint: 'new', series: [] });
  const { chart, renderer } = await mount();
  painted.clear();
  chart.addNativeIndicator(TYPE);
  await settle();
  // A multi-instance native gets a layer instance and a data channel of its own.
  const own = [...renderer.scene.panes.values()][1];
  report('layer on a pane of its own', { painted: [...painted].filter((s) => s.startsWith('#0000a')), bounds: layered?.bounds, scale: layered?.scale, panes: renderer.scene.panes.size });
  expect([...painted]).toContain('#0000a1');
  expect(layered!.bounds).toEqual(own.bounds);
  // With no series, the pane's scale is not fitted to what the layer draws: the layer has to bring its own.
  report('scale of a pane whose indicator has no series', own.scale);
  chart.destroy();
});

it('has one pair of price margins for the chart, so no series has margins of its own', async () => {
  register();
  output = (context) => ({ paneHint: 'price', ownScale: true, series: [line(context, '#220000', 'histogram')] });
  const { chart, renderer } = await mount();
  const handle = chart.addNativeIndicator(TYPE);
  await settle();
  const config = renderer.getConfig();
  report('margins', config.margins);
  report('own scale of a merged histogram', renderer.scene.indicatorScales.get(handle.id).scale);
  expect(Object.keys(config.priceScale)).not.toContain('margins');
  chart.destroy();
});

it('answers coordinates between paints from the renderer, whose scales are only as new as its last paint', async () => {
  const { chart, renderer, core } = await mount();
  const pane = () => renderer.scene.panes.get('price');
  const y = () => renderer.coords.priceToY(105, pane().scale, pane().bounds);
  const before = y();
  core.setBarSeries(bars.map((bar) => ({ ...bar, high: bar.high + 100 })));
  expect(y()).toBe(before);
  renderer.scheduler.flushNow(4);
  report('y of 105 before and after a flushed paint', [before, y()]);
  expect(y()).not.toBe(before);
  chart.destroy();
});

it('makes a pane at once through the renderer, with no indicator and no market load', async () => {
  const { chart, renderer } = await mount(false);
  renderer.ensurePane({ id: 'second', kind: 'study', order: 1 });
  renderer.setPaneHeightWeight('second', 0.25);
  renderer.scheduler.flushNow(4);
  const panes = renderer.scene.orderedPanes().map((pane: any) => ({ id: pane.id, bounds: pane.bounds, scale: pane.scale }));
  report('panes after ensurePane', panes);
  expect(panes).toHaveLength(2);
  expect(panes[1].bounds.height).toBeGreaterThan(0);
  renderer.removePane('second');
  renderer.scheduler.flushNow(4);
  expect(renderer.scene.orderedPanes()).toHaveLength(1);
  chart.destroy();
});
